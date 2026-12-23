(() => {
  const trigger = document.getElementById("manage-versions");
  if (!trigger) return;
  const panel = document.createElement("dialog");
  panel.id = "version-panel";
  panel.setAttribute("aria-label", "管理版本");
  panel.innerHTML = `<form method="dialog">
    <h3>管理版本</h3>
    <p></p>
    <label>版本别名<input name="alias" type="text" maxlength="40" autofocus /></label>
    <label><input name="preferred" type="checkbox" /> 设为首选版本</label>
    <button type="button" class="status-action">对比其他版本</button>
    <footer><button type="submit" value="cancel" class="secondary">取消</button>
      <button type="submit" value="save" class="primary">保存</button></footer>
  </form>`;
  document.body.append(panel);
  const form = panel.querySelector("form");
  const compare = panel.querySelector("button");
  const { alias, preferred } = form.elements;
  let file, mediaPath;
  trigger.addEventListener("click", () => {
    if (trigger.disabled || !file) return;
    panel.querySelector("p").textContent = file.path.split("/").pop();
    alias.value = file.alias || "";
    preferred.checked = !!file.preferred;
    panel.showModal();
  });
  compare.addEventListener("click", () => {
    panel.close();
    document.getElementById("browser-compare")?.focus();
  });
  form.addEventListener("submit", event => {
    if (event.submitter?.value === "cancel" || trigger.disabled || !file) return;
    iina.postMessage("updateVersion", { mediaPath, path: file.path,
      alias: alias.value, preferred: preferred.checked });
  });
  window.versionPanel = {
    render(state, selected, busy) {
      trigger.disabled = !selected || busy;
      if (panel.open && (trigger.disabled || mediaPath !== state.media?.path ||
          file?.path !== selected?.path)) panel.close();
      file = selected;
      mediaPath = state.media?.path;
      compare.hidden = state.availableSubtitles?.length < 2;
    },
    label(item, fallback, state) {
      const loaded = state.loadedSubtitlePath === item.path;
      const date = Number.isFinite(item.modifiedAt) && new Date(item.modifiedAt * 1000);
      return [
        loaded && "已加载",
        item.alias || fallback,
        item.preferred && "首选",
        item.edited && "已校对",
        item.imported && "SRT 导入",
        Number.isInteger(item.cueCount) && item.cueCount + " 句",
        date && date.toLocaleDateString(),
      ].filter(Boolean).join(" · ");
    },
  };
})();
