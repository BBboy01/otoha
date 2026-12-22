const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const controller = require("../controller");
const subtitleDisplay = require("../subtitle-display");

const mainSource = fs.readFileSync(path.join(__dirname, "../main.js"), "utf8");
const pluginDirectory = "/tmp/iina/Otoha.iinaplugin";
const helperPath = path.join(pluginDirectory, "bin", "OtohaHelper.app", "Contents", "MacOS", "otoha-helper");

function createPlugin({
  failSubtitleLoad = false,
  changeMediaBeforeCompletion = false,
  loadFileFailures = 0,
  windowReadyAtStart = true,
  ffmpegPath = "",
  ffmpegSearchPath = "/opt/homebrew/bin/ffmpeg",
  configuredFFmpegValid = true,
  subtitleTrackVisible = true,
  displayWidth = 1920,
  displayHeight = 1080,
  videoParamsRotate = 0,
  videoRotate = 0,
  audioLanguage = "ja-JP",
  exposesCoreOpen = false,
  outputDirectory = "",
  autoLoad = false,
  defaultSourceLanguage = "en",
  defaultTargetLanguage = "",
  savedPreferences = {},
  helperTerminal = "completed",
  duplicateTerminal = "",
  waitForCancel = false,
  phaseAfterCancel = false,
  preflightSpeech = "installed",
  preflightTranslation = "installed",
  preflightGate = null,
  waitAfterTerminal = false,
  fileLoadedBeforeCompletion = "",
  subtitleScale = 100,
  existingSubtitles = [],
  subtitleContents = {},
  failedListingPath = "",
  subtitleEditSnapshot = null,
  editedSubtitleContent = "",
  importSelection = null,
  importGate = null,
  subtitleLoadGate = null,
  onSidebarMessage = null,
} = {}) {
  const sidebarHandlers = new Map();
  const eventHandlers = new Map();
  const messages = [];
  const execCalls = [];
  const chooseFileCalls = [];
  const fileWrites = [];
  const loadedTracks = [];
  const menuItems = [];
  const consoleErrors = [];
  const coreOpenCalls = [];
  const mpvCommands = [];
  let selectedSubtitleId = null;
  let lastLoadedTrackId = null;
  const pendingTimers = [];
  let clock = 1000;
  let windowReady = windowReadyAtStart;
  let remainingLoadFileFailures = loadFileFailures;
  let resumeHelper;
  let finishHelperResolver;
  const preferenceValues = {
    ffmpeg_path: ffmpegPath,
    output_directory: outputDirectory,
    auto_load: autoLoad,
    default_source_language: defaultSourceLanguage,
    default_target_language: defaultTargetLanguage,
    subtitle_scale: subtitleScale,
    ...savedPreferences,
  };
  const tracks = [
    {
      type: "audio",
      id: 7,
      "ff-index": 2,
      lang: audioLanguage,
      title: "Japanese",
      selected: true,
    },
    { type: "audio", id: 8, "ff-index": 4, lang: "en-US", title: "English" },
  ];
  const iina = {
    core: {
      window: { loaded: windowReady },
      status: {
        url: "file:///Users/test/Anime%20episode.mkv",
        title: "Anime episode",
        videoWidth: 1920,
        videoHeight: 1080,
      },
      subtitle: {
        get id() {
          return selectedSubtitleId;
        },
        set id(value) {
          selectedSubtitleId = Number(value);
        },
        async loadTrack(filePath) {
          loadedTracks.push(filePath);
          if (subtitleLoadGate) await subtitleLoadGate;
          if (failSubtitleLoad) throw new Error("fixture load failure");
          const existing = tracks.find((track) => track.type === "sub" && track["external-filename"] === filePath);
          if (existing) {
            lastLoadedTrackId = existing.id;
            return;
          }
          if (subtitleTrackVisible) {
            const track = {
              type: "sub",
              id: 20 + loadedTracks.length,
              "external-filename": filePath,
            };
            tracks.push(track);
            lastLoadedTrackId = track.id;
          }
        },
      },
      ...(exposesCoreOpen
        ? {
            open(url) {
              coreOpenCalls.push(url);
            },
          }
        : {}),
    },
    event: { on: (name, callback) => eventHandlers.set(name, callback) },
    file: {
      read(filePath) {
        if (!(filePath in subtitleContents)) throw new Error(`fixture missing file: ${filePath}`);
        return subtitleContents[filePath];
      },
      write(filePath, content) {
        const resolvedPath = filePath.startsWith("@data/") ? `/tmp/iina/data/${filePath.slice(6)}` : filePath.startsWith("@tmp/") ? `/tmp/iina/tmp/${filePath.slice(5)}` : filePath;
        subtitleContents[resolvedPath] = content;
        fileWrites.push({ filePath, resolvedPath, content });
      },
      delete(filePath) {
        delete subtitleContents[iina.utils.resolvePath(filePath)];
      },
    },
    console: { error: (message) => consoleErrors.push(message) },
    menu: {
      item: (name, action) => ({ name, action }),
      addItem(item) {
        menuItems.push(item);
      },
    },
    mpv: {
      command(name, args) {
        mpvCommands.push({ name, args });
        if (name === "sub-remove") {
          const trackId = Number(args[0]);
          const index = tracks.findIndex((track) => track.type === "sub" && track.id === trackId);
          if (index >= 0) tracks.splice(index, 1);
        }
      },
      getNative(name) {
        if (name === "track-list") return tracks;
        if (name === "aid") return 7;
        return null;
      },
      getNumber(name) {
        return {
          dwidth: displayWidth,
          dheight: displayHeight,
          "video-params/rotate": videoParamsRotate,
          "video-rotate": videoRotate,
        }[name];
      },
    },
    preferences: {
      get: (key) => preferenceValues[key],
      set: (key, value) => {
        preferenceValues[key] = value;
      },
      sync() {},
    },
    sidebar: {
      show() {
        messages.push({ kind: "show-sidebar" });
      },
      loadFile(filePath) {
        sidebarHandlers.clear();
        if (!windowReady) throw new Error("window not available");
        if (remainingLoadFileFailures > 0) {
          remainingLoadFileFailures -= 1;
          throw new Error("temporary load failure");
        }
        messages.push({ kind: "load-file", filePath });
      },
      onMessage: (name, callback) => sidebarHandlers.set(name, callback),
      postMessage(name, payload) {
        messages.push({ kind: "message", name, payload });
        onSidebarMessage?.(name, payload);
      },
    },
    utils: {
      resolvePath(value) {
        if (value.startsWith("@tmp/")) return `/tmp/iina/tmp/${value.slice(5)}`;
        if (value.startsWith("@data/")) return `/tmp/iina/data/${value.slice(6)}`;
        if (!path.isAbsolute(value)) return null;
        return value;
      },
      preferredLocalizations: () => ["zh-Hans-CN", "en-US"],
      async exec(file, args, cwd, stdoutHook, stderrHook) {
        execCalls.push({ file, args, cwd });
        if (file === "/bin/zsh") {
          if (args[1] === 'test -f "$1" && test -x "$1"') {
            return configuredFFmpegValid ? { status: 0, stdout: "", stderr: "" } : { status: 1, stdout: "", stderr: "" };
          }
          return ffmpegSearchPath ? { status: 0, stdout: `${ffmpegSearchPath}\n`, stderr: "" } : { status: 127, stdout: "", stderr: "ffmpeg not found" };
        }
        if (file === "/usr/bin/test") {
          return configuredFFmpegValid ? { status: 0, stdout: "", stderr: "" } : { status: 1, stdout: "", stderr: "" };
        }
        if (file === "/usr/bin/open") {
          return { status: 0, stdout: "", stderr: "" };
        }
        if (file.endsWith("otoha-helper")) {
          if (args[0] === "--choose-subtitle-json") {
            if (importGate) await importGate;
            return { status: 0, stdout: JSON.stringify({ path: importSelection }) };
          }
          if (args[0] === "--check-languages-json") {
            const request = JSON.parse(args[1]);
            if (preflightGate) await preflightGate;
            return { status: 0, stdout: JSON.stringify({ ...request, speech: preflightSpeech, translation: preflightTranslation }) };
          }
          if (["--read-subtitle-json", "--save-subtitle-file"].includes(args[0])) {
            const request = JSON.parse(args[0] === "--save-subtitle-file" ? subtitleContents[args[1]] : args[1]);
            if (args[0] === "--save-subtitle-file") {
              subtitleContents[request.subtitlePath] = editedSubtitleContent;
              subtitleEditSnapshot = {
                ...subtitleEditSnapshot,
                revision: "b".repeat(64),
                cues: subtitleEditSnapshot.cues.map((cue, index) => ({
                  ...cue,
                  ...request.texts[index],
                })),
              };
            }
            const response = JSON.stringify({
                protocolVersion: 1,
                requestId: request.requestId,
                snapshot: subtitleEditSnapshot,
              });
            const destination = args.indexOf("--subtitle-response-file");
            if (destination >= 0) subtitleContents[args[destination + 1]] = response;
            return { status: 0, stdout: response, stderr: "" };
          }
          if (args[0] === "--list-subtitles-json") {
            const request = JSON.parse(args[1]);
            if (failedListingPath && request.outputDirectoryPath === failedListingPath) {
              return { status: 1, stdout: "", stderr: "permission denied" };
            }
            return {
              status: 0,
              stdout: JSON.stringify({
                rootDirectoryPath: outputDirectory || "/Users/test/Library/Application Support/Otoha/Subtitles",
                files: existingSubtitles.map((subtitlePath) => ({
                  path: subtitlePath,
                })),
              }),
              stderr: "",
            };
          }
          if (args[0] === "--export-srt-json") {
            const request = JSON.parse(args[1]);
            const modeName = request.mode[0].toUpperCase() + request.mode.slice(1);
            return {
              status: 0,
              stdout: JSON.stringify({ path: `${request.destinationDirectoryPath}/Anime episode [${modeName}].srt` }),
              stderr: "",
            };
          }
          const request = JSON.parse(args[1]);
          const mediaPath = typeof request.mediaPath === "string" ? request.mediaPath : "/Users/test/Anime episode.mkv";
          const outputPath = mediaPath.replace(/\.[^/.]+$/, ".otoha.ass");
          stdoutHook(JSON.stringify({
            protocolVersion: 1,
            type: "phase",
            jobId: request.jobId,
            phase: "transcribing",
            message: "正在转录",
          }) + "\n");
          if (waitForCancel) await new Promise((resolve) => { resumeHelper = resolve; });
          if (phaseAfterCancel) stdoutHook(`${JSON.stringify({
            protocolVersion: 1, type: "phase", jobId: request.jobId,
            phase: "translating", message: "late phase", progress: 0.5,
          })}\n`);
          if (changeMediaBeforeCompletion) {
            iina.core.status.url = "file:///Users/test/Another%20video.mkv";
          }
          if (fileLoadedBeforeCompletion) eventHandlers.get("iina.file-loaded")(fileLoadedBeforeCompletion);
          if (helperTerminal === "completed" && !existingSubtitles.includes(outputPath)) existingSubtitles.push(outputPath);
          const terminalEvent = {
            protocolVersion: 1,
            type: helperTerminal,
            jobId: request.jobId,
            path: outputPath,
            ...(helperTerminal === "error" ? { code: "helper.unknown" } : {}),
            message: "fixture generation failure",
          };
          stdoutHook(`${JSON.stringify(terminalEvent)}\n`);
          if (duplicateTerminal) {
            stdoutHook(
              `${JSON.stringify({
                ...terminalEvent,
                type: duplicateTerminal,
                ...(duplicateTerminal === "error" ? { code: "helper.unknown" } : {}),
              })}\n`,
            );
          }
          if (waitAfterTerminal) await new Promise(resolve => { finishHelperResolver = resolve; });
          return { status: 0, stdout: "", stderr: "" };
        }
        if (file === "/usr/bin/touch" && waitForCancel) resumeHelper?.();
        return { status: 0, stdout: "", stderr: "" };
      },
      async chooseFile(title, options) {
        chooseFileCalls.push({ title, options });
        throw new Error("Native file pickers are unavailable in this host fixture");
      },
      open(filePath) { messages.push({ kind: "open", filePath }); },
    },
  };

  vm.runInNewContext(mainSource, {
    console: undefined,
    Date: { now: () => clock },
    Math,
    Promise,
    setTimeout(callback, delay = 0) {
      pendingTimers.push({ callback, delay });
    },
    iina,
    require(id) {
      if (id === "./operation-policy.js") return require("../operation-policy.js");
      if (id === "./controller.js") return controller;
      if (id === "./iina-adapter.js") return require("../iina-adapter.js");
      if (id === "./job-controller.js") return require("../job-controller.js");
      if (id === "./language-preflight-client.js") return require("../language-preflight-client.js");
      if (id === "./subtitle-generation.js") return require("../subtitle-generation.js");
      if (id === "./generation-workflow.js") return require("../generation-workflow.js");
      if (id === "./generation-queue.js") return require("../generation-queue.js");
      if (id === "./subtitle-playback.js") return require("../subtitle-playback.js");
      if (id === "./browser-controller.js") return require("../browser-controller.js");
      if (id === "./subtitle-editor-controller.js") return require("../subtitle-editor-controller.js");
      if (id === "./subtitle-association-controller.js") return require("../subtitle-association-controller.js");
      if (id === "./runtime-store.js") return require("../runtime-store.js");
      if (id === "./runtime-state.js") return require("../runtime-state.js");
      if (id === "./subtitle-track-manager.js") return require("../subtitle-track-manager.js");
      if (id === "./subtitle-style-runtime.js") return require("../subtitle-style-runtime.js");
      if (id === "./sidebar-lifecycle.js") return require("../sidebar-lifecycle.js");
      if (id === "./settings-controller.js") return require("../settings-controller.js");
      if (id === "./settings-schema.js") return require("../settings-schema.js");
      if (id === "./subtitle-library-client.js") return require("../subtitle-library-client.js");
      if (id === "./subtitle-export-controller.js") return require("../subtitle-export-controller.js");
      if (id === "./media-context.js") return require("../media-context.js");
      if (id === "./subtitle-deletion-runtime.js") return require("../subtitle-deletion-runtime.js");
      if (id === "./media-snapshot.js") return require("../media-snapshot.js");
      if (id === "./subtitle-settings.js") return require("../subtitle-settings.js");
      if (id === "./subtitle-display.js") return subtitleDisplay;
      throw new Error(`Unexpected plugin module: ${id}`);
    },
  });

  return {
    eventHandlers,
    execCalls,
    chooseFileCalls,
    fileWrites,
    loadedTracks,
    menuItems,
    messages,
    pendingTimers,
    sidebarHandlers,
    consoleErrors,
    coreOpenCalls,
    mpvCommands,
    preferenceValues,
    get selectedSubtitleId() {
      return selectedSubtitleId;
    },
    get lastLoadedTrackId() {
      return lastLoadedTrackId;
    },
    setWindowReady(value) {
      windowReady = value;
      iina.core.window.loaded = value;
    },
    setMediaURL(value) {
      iina.core.status.url = value;
    },
    setAudioLanguage(value) {
      tracks[0].lang = value;
    },
    runSidebarLoad() {
      this.runPendingTimers();
      this.runPendingTimers();
    },
    runPendingTimers() {
      pendingTimers.splice(0).forEach(({ callback, delay }) => {
        clock += delay;
        callback();
      });
    },
    runAllPendingTimers() {
      let runs = 0;
      while (pendingTimers.length && runs < 100) {
        this.runPendingTimers();
        runs += 1;
      }
      assert.ok(runs < 100, "timer queue should settle");
    },
    finishHelper() {
      resumeHelper?.();
      finishHelperResolver?.();
    },
  };
}

module.exports = { createPlugin, helperPath, mainSource };
