const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const OtohaSubtitleStyle = require("../subtitle-style.js");

test("presets retain font and colour, reflect adjustments, and reset to defaults", async () => {
  const html = fs.readFileSync(require.resolve("../preferences.html"), "utf8");
  const controls = {};
  function field(id) {
    return {
      id, disabled: true, setCustomValidity() {}, reportValidity: () => true,
      addEventListener(event, listener) { this[event] = listener; },
    };
  }
  for (const [, id] of html.matchAll(/id="(subtitle-[\w-]+)"/g)) controls["#" + id] = field(id);
  const radios = [...html.matchAll(/type="radio" name="(\w+)" value="(\w+)"/g)]
    .map(([, name, value]) => ({...field(), name, value}));
  const preview = {style: {setProperty() {}}, classList: {toggle() {}}};
  const document = {
    querySelector(selector) {
      if (selector === ".style-preview") return preview;
      if (controls[selector]) return controls[selector];
      return radios.find(radio => radio.checked && selector.includes('"' + radio.name + '"'));
    },
    querySelectorAll: selector => selector === ".style-segments input" ? radios : [controls["#subtitle-scale"]],
  };
  const values = {subtitle_style: JSON.stringify({font: "Menlo", color: "#FFE066"})};
  const preferences = {
    get: (key, callback) => callback(values[key]),
    set: (key, value) => { values[key] = value; },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../preferences-style.js"), "utf8"),
    {window: {OtohaSubtitleStyle, iina: {preferences}}, document});
  const preset = controls["#subtitle-preset"];
  assert.equal(preset.disabled, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(preset.disabled, false);
  assert.equal(preset.value, "standard");
  for (const [key, scale, dim, weight] of [
    ["cinema", 95, true, "500"], ["study", 110, false, "400"], ["contrast", 125, false, "700"],
  ]) {
    preset.value = key;
    preset.change();
    assert.equal(preset.value, key);
    assert.equal(values.subtitle_scale, scale);
    assert.equal(values.subtitle_font, "Menlo");
    assert.equal(JSON.parse(values.subtitle_style).color, "#FFE066");
    assert.equal(JSON.parse(values.subtitle_style).dimSource, dim);
    assert.equal(preview.style.fontWeight, weight);
  }
  controls["#subtitle-scale"].value = 134;
  controls["#subtitle-scale"].change();
  assert.equal(preset.value, "custom");
  controls["#subtitle-style-reset"].click();
  assert.equal(preset.value, "standard");
  assert.deepEqual(JSON.parse(values.subtitle_style), OtohaSubtitleStyle.defaults);
});
