const { PROTOCOL_VERSION, ERROR_CODES } = require("./protocol.js");
const { createLoop } = require("./subtitle-edit-tools.js");

function createSubtitleEditorController({
  file,
  utils,
  getContext,
  send,
  onChanged,
  onSaved,
  seek,
  play = () => {},
  getPlayback = () => null,
  scheduleLoop = setTimeout,
  unscheduleLoop = clearTimeout,
}) {
  let session = null;
  let sequence = 0;
  let loop = null;
  let loopTimer = null;
  let pendingDraft = null;
  const playbackLoop = createLoop({ getPlayback, seek });
  function stopLoop() {
    loop = null;
    playbackLoop.stop();
    if (loopTimer !== null) unscheduleLoop(loopTimer);
    loopTimer = null;
  }

  function publish(status, message = "", errorCode = null) {
    if (!session) return;
    session.status = status;
    send({
      sessionId: session.id,
      status,
      message,
      errorCode,
      mediaPath: session.input.mediaPath,
      path: session.input.subtitlePath,
      snapshot: session.snapshot,
      playback: getPlayback(),
    });
    onChanged();
  }

  function currentContext() {
    const context = getContext();
    if (
      !session ||
      context.busy ||
      context.mediaPath !== session.input.mediaPath ||
      context.outputDirectoryPath !== session.input.outputDirectoryPath ||
      !context.files.some((item) => item.path === session.input.subtitlePath)
    ) {
      throw Object.assign(
        new Error("视频或字幕库已切换。草稿已保留，请回到原视频后再保存。"),
        { code: "subtitle.editOutsideLibrary" },
      );
    }
    return context;
  }

  async function request(command, input) {
    const context = getContext();
    if (!context.helperPath)
      throw new Error("字幕工具尚未就绪，请重新打开侧栏。");
    let temporaryPath = null;
    const responsePath = `@tmp/otoha-edit-response-${Date.now()}-${++sequence}.json`;
    try {
      let argument = JSON.stringify(input);
      if (command === "--save-subtitle-file" || command === "--translate-cue-file") {
        temporaryPath = `@tmp/otoha-edit-${Date.now()}-${++sequence}.json`;
        file.write(temporaryPath, argument);
        argument = utils.resolvePath(temporaryPath);
        if (!argument) throw new Error("无法创建字幕保存请求。");
      }
      file.write(responsePath, "");
      const responseFile = utils.resolvePath(responsePath);
      if (!responseFile) throw new Error("无法创建字幕响应文件。");
      const result = await utils.exec(context.helperPath, [
        command,
        argument,
        "--subtitle-response-file",
        responseFile,
      ]);
      if (!result || result.status !== 0)
        throw new Error(String(result?.stderr || "字幕工具运行失败，请重试。"));
      const response = JSON.parse(file.read(responseFile));
      if (
        response.protocolVersion !== PROTOCOL_VERSION ||
        response.requestId !== input.requestId
      )
        throw new Error("字幕工具返回无效响应。");
      if (response.code) {
        if (!ERROR_CODES.includes(response.code))
          throw new Error("字幕工具返回未知错误。");
        throw Object.assign(new Error(response.message || "字幕保存失败。"), {
          code: response.code,
        });
      }
      if (command === "--translate-cue-file") {
        if (typeof response.translation !== "string" || !response.translation.trim())
          throw new Error("翻译结果为空，请重试。");
        return response.translation;
      }
      const snapshot = response.snapshot;
      if (
        !snapshot ||
        snapshot.path !== input.subtitlePath ||
        !/^[a-f0-9]{64}$/.test(snapshot.revision) ||
        !Array.isArray(snapshot.cues) ||
        !snapshot.cues.length ||
        snapshot.cues.some(
          (cue) =>
            !Number.isFinite(cue.start) ||
            !Number.isFinite(cue.end) ||
            cue.start < 0 ||
            cue.end <= cue.start ||
            typeof cue.source !== "string" ||
            (snapshot.mode !== "source" && typeof cue.translation !== "string"),
        )
      )
        throw new Error("字幕工具返回无效片段。");
      return snapshot;
    } finally {
      for (const path of [temporaryPath, responsePath].filter(Boolean)) {
        try {
          file.delete(path);
        } catch {}
      }
    }
  }

  async function open(path) {
    if (session) return;
    const context = getContext();
    if (
      context.busy ||
      !context.mediaPath ||
      !context.files.some((item) => item.path === path)
    )
      return;
    session = {
      id: `edit-${Date.now()}-${++sequence}`,
      snapshot: null,
      status: "loading",
      input: {
        protocolVersion: PROTOCOL_VERSION,
        requestId: `read-${sequence}`,
        mediaPath: context.mediaPath,
        subtitlePath: path,
        outputDirectoryPath: context.outputDirectoryPath,
      },
    };
    const active = session;
    publish("loading", "正在读取字幕");
    try {
      const snapshot = await request("--read-subtitle-json", active.input);
      if (session !== active) return;
      active.snapshot = snapshot;
      publish("ready");
    } catch (error) {
      if (session === active)
        publish(
          "error",
          error.message || String(error),
          error.code || "subtitle.libraryFailed",
        );
    }
  }

  async function save(payload = {}) {
    if (
      !session ||
      session.id !== payload.sessionId ||
      !session.snapshot ||
      session.status === "saving"
    )
      return;
    const active = session;
    try {
      currentContext();
      const texts = payload.cues || payload.texts;
      if (
        !Array.isArray(texts) ||
        (!payload.cues && texts.length !== active.snapshot.cues.length) ||
        texts.some(
          (text) =>
            typeof text.source !== "string" ||
            (active.snapshot.mode !== "source" &&
              typeof text.translation !== "string") ||
            !text.source.trim() ||
            (active.snapshot.mode !== "source" && !text.translation.trim()),
        )
      )
        throw new Error("每句字幕都需要原文和译文。");
      publish("saving", "正在保存字幕");
      if (pendingDraft) await pendingDraft;
      if (session !== active) return;
      currentContext();
      const snapshot = await request("--save-subtitle-file", {
        ...active.input,
        requestId: `save-${++sequence}`,
        revision: active.snapshot.revision,
        ...(payload.cues ? { cues: texts } : { texts }),
      });
      if (session !== active) return;
      active.snapshot = snapshot;
      let current = false;
      try {
        currentContext();
        current = true;
      } catch {}
      if (current)
        await onSaved(active.input.subtitlePath, active.input.mediaPath);
      publish(
        "saved",
        current ? "已保存" : "字幕已保存；视频或字幕库已切换，未重新加载。",
      );
    } catch (error) {
      if (session === active)
        publish(
          "error",
          error.message || String(error),
          error.code || "subtitle.publishFailed",
        );
    }
  }

  async function close() {
    if (session?.status === "saving") return;
    const active = session;
    if (!active) return;
    if (pendingDraft && !(await pendingDraft)) return;
    if (session !== active) return;
    stopLoop();
    session = null;
    send({ status: "closed" });
    onChanged();
  }

  function seekCue(payload = {}) {
    if (
      !session ||
      session.id !== payload.sessionId ||
      session.input.mediaPath !== getContext().mediaPath
    )
      return;
    const cue = session.snapshot?.cues[payload.index];
    const time =
      Number.isFinite(payload.time) && payload.time >= 0
        ? payload.time
        : cue?.start;
    if (Number.isFinite(time)) {
      seek(time);
      if (payload.play === true) play();
    }
  }

  function persistDraft(payload = {}) {
    if (
      !session ||
      payload.sessionId !== session.id ||
      session.status === "saving" ||
      (payload.draft && payload.draft.revision !== session.snapshot?.revision)
    )
      return;
    const active = session;
    pendingDraft = (pendingDraft || Promise.resolve(true)).then(async () => {
      try {
        const snapshot = await request("--save-subtitle-file", {
          ...active.input,
          requestId: `draft-${++sequence}`,
          action: payload.discard ? "discardDraft" : "draft",
          draft: payload.draft,
        });
        if (session === active) {
          active.snapshot.draft = snapshot.draft;
          send({
            sessionId: active.id,
            status: "draftSaved",
            draft: snapshot.draft || null,
          });
        }
        return true;
      } catch (error) {
        if (session === active)
          send({
            sessionId: active.id,
            status: "draftError",
            message: error.message,
          });
        return false;
      }
    });
    return pendingDraft;
  }
  async function restore(payload = {}) {
    if (
      !session ||
      payload.sessionId !== session.id ||
      session.status === "saving"
    )
      return;
    const active = session;
    try {
      currentContext();
      publish("saving", "正在恢复字幕");
      if (pendingDraft) await pendingDraft;
      if (session !== active) return;
      currentContext();
      active.snapshot = await request("--save-subtitle-file", {
        ...active.input,
        requestId: `restore-${++sequence}`,
        action: "restore",
        revision: active.snapshot.revision,
        backupID: payload.backupID,
      });
      if (session !== active) return;
      let current = false;
      try {
        currentContext();
        current = true;
      } catch {}
      if (current)
        await onSaved(active.input.subtitlePath, active.input.mediaPath);
      publish(
        "saved",
        current ? "已恢复" : "字幕已恢复；视频或字幕库已切换，未重新加载。",
      );
    } catch (error) {
      if (session === active) publish("error", error.message, error.code);
    }
  }
  function setLoop(payload = {}) {
    stopLoop();
    if (!session || payload.sessionId !== session.id || !payload.cue) return;
    const cue = payload.cue;
    if (
      !Number.isFinite(cue.start) ||
      !Number.isFinite(cue.end) ||
      cue.start < 0 ||
      cue.end <= cue.start
    )
      return;
    const active = { cue, mediaPath: session.input.mediaPath };
    loop = active;
    playbackLoop.set(cue);
    function tick() {
      if (loop !== active) return;
      if (!session || active.mediaPath !== getContext().mediaPath) {
        stopLoop();
        return;
      }
      playbackLoop.tick();
      if (loop === active) loopTimer = scheduleLoop(tick, 100);
    }
    loopTimer = scheduleLoop(tick, 100);
  }

  async function translateCue(payload = {}) {
    if (!session?.snapshot || session.id !== payload.sessionId) return;
    const active = session;
    const reply = { sessionId: active.id, requestId: payload.requestId };
    try {
      const context = currentContext();
      const subtitle = context.files.find(item => item.path === active.input.subtitlePath);
      if (active.snapshot.mode === "source" || !subtitle.sourceLanguage || !subtitle.targetLanguage)
        throw new Error("请先选择带语言信息的双语字幕。");
      if (typeof payload.source !== "string" || !payload.source.trim())
        throw new Error("请填写原文。");
      const translation = await request("--translate-cue-file", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: `translate-${++sequence}`,
        source: payload.source,
        sourceLanguage: subtitle.sourceLanguage,
        targetLanguage: subtitle.targetLanguage,
        translationGlossary: context.translationGlossary,
      });
      if (session !== active) return;
      currentContext();
      send({ ...reply, status: "translated", translation });
    } catch (error) {
      if (session === active)
        send({ ...reply, status: "translationError", message: error.message });
    }
  }

  function register(sidebar) {
    sidebar.onMessage("translateSubtitleCue", translateCue);
    sidebar.onMessage("editSubtitle", open);
    sidebar.onMessage("saveSubtitleEdits", save);
    sidebar.onMessage("closeSubtitleEditor", close);
    sidebar.onMessage("seekSubtitleCue", seekCue);
    sidebar.onMessage("persistSubtitleDraft", persistDraft);
    sidebar.onMessage("restoreSubtitleHistory", restore);
    sidebar.onMessage("loopSubtitleCue", setLoop);
    sidebar.onMessage("refreshSubtitlePlayback", (payload = {}) => {
      if (
        !session ||
        session.id !== payload.sessionId ||
        session.input.mediaPath !== getContext().mediaPath
      )
        return;
      send({
        sessionId: session.id,
        status: "playback",
        playback: getPlayback(),
      });
    });
  }
  return {
    readSnapshot(path, context) {
      return request("--read-subtitle-json", {
        protocolVersion: PROTOCOL_VERSION,
        requestId: `browse-${++sequence}`,
        mediaPath: context.mediaPath,
        subtitlePath: path,
        outputDirectoryPath: context.outputDirectoryPath,
      });
    },
    open,
    save,
    close,
    seekCue,
    register,
    stopLoop,
    isOpen: () => Boolean(session),
  };
}

module.exports = { createSubtitleEditorController };
