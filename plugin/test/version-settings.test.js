const test = require("node:test");
const assert = require("node:assert/strict");
const { createSubtitleSettings } = require("../subtitle-settings.js");
const { createPlugin, helperPath } = require("./main-fixture");

test("version updates are scoped to the open video and preferred file auto-loads", async () => {
  const mediaPath = "/Users/test/Anime episode.mkv";
  const path = "/Users/test/Anime episode [ja to zh-Hans].ass";
  const other = "/Users/test/Anime episode [ja to zh-Hans] (2).ass";
  const options = { autoLoad: true, existingSubtitles: [path, other] };
  const open = async savedPreferences => {
    const plugin = createPlugin({ ...options, savedPreferences });
    plugin.runSidebarLoad();
    await plugin.sidebarHandlers.get("ready")({ helperPath });
    await new Promise(resolve => setImmediate(resolve));
    return plugin;
  };
  const first = await open({});
  const update = first.sidebarHandlers.get("updateVersion");
  update({ mediaPath, path, alias: "保留", preferred: true });
  update({ mediaPath: "/old.mp4", path, alias: "旧视频" });
  await first.sidebarHandlers.get("loadExisting")(other);
  const next = await open(first.preferenceValues);
  const state = next.messages.findLast(message => message.name === "state").payload;
  assert.equal(state.loadedSubtitlePath, path);
  assert.equal(state.selectedSubtitlePath, path);
  assert.equal(state.availableSubtitles.find(file => file.path === path).alias, "保留");
});

test("preferred version survives manual selection but disappears with its file", () => {
  let json;
  const settings = createSubtitleSettings({
    get: () => json,
    set: (_, value) => { json = value; },
    sync() {},
  });
  const files = [{ path: "/a.ass" }, { path: "/b.ass" }];
  const media = "/movie.mp4";
  settings.updateVersion(media, "/a.ass", { alias: "  初稿 ", preferred: true });
  settings.rememberSelection(media, "/b.ass");
  assert.equal(settings.selectedSubtitle(media, files).path, "/b.ass");
  assert.equal(settings.preferredSubtitle(media, files).path, "/a.ass");
  assert.equal(settings.preferredSubtitle(media, files.slice(1)).path, "/b.ass");
  assert.equal(settings.versions(media, files)[0].alias, "初稿");
  assert.deepEqual(settings.versions("/other.mp4", files), files);
  settings.forgetSelection(media, "/a.ass");
  assert.deepEqual(settings.versions(media, files), files);
  assert.equal(settings.preferredSubtitle(media, files).path, "/b.ass");
});
