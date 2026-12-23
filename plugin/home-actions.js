(() => {
  const byId = id => document.getElementById(id);
  const menu = byId("action-list");
  const more = byId("more-actions");
  const toggle = byId("toggle-generation");
  const form = byId("job-form");
  const suggest = byId("suggest-language");
  function showMenu(open) {
    menu.hidden = !open;
    more.setAttribute("aria-expanded", String(open));
    if (open) menu.querySelector("button:enabled")?.focus();
  }
  more.onclick = () => showMenu(menu.hidden);
  menu.addEventListener("click", event => {
    if (event.target.closest("button")) {
      showMenu(false);
      more.focus();
    }
  }, true);
  document.addEventListener("click", event => {
    if (!more.contains(event.target) && !menu.contains(event.target)) showMenu(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !menu.hidden) {
      showMenu(false);
      more.focus();
    }
  });
  byId("show-in-finder").onclick = () => byId("reveal-button").click();
  suggest.onclick = () => {
    const field = byId("source-language");
    field.value = suggest.value;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  };
  function expand(show) {
    form.hidden = !show;
    toggle.setAttribute("aria-expanded", String(show));
  }
  toggle.onclick = () => expand(form.hidden);
  let previous;
  window.homeActions = {
    render(state, view, source, mode, strategy) {
      const existing = source === "existing-subtitle";
      const hasVersion = Boolean(view.subtitle);
      const key = JSON.stringify([state.media?.path, hasVersion, state.job?.status]);
      if (key !== previous) {
        expand(!hasVersion || !view.capabilities.configure || ["failed", "error"].includes(state.job?.status));
        previous = key;
      }
      byId("show-in-finder").disabled = !hasVersion || !view.capabilities.configure;
      byId("manage-versions").disabled = !hasVersion || !view.capabilities.configure;
      toggle.textContent = hasVersion ? "生成新字幕" : "生成字幕";
      const index = view.tracks.findIndex(track => String(track.id) === String(view.trackId));
      const language = state.suggestedLanguages?.[index];
      suggest.hidden = existing || !language || language === view.sourceLanguage || !view.capabilities.configure;
      suggest.value = language || "";
      suggest.textContent = "使用音轨语言 · " + (language || "");
      byId("generation-plan").textContent = existing ? "沿用字幕时间轴并翻译" :
        (strategy === "force" ? "重新识别音频" : "优先复用转录，无缓存时识别音频") +
        (mode === "source" ? " · 仅原文" : " · 翻译为双语");
    },
  };
})();
