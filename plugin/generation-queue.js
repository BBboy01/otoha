const {
  audioTracks, createJsonLineParser, localMedia, normalizeLanguage, phaseLabel,
  PROTOCOL_VERSION, resolveFFmpegPath, resolveAudioStreamIndex,
} = require("./controller.js");
const { prepareGeneration, executeGeneration } = require("./subtitle-generation.js");

function localPlaylist(mpv) {
  const entries = mpv.getNative("playlist");
  const files = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    try {
      const file = localMedia(entry?.filename);
      files.set(file.path, file);
    } catch {
      // Network and relative entries cannot be passed to the helper.
    }
  }
  return [...files.values()];
}

async function probeEpisode(utils, ffprobe, path, selection) {
  const result = await utils.exec(ffprobe, [
    "-v", "error", "-protocol_whitelist", "file", "-show_entries",
    "stream=index,codec_type,width,height:stream_tags=language", "-of", "json", path,
  ]);
  if (result.status !== 0) throw Error("无法读取媒体，请检查文件和 FFprobe。");
  const { streams = [] } = JSON.parse(result.stdout);
  const video = streams.find(stream => stream.codec_type === "video");
  const tracks = streams.filter(stream => stream.codec_type === "audio");
  const lang = stream => normalizeLanguage(stream?.tags?.language);
  let track = tracks[selection.ordinal];
  if (selection.language && lang(track) !== selection.language) {
    const matching = tracks.filter(stream => lang(stream) === selection.language);
    if (matching.length === 1) track = matching[0];
    else if (matching.length || lang(track)) track = null;
  }
  if (!Number.isInteger(track?.index) || track.index < 0) throw Error("找不到对应音轨，请单独生成。");
  return { audioStreamIndex: track.index, videoWidth: video?.width || null, videoHeight: video?.height || null };
}

function createGenerationQueue({ mpv, utils, preferences, getContext, getSettings, send, onChanged, onCompleted }) {
  let active = false;
  let cancelled = false;
  let items = [];
  let cancelPath = null;
  let cancellation = null;
  const publish = (message = "") => send({ items, active, cancelled, message });

  async function run(item, config) {
    item.status = "running";
    item.message = "读取音轨";
    publish();
    const stream = await probeEpisode(utils, config.ffprobe, item.path, config.selection);
    if (cancelled) return;
    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const marker = utils.resolvePath(`@tmp/otoha-${jobId}.cancel`);
    if (!marker) throw Error("无法创建取消标记。");
    cancelPath = marker;
    let terminal;
    try {
      const { stderr } = await executeGeneration({
        utils, helperPath: config.helperPath, createJsonLineParser, claimedJob: {},
        request: {
          ...config.request, ...stream, mediaPath: item.path, cancellationFilePath: marker, jobId,
        },
        onEvent(event) {
          if (terminal || event.jobId !== jobId) return;
          if (event.type !== "phase") {
            terminal = event;
            return;
          }
          const percent = Number.isFinite(event.progress) ? ` ${Math.round(event.progress * 100)}%` : "";
          const message = phaseLabel(event.phase) + percent;
          if (item.message !== message) {
            item.message = message;
            publish();
          }
        },
      });
      if (terminal?.type !== "completed") throw Error(terminal?.message || stderr.trim() || "生成失败");
      item.status = "completed";
      item.message = "已保存";
      onCompleted(item.path, config.languages, terminal.path);
    } finally {
      cancelPath = null;
      await cancellation;
      cancellation = null;
      await utils.exec("/bin/rm", ["-f", marker]).catch(() => {});
    }
  }

  async function start(payload) {
    if (active) return;
    const { mediaPath, helperPath, allowed } = getContext();
    if (!allowed || !helperPath || !mediaPath || mediaPath !== payload?.mediaPath) return publish("当前视频已更换或正在处理其他操作。");
    const paths = new Set(Array.isArray(payload.paths) ? payload.paths : []);
    const selected = localPlaylist(mpv).filter(item => paths.has(item.path));
    if (!selected.length || selected.length !== paths.size) return publish("播放列表已变化，请刷新后重试。");
    active = true;
    cancelled = false;
    items = selected.map(item => ({ ...item, status: "pending", message: "等待中" }));
    onChanged();
    publish();
    try {
      const tracks = audioTracks(mpv.getNative("track-list")).filter(track => track.available);
      if (payload.generationMode === "translate") throw Error("批量生成仅支持从音轨生成。");
      const { generationMode, sourceLanguage, targetLanguage, streamIndex } =
        prepareGeneration(payload, tracks, resolveAudioStreamIndex);
      const ordinal = tracks.findIndex(track => track.streamIndex === streamIndex);
      const languages = { sourceLanguage, targetLanguage };
      const settings = getSettings();
      const ffmpegPath = await resolveFFmpegPath(preferences, (...args) => utils.exec(...args));
      const config = {
        helperPath, languages,
        selection: { ordinal, language: normalizeLanguage(tracks[ordinal].lang) },
        ffprobe: ffmpegPath.slice(0, ffmpegPath.lastIndexOf("/") + 1) + "ffprobe",
        request: {
          ...settings, ...languages, protocolVersion: PROTOCOL_VERSION, backend: "apple", generationMode,
          ffmpegPath, forceTranscription: payload.forceTranscription === true,
        },
      };
      for (const item of items) {
        if (cancelled) break;
        try {
          await run(item, config);
        } catch (error) {
          if (!cancelled) Object.assign(item, { status: "error", message: error.message || "生成失败" });
        }
      }
    } catch (error) {
      for (const item of items) if (item.status === "pending" && !cancelled)
        Object.assign(item, { status: "error", message: error.message });
    } finally {
      for (const item of items) if (["pending", "running"].includes(item.status))
        Object.assign(item, { status: "cancelled", message: "已取消" });
      active = false;
      publish();
      onChanged();
    }
  }

  function cancel() {
    if (!active || cancelled) return;
    cancelled = true;
    publish();
    if (cancelPath) {
      cancellation = utils.exec("/usr/bin/touch", [cancelPath]).then(result => {
        if (result.status !== 0) throw Error();
      }).catch(() => publish("无法中断当前任务，完成后将停止队列。"));
    }
  }

  return {
    active: () => active,
    register(sidebar) {
      sidebar.onMessage("listQueue", () => {
        if (!active) {
          cancelled = false;
          items = localPlaylist(mpv);
        }
        publish();
      });
      sidebar.onMessage("startQueue", start);
      sidebar.onMessage("cancelQueue", cancel);
    },
  };
}

module.exports = { createGenerationQueue };
