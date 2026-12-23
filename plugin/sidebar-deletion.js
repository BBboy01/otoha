(() => {
  const dialog = document.querySelector("#delete-dialog");
  const trigger = document.querySelector("#delete-button");
  const more = document.querySelector("#more-actions");
  const cancel = document.querySelector("#delete-cancel");
  const confirm = document.querySelector("#delete-confirm");
  const description = document.querySelector("#delete-description");
  const message = document.querySelector("#delete-error");
  let requestId = "";
  let deleting = false;
  const motion = window.createDialogMotion(dialog, more, () => {
    if (!deleting) iina.postMessage("cancelSubtitleDeletion");
  });
  trigger.addEventListener("click", () => iina.postMessage("requestSubtitleDeletion", document.querySelector("#subtitle-choice").value));
  cancel.addEventListener("click", () => iina.postMessage("cancelSubtitleDeletion"));
  confirm.addEventListener("click", () => iina.postMessage("confirmSubtitleDeletion", { requestId }));
  iina.onMessage("deletion", payload => {
    if (["closed", "deleted"].includes(payload.status)) {
      motion.close().then(() => {
        const empty = document.querySelector("#existing-subtitles").hidden;
        const focusTarget = empty ? document.querySelector("#source-language-trigger") || document.querySelector("#source-language") : more;
        focusTarget.focus();
      });
      return;
    }
    requestId = payload.requestId;
    deleting = payload.status === "deleting";
    const language = payload.targetLanguage
      ? `${payload.sourceLanguage || "未知"} → ${payload.targetLanguage}`
      : payload.sourceLanguage || "未知";
    const filename = payload.path?.split("/").pop();
    const target = [payload.title || payload.mediaPath.split("/").pop(), language, filename].filter(Boolean).join(" · ");
    description.textContent = `${target}。删除后无法撤销，正在使用的对应轨道将从播放器卸载。`;
    message.textContent = payload.message || "";
    message.hidden = !payload.message;
    confirm.disabled = deleting; cancel.disabled = deleting;
    confirm.textContent = deleting ? "正在删除" : "删除";
    if (!dialog.open) { motion.open(); cancel.focus(); }
  });
})();
