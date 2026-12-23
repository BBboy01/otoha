(function () {
  const field = document.getElementById("translation-glossary");
  const status = document.getElementById("translation-glossary-status");
  const preferences = window.iina.preferences;
  const key = "translation_glossary";

  function validate(text) {
    if (text.length > 8192) return "术语表最多 8192 个字符。";
    const seen = new Set();
    for (const [index, line] of text.split(/\r\n?|[\n\u2028\u2029]/).entries()) {
      if (!line.trim()) continue;
      const separator = line.indexOf("=");
      const term = line.slice(0, separator).trim().normalize();
      const replacement = line.slice(separator + 1).trim();
      const prefix = "第 " + (index + 1) + " 行";
      if (separator < 0 || !term || !replacement) return prefix + "需要填写原译文和首选译文。";
      if (replacement.length > 128) return prefix + "的首选译文超过 128 个字符。";
      if (seen.has(term)) return prefix + "的原译文重复。";
      seen.add(term);
    }
    return "";
  }

  function update(save) {
    const error = validate(field.value);
    field.setAttribute("aria-invalid", String(Boolean(error)));
    if (error) {
      status.textContent = error + "未保存。";
      return;
    }
    if (save) {
      preferences.set(key, field.value.trim());
      if (typeof preferences.sync === "function") preferences.sync();
    }
    status.textContent = save ? "已保存" : "尚未保存";
  }

  field.addEventListener("input", () => update(false));
  field.addEventListener("change", () => update(true));
  preferences.get(key, value => {
    field.value = typeof value === "string" ? value : "";
    field.disabled = false;
  });
})();
