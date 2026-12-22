window.sidebarQueue = (() => {
  const node = id => document.getElementById(id);
  const panel = node("generation-queue");
  const summary = panel.querySelector("summary");
  const feedback = node("queue-feedback");
  const list = node("queue-files");
  const start = node("queue-start");
  const stop = node("queue-stop");
  const refresh = node("queue-refresh");
  let settings = {};
  let snapshot;
  const selected = () => [...list.querySelectorAll("input:checked")].map(input => input.value);
  function updateActions() {
    const active = snapshot?.active || settings.active;
    panel.hidden = !active && !settings.audio;
    refresh.hidden = start.hidden = Boolean(active);
    stop.hidden = !active;
    stop.disabled = Boolean(snapshot?.cancelled);
    const count = selected().length;
    start.disabled = Boolean(active) || !count || settings.disabled;
    start.textContent = count ? `生成 ${count} 个新版本` : "开始批量生成";
  }
  panel.addEventListener("toggle", () => {
    if (panel.open && !snapshot) iina.postMessage("listQueue", {});
  });
  refresh.addEventListener("click", () => iina.postMessage("listQueue", {}));
  list.addEventListener("change", updateActions);
  stop.addEventListener("click", () => iina.postMessage("cancelQueue", {}));
  start.addEventListener("click", () => {
    start.disabled = true;
    iina.postMessage("startQueue", { ...settings, paths: selected() });
  });
  iina.onMessage("queue", next => {
    const { items, active, cancelled, message } = next;
    const done = items.filter(item => item.status === "completed").length;
    const finished = !active && items.some(item => item.status);
    summary.textContent = active ? `批量生成 · ${done}/${items.length}` : "批量生成";
    feedback.textContent = message || (active && cancelled ? "正在停止…" :
      finished ? `已保存 ${done} 个版本 · 未完成 ${items.length - done} 个` :
      active ? items.find(item => item.status === "running")?.message || "准备中" :
      items.length ? "播放列表 · 依次生成新版本" : "播放列表中没有本地文件");
    const rebuild = !active || !snapshot?.active || snapshot.items.length !== items.length;
    snapshot = next;
    if (rebuild) list.replaceChildren();
    items.forEach((item, index) => {
      if (rebuild) {
        const row = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = item.path;
        input.checked = item.status !== "completed";
        input.hidden = input.disabled = active;
        const name = document.createElement("span");
        name.textContent = item.name;
        name.title = item.path;
        row.append(input, name, document.createElement("small"));
        list.append(row);
      }
      const status = list.children[index].lastElementChild;
      status.textContent = item.message || "";
      status.dataset.status = item.status || "";
    });
    updateActions();
  });
  return {
    update(next) {
      const changed = settings.mediaPath !== next.mediaPath;
      settings = next;
      if ((changed && !next.active && !snapshot?.active && !snapshot?.items.some(item => item.status)) ||
          (next.active && !snapshot)) {
        snapshot = null;
        if (panel.open) iina.postMessage("listQueue", {});
      }
      updateActions();
    },
  };
})();
