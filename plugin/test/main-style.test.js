const test = require("node:test");
const assert = require("node:assert/strict");
const { createPlugin, helperPath } = require("./main-fixture.js");

test("generation uses default, legacy and rich style preferences", async () => {
  const style = {font: "Menlo", scale: 1.4, color: "#FFE066", backgroundOpacity: 76,
    weight: "medium", position: "top", maxLines: 2, dimSource: false};
  for (const [savedPreferences, font, scale, rich] of [
    [{}, "Arial", 1, null],
    [{subtitle_font: "PingFang SC", subtitle_scale: 120}, "PingFang SC", 1.2, null],
    [{subtitle_style: JSON.stringify({font: "Menlo", scale: 1.4, color: "#FFE066", background: true})}, "Menlo", 1.4,
      {...style, backgroundOpacity: 50, weight: "regular", position: "bottom", maxLines: 0, dimSource: true}],
    [{subtitle_style: JSON.stringify(style)}, "Menlo", 1.4, style],
  ]) {
    const plugin = createPlugin({savedPreferences, helperTerminal: "error"});
    plugin.runSidebarLoad();
    plugin.sidebarHandlers.get("ready")({helperPath});
    await plugin.sidebarHandlers.get("start")({trackId: 7, sourceLanguage: "ja", targetLanguage: "zh-Hans"});
    const call = plugin.execCalls.find(item => item.file === helperPath && item.args[0] === "--request-json");
    const request = JSON.parse(call.args[1]);
    assert.equal(request.subtitleFont, font);
    assert.equal(request.subtitleScale, scale);
    assert.deepEqual(request.subtitleStyle, rich);
  }
});
