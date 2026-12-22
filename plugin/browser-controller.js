const { createLoop } = require("./subtitle-edit-tools.js");
const { favoriteKeys } = require("./subtitle-browser.js");

function createBrowserController({
  getContext, getPlayback, seek, play, preferences, readSnapshot, send,
  scheduleLoop = setTimeout, unscheduleLoop = clearTimeout,
}) {
  let current;
  const loop = createLoop({ getPlayback, seek });
  let timer = null;

  function stopLoop() {
    if (timer !== null) unscheduleLoop(timer);
    timer = null;
    loop.stop();
  }

  function startLoop(session, cue) {
    loop.set(cue);
    function tick() {
      if (session !== current) return;
      if (!valid(session, session.path)) return close();
      loop.tick();
      timer = scheduleLoop(tick, 100);
    }
    timer = scheduleLoop(tick, 100);
  }

  function close() {
    current = null;
    stopLoop();
  }

  function valid(session, path) {
    const context = getContext();
    return session === current && !context.busy &&
      context.mediaPath === session.mediaPath &&
      context.outputDirectoryPath === session.outputDirectoryPath &&
      context.files.some((file) => file.path === path);
  }

  function favorites() {
    const records = JSON.parse(preferences.get("subtitle_favorites") || "{}");
    if (!records || typeof records !== "object" || Array.isArray(records))
      throw new Error("无法读取收藏。");
    return records;
  }

  async function read(session, path, comparison) {
    if (!valid(session, path)) return;
    try {
      const { cues } = await readSnapshot(path, session);
      if (!valid(session, path)) return;
      if (!comparison) {
        session.cues = cues;
        session.favoriteKeys = favoriteKeys(cues);
        session.saved = new Set(favorites()[session.key] || []);
      }
      send({ id: session.id, path, cues, favorites: comparison ? [] : [...session.saved] });
    } catch (error) {
      if (current === session)
        send({ id: session.id, path, error: error.message || "读取字幕失败" });
    }
  }

  function handle({ id, action, path, mediaPath, index } = {}) {
    if (action === "open") {
      close();
      const { outputDirectoryPath } = getContext();
      current = { id, path, mediaPath, outputDirectoryPath, key: JSON.stringify([mediaPath, path]) };
      return read(current, path, false);
    }
    if (!current || current.id !== id) return;
    const session = current;
    if (action === "close" || !valid(session, session.path)) return close();
    if (action === "compare") return read(session, path, true);
    if (action === "playback") {
      send({ id, position: getPlayback()?.position });
      return;
    }
    const cue = Number.isInteger(index) && session.cues?.[index];
    if (action === "loop" || action === "seek") stopLoop();
    if (!cue) return;
    if (action === "seek" || action === "loop") {
      seek(cue.start);
      if (action === "loop") {
        play();
        startLoop(session, cue);
      }
    } else if (action === "favorite") {
      const key = session.favoriteKeys[index];
      try {
        const records = favorites();
        const saved = new Set(records[session.key] || []);
        if (saved.has(key)) saved.delete(key);
        else saved.add(key);
        if (saved.size) records[session.key] = [...saved];
        else delete records[session.key];
        preferences.set("subtitle_favorites", JSON.stringify(records));
        preferences.sync();
        session.saved = saved;
        send({ id, favorites: [...saved] });
      } catch {
        send({ id, error: "无法保存收藏。" });
      }
    }
  }
  return { close, handle, register: (sidebar) => sidebar.onMessage("browseSubtitle", handle) };
}

module.exports = { createBrowserController };
