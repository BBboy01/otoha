const test = require("node:test");
const assert = require("node:assert/strict");
const { defaults, normalizeStyle, readStyle } = require("../subtitle-style.js");

test("style validates preferences and migrates font and size", () => {
  assert.deepEqual(normalizeStyle({font: " Menlo ", scale: 1.2, color: "#ffcc00", background: true, dimSource: false}),
    {...defaults, font: "Menlo", scale: 1.2, color: "#FFCC00", backgroundOpacity: 50, dimSource: false});
  assert.deepEqual(normalizeStyle({font: "Arial,42", scale: 9, color: "red"}),
    {...defaults, scale: 3});
  const values = {subtitle_font: "Songti SC", subtitle_scale: 120, subtitle_style: "{"};
  assert.equal(readStyle({get: key => values[key]}).font, "Songti SC");
  assert.equal(readStyle({get: key => values[key]}).scale, 1.2);
});

test("style restores saved display controls and migrates legacy black backgrounds", () => {
  const saved = {backgroundOpacity: 76, weight: "medium", position: "top", maxLines: 2};
  assert.deepEqual(readStyle({get: () => JSON.stringify(saved)}), {...defaults, ...saved});
  assert.equal(normalizeStyle({background: true}).backgroundOpacity, 50);
  assert.equal(normalizeStyle({background: true, backgroundOpacity: 0}).backgroundOpacity, 0);
  assert.equal(normalizeStyle({background: false}).backgroundOpacity, 0);
  assert.deepEqual(normalizeStyle({backgroundOpacity: "80", weight: "heavy", position: "middle", maxLines: 4}), defaults);
  assert.equal(normalizeStyle({backgroundOpacity: 200}).backgroundOpacity, 100);
  assert.equal(normalizeStyle({backgroundOpacity: -10}).backgroundOpacity, 0);
  for (const maxLines of [0, 1, 2, 3]) assert.equal(normalizeStyle({maxLines}).maxLines, maxLines);
  assert.equal(normalizeStyle({weight: "bold"}).weight, "bold");
});

test("style accepts enlarged scale range and preserves precise percentages", () => {
  for (const scale of [0.5, 1.37, 2, 3]) assert.equal(normalizeStyle({scale}).scale, scale);
  assert.equal(normalizeStyle({scale: 0.1}).scale, 0.5);
});
