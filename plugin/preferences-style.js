(function () {
  const { defaults, normalizeStyle, readStyle } = window.OtohaSubtitleStyle;
  const preferences = window.iina.preferences;
  const font = document.querySelector("#subtitle-font");
  const scale = document.querySelector("#subtitle-scale");
  const opacity = document.querySelector("#subtitle-opacity");
  const color = document.querySelector("#subtitle-color");
  const dimSource = document.querySelector("#subtitle-dim-source");
  const preview = document.querySelector(".style-preview");
  const reset = document.querySelector("#subtitle-style-reset");
  const preset = document.querySelector("#subtitle-preset");
  const presets = {
    standard: defaults,
    cinema: {...defaults, scale: 0.95, weight: "medium", maxLines: 1},
    study: {...defaults, scale: 1.1, backgroundOpacity: 45, dimSource: false, maxLines: 2},
    contrast: {...defaults, scale: 1.25, backgroundOpacity: 85, weight: "bold", dimSource: false, maxLines: 2},
  };
  const presetFields = ["scale", "weight", "maxLines", "dimSource", "position", "backgroundOpacity"];
  const status = document.querySelector("#subtitle-style-status");
  const controls = document.querySelectorAll(".style-panel input");
  const radios = document.querySelectorAll(".style-segments input");
  const percentages = [scale, opacity].map(range => ({
    range, number: document.querySelector(`#${range.id}-value`),
  }));
  const selected = name => document.querySelector(`input[name="${name}"]:checked`).value;

  function current() {
    return normalizeStyle({
      font: font.value, scale: Number(scale.value) / 100, color: color.value,
      backgroundOpacity: Number(opacity.value), dimSource: dimSource.checked,
      weight: selected("weight"), position: selected("position"), maxLines: Number(selected("maxLines")),
    });
  }
  function render() {
    const style = current();
    preset.value = Object.keys(presets).find(key =>
      presetFields.every(field => presets[key][field] === style[field])
    ) || "custom";
    preview.style.fontFamily = style.font;
    preview.style.fontWeight = {regular: "400", medium: "500", bold: "700"}[style.weight];
    preview.style.setProperty("--otoha-subtitle-preview-scale", style.scale);
    preview.style.setProperty("--otoha-subtitle-preview-color", style.color);
    preview.style.setProperty("--otoha-subtitle-preview-opacity", style.backgroundOpacity / 100);
    // Reserve the same space for both languages as the user drags the size slider.
    const previewLines = Math.min(style.maxLines || 3, Math.floor(3 / style.scale));
    preview.style.setProperty("--otoha-subtitle-preview-lines", previewLines);
    preview.classList.toggle("at-top", style.position === "top");
    preview.classList.toggle("dims-source", style.dimSource);
  }
  function fill(style) {
    font.value = style.font;
    scale.value = Math.round(style.scale * 100);
    opacity.value = style.backgroundOpacity;
    color.value = style.color;
    dimSource.checked = style.dimSource;
    for (const radio of radios) radio.checked = radio.value === String(style[radio.name]);
    for (const {range, number} of percentages) number.value = range.value;
    font.setCustomValidity("");
    render();
  }
  function save() {
    for (const {number} of percentages) {
      if (!number.reportValidity()) return;
    }
    const name = font.value.trim();
    if (name && normalizeStyle({font: name}).font !== name) {
      font.setCustomValidity("字体名称不能包含逗号或控制字符，且不能超过 128 个字符。");
      font.reportValidity(); return;
    }
    const style = current();
    fill(style);
    preferences.set("subtitle_style", JSON.stringify(style));
    preferences.set("subtitle_font", style.font);
    preferences.set("subtitle_scale", Math.round(style.scale * 100));
    if (typeof preferences.sync === "function") preferences.sync();
    status.textContent = "已保存，返回播放窗口后应用。";
  }
  for (const {range, number} of percentages) {
    range.addEventListener("input", () => { number.value = range.value; });
    number.addEventListener("input", () => {
      if (number.checkValidity()) range.value = number.value;
    });
  }
  for (const control of controls) {
    control.addEventListener("input", () => {
      if (control === font) font.setCustomValidity("");
      status.textContent = "尚未保存";
      render();
    });
    control.addEventListener("change", save);
  }
  reset.addEventListener("click", () => { fill(defaults); save(); });
  preset.addEventListener("change", () => {
    const style = presets[preset.value];
    if (!style) return;
    fill({...style, font: font.value, color: color.value});
    save();
  });
  const values = {};
  Promise.all(["subtitle_style", "subtitle_font", "subtitle_scale"].map(key => new Promise(resolve => {
    preferences.get(key, value => { values[key] = value; resolve(); });
  }))).then(() => {
    fill(readStyle({get: key => values[key]}));
    for (const control of [...controls, reset, preset]) control.disabled = false;
  });
})();
