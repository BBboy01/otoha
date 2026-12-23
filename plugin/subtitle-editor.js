(() => {
  const ids = [
    "subtitle-editor",
    "editor-discard-dialog",
    "editor-heading",
    "editor-close",
    "editor-undo",
    "editor-file",
    "editor-status",
    "editor-error",
    "editor-fields",
    "editor-cue",
    "editor-previous",
    "editor-next",
    "editor-time",
    "editor-follow",
    "editor-follow-label",
    "editor-follow-tip",
    "editor-dirty",
    "editor-source",
    "editor-translation",
    "editor-save",
    "editor-save-next",
    "editor-save-area",
    "editor-count",
    "editor-keep",
    "editor-discard",
  ];
  const nodes = Object.fromEntries(
    ids.map((id) => [id.replace(/^editor-/, ""), document.getElementById(id)]),
  );
  let session = null;
  let baseline = [];
  let drafts = [];
  let index = 0;
  let currentMedia = "";
  let restoreFocus = null;
  let advanceAfterSave = false;
  let preserveDraftOnClose = true;
  let composing = false;
  let draftTimer = null;
  let undo = [];
  let looping = false;
  let unresolvedDraft = false;
  let editError = "";
  let translating = null,
    requestId = 0;
  let videoIndex = -1,
    savedFocus = null;
  let autoSave = false,
    saveTimer = null;
  let reviewed = new Set(),
    visible = null,
    filter = "all";
  let checkedDrafts,
    issues = [],
    modified = [];
  const positionOf = (i) => (visible ? visible.indexOf(i) : i);
  const rowAt = (i) => (visible ? visible[i] : i);
  const adjacent = (step) => rowAt(positionOf(index) + step);
  function inspect() {
    if (checkedDrafts === drafts) return;
    checkedDrafts = drafts;
    issues = window.subtitleEditTools.inspect(drafts, session?.snapshot?.mode);
    modified = drafts.map(changedCue);
  }
  function changedCue(cue, i) {
    const original = baseline[i];
    return (
      !original ||
      ["start", "end", "source", "translation"].some(
        (key) => cue[key] !== original[key],
      )
    );
  }
  function applyFilter(value) {
    inspect();
    const rows = drafts
      .map((_, i) => i)
      .filter((i) =>
        value === "issues"
          ? issues[i].length
          : value === "modified"
            ? modified[i]
            : !reviewed.has(i),
      );
    if (value !== "all" && !rows.length) return false;
    filter = value;
    visible = value === "all" ? null : rows;
    refreshList();
    if (positionOf(index) < 0) selectCue(rows[0]);
    else showCue();
    return true;
  }
  function resetFilter() {
    visible = null;
    filter = "all";
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    if (
      !autoSave ||
      !session?.snapshot ||
      !attached() ||
      composing ||
      unresolvedDraft ||
      !dirty()
    )
      return;
    saveTimer = setTimeout(() => {
      if (
        !attached() ||
        composing ||
        translating ||
        nodes["discard-dialog"].open ||
        session.status === "error"
      )
        return;
      if (!drafts.some(invalidCue)) save();
    }, 3000);
  }
  const compareDrafts = window.subtitleEditTools.createDirtyCheck();
  const attached = () => !!currentMedia && currentMedia === session?.mediaPath;
  const extras = window.createSubtitleEditControls?.({
    container: nodes.fields,
    undoButton: nodes.undo,
    getCues: () => drafts,
    getIndex: () => index,
    getSnapshot: () => session?.snapshot,
    previous: nodes.previous,
    next: nodes.next,
    replay: () => seek(index, true),
    cursor: (key) =>
      window.subtitleEditTools.cursor(
        nodes[key].value,
        nodes[key].selectionStart,
      ),
    autoSave: (enabled) => {
      autoSave = enabled;
      scheduleSave();
    },
    filter: applyFilter,
    review: (enabled) => {
      if (enabled) reviewed.add(index);
      else reviewed.delete(index);
      render();
    },
    translate: () => {
      if (
        !attached() ||
        unresolvedDraft ||
        translating ||
        session.status === "saving" ||
        session.snapshot?.mode === "source" ||
        !drafts[index]?.source.trim()
      )
        return;
      translating = { cue: drafts[index], requestId: String(++requestId) };
      post("translateSubtitleCue", {
        sessionId: session.sessionId,
        requestId: translating.requestId,
        source: drafts[index].source,
      });
      render();
    },
    refreshPlayback: () =>
      post("refreshSubtitlePlayback", { sessionId: session?.sessionId }),
    change: (next) => {
      if (unresolvedDraft) return;
      editError = "";
      const structural = next.length !== drafts.length;
      remember(structural);
      if (structural) {
        const ids = new Set([...reviewed].map((i) => drafts[i]?.id).filter(Boolean));
        reviewed = new Set();
        next.forEach((cue, i) => {
          if (ids.has(cue.id)) reviewed.add(i);
        });
        resetFilter();
      }
      drafts = next;
      index = Math.min(index, drafts.length - 1);
      refreshList();
      showCue();
      queueDraft();
      scheduleSave();
    },
    select: (position, match) => {
      if (positionOf(position) < 0) applyFilter("all");
      selectCue(position);
      if (!match) return;
      const field = nodes[match.field];
      field.focus();
      field.setSelectionRange(match.at, match.at + match.length);
    },
    undo: () => {
      if (!unresolvedDraft && undo.length) {
        editError = "";
        const previous = undo.pop();
        if (previous.reviewed) {
          reviewed = previous.reviewed;
          resetFilter();
        }
        drafts = previous.cues;
        index = Math.min(index, drafts.length - 1);
        refreshList();
        showCue();
        queueDraft();
        scheduleSave();
      }
    },
    loop: (enabled) => {
      looping = enabled;
      updateLoop();
    },
    restore: (backupID) =>
      post("restoreSubtitleHistory", {
        sessionId: session?.sessionId,
        backupID,
      }),
    restoreDraft: () => {
      const draft = session?.snapshot?.draft;
      if (draft && draft.revision === session.snapshot.revision) {
        unresolvedDraft = false;
        drafts = JSON.parse(JSON.stringify(draft.cues));
        index = draft.index;
        nodes.fields.scrollTop = draft.scrollTop;
        refreshList();
        showCue();
      }
    },
    discardDraft,
  });
  function remember(structural = false) {
    undo.push({ cues: drafts.slice(), reviewed: structural ? reviewed : null });
    if (undo.length > 50) undo.shift();
  }
  function refreshList() {
    const displayed = visible ? visible.map((i) => drafts[i]) : drafts;
    cueList.replace(
      displayed,
      displayed,
      visible ? visible.map((i) => baseline[i]) : baseline,
      true,
    );
    cueList.setVideoIndex(positionOf(videoIndex), false);
    if (looping) updateLoop();
  }
  function updateLoop() {
    post("loopSubtitleCue", {
      sessionId: session?.sessionId,
      cue: looping ? drafts[index] : null,
    });
  }
  function discardDraft() {
    post("persistSubtitleDraft", {
      sessionId: session?.sessionId,
      discard: true,
    });
  }
  function queueDraft() {
    clearTimeout(draftTimer);
    if (
      !session?.snapshot ||
      unresolvedDraft ||
      composing ||
      session.status === "saving"
    )
      return;
    if (!dirty()) {
      if (draftTimer || session.snapshot.draft) discardDraft();
      draftTimer = null;
      return;
    }
    draftTimer = setTimeout(persistDraft, 1000);
  }
  function persistDraft() {
    post("persistSubtitleDraft", {
      sessionId: session.sessionId,
      draft: {
        revision: session.snapshot.revision,
        cues: JSON.parse(JSON.stringify(drafts)),
        index,
        scrollTop: nodes.fields.scrollTop,
      },
    });
  }
  const draftSessions = new Map();
  const post = (name, payload) => iina.postMessage(name, payload);
  const dirty = () => compareDrafts(drafts, baseline);
  const draftKey = (value) =>
    [value.mediaPath, value.path, value.snapshot?.revision].join("\n");
  const time = (seconds) => {
    const milliseconds = Math.round(seconds * 1000);
    return `${String(Math.floor(milliseconds / 3600000)).padStart(2, "0")}:${String(Math.floor(milliseconds / 60000) % 60).padStart(2, "0")}:${String(Math.floor(milliseconds / 1000) % 60).padStart(2, "0")}.${String(milliseconds % 1000).padStart(3, "0")}`;
  };
  const cueList = window.createSubtitleCueList({
    viewport: nodes.cue,
    count: nodes.count,
    videoMarker: document.getElementById("editor-video-marker"),
    onSelect: (i) => selectCue(rowAt(i)),
    onSeek: (i) => seek(rowAt(i)),
  });
  nodes.follow.checked = true;
  const navigate = window.createSidebarNavigation(
    document.getElementById("sidebar-home"),
    nodes["subtitle-editor"],
  );
  const discardMotion = window.createDialogMotion(
    nodes["discard-dialog"],
    nodes.close,
    keepEditing,
  );
  function keepEditing() {
    discardMotion.close();
    scheduleSave();
  }
  function seek(position = index, play = false) {
    if (!attached() || session.status === "saving") return;
    post("seekSubtitleCue", {
      sessionId: session.sessionId,
      index: position,
      time: drafts[position]?.start,
      ...(play ? { play: true } : {}),
    });
    videoIndex = position;
    cueList.setVideoIndex(positionOf(position), true);
  }
  function selectCue(position) {
    if (
      session?.status === "saving" ||
      !Number.isInteger(position) ||
      position < 0 ||
      position >= drafts.length ||
      position === index
    )
      return;
    index = position;
    if (nodes.follow.checked) seek();
    showCue(true);
    queueDraft();
    if (looping) updateLoop();
  }
  function render() {
    if (!session) return;
    const changed = dirty();
    const saving = session.status === "saving";
    const detached = !attached();
    const available = drafts.length > 0;
    nodes.fields.dataset.loading = String(
      session.status === "loading" && !available,
    );
    nodes.fields.hidden = nodes["save-area"].hidden = false;
    nodes.close.disabled = saving;
    for (const field of [nodes.source, nodes.translation])
      field.disabled = !available || saving || unresolvedDraft;
    cueList.setDisabled(!available || saving);
    nodes.previous.disabled = saving || positionOf(index) <= 0;
    nodes.next.disabled =
      saving || positionOf(index) >= (visible?.length ?? drafts.length) - 1;
    nodes.follow.disabled = !available || saving || detached;
    nodes.save.disabled =
      !available || saving || detached || unresolvedDraft || !changed;
    nodes["save-next"].disabled =
      !available ||
      saving ||
      detached ||
      unresolvedDraft ||
      nodes.next.disabled;
    nodes.dirty.hidden = !changed;
    nodes.translation.hidden = session.snapshot?.mode === "source";
    const translationLabel = document.querySelector?.(
      'label[for="editor-translation"]',
    );
    if (translationLabel) translationLabel.hidden = nodes.translation.hidden;
    if (
      translating &&
      (translating.cue !== drafts[index] || detached || saving)
    )
      translating = null;
    if (!composing) inspect();
    extras?.render({
      issues,
      modified,
      filter,
      reviewed,
      autoSave,
      translating: !!translating,
      session,
      dirty: changed,
      undo: undo.length,
      looping,
      unresolvedDraft,
      disabled: !available || saving || detached,
    });
    if (available)
      cueList.update(
        positionOf(index),
        drafts[index],
        JSON.stringify(drafts[index]) !== JSON.stringify(baseline[index]),
        composing,
      );
    const status = saving
      ? "正在保存字幕"
      : detached
        ? "视频已切换，草稿已保留"
        : unresolvedDraft
          ? "请先恢复或丢弃保留的草稿"
          : session.message || "";
    if (nodes.status.textContent !== status) nodes.status.textContent = status;
    const error = session.status === "error" ? session.message : editError;
    if (nodes.error.textContent !== error) nodes.error.textContent = error;
    nodes.error.hidden = !nodes.error.textContent;
  }
  function showCue(animate = false) {
    const cue = drafts[index];
    if (!cue) return;
    cueList.select(positionOf(index), Boolean(animate));
    nodes.source.value = drafts[index].source;
    nodes.translation.value = drafts[index].translation || "";
    nodes.time.textContent = `${time(cue.start)} – ${time(cue.end)}`;
    render();
  }
  function close(discard = false) {
    clearTimeout(saveTimer);
    if (session?.status === "saving") return;
    preserveDraftOnClose = !discard;
    clearTimeout(draftTimer);
    if (discard) discardDraft();
    else if (session?.snapshot && !unresolvedDraft && dirty()) persistDraft();
    looping = false;
    updateLoop();
    if (discard && session) draftSessions.delete(draftKey(session));
    if (nodes["discard-dialog"].open) discardMotion.close(true);
    post("closeSubtitleEditor");
  }
  function requestClose() {
    if (session?.status === "saving") return;
    if (dirty()) discardMotion.open();
    else close();
  }
  function invalidCue(text) {
    return (
      !text.source.trim() ||
      (session.snapshot.mode !== "source" && !text.translation?.trim()) ||
      !Number.isFinite(text.start) ||
      !Number.isFinite(text.end) ||
      text.start < 0 ||
      text.end <= text.start
    );
  }
  function save(advance = false) {
    if (advance && nodes["save-next"].disabled) return;
    if (advance && !dirty()) {
      reviewed.add(index);
      selectCue(adjacent(1));
      nodes.source.focus();
      return;
    }
    if (nodes.save.disabled) return;
    const invalid = drafts.findIndex(invalidCue);
    if (invalid >= 0) {
      if (positionOf(invalid) < 0) applyFilter("all");
      index = invalid;
      showCue();
      editError = "每句字幕都需要原文和译文。";
      render();
      (drafts[index].source.trim() ? nodes.translation : nodes.source).focus();
      return;
    }
    advanceAfterSave = advance;
    editError = "";
    const field = document.activeElement;
    savedFocus =
      !advance && [nodes.source, nodes.translation].includes(field)
        ? {
            field,
            start: field.selectionStart,
            end: field.selectionEnd,
            scrollTop: nodes.fields.scrollTop,
          }
        : null;
    clearTimeout(saveTimer);
    clearTimeout(draftTimer);
    session = { ...session, status: "saving" };
    render();
    post("saveSubtitleEdits", {
      sessionId: session.sessionId,
      ...(drafts[0]?.id
        ? { cues: drafts.map((text) => ({ ...text })) }
        : {
            texts: drafts.map(({ source, translation }) => ({
              source,
              translation,
            })),
          }),
    });
  }
  iina.onMessage("editor", (next) => {
    if (next.status === "translated" || next.status === "translationError") {
      if (
        session?.sessionId !== next.sessionId ||
        !translating ||
        translating.requestId !== next.requestId
      )
        return;
      const pending = translating;
      translating = null;
      if (
        !composing &&
        attached() &&
        pending.cue === drafts[index] &&
        next.status === "translated" &&
        next.translation?.trim()
      ) {
        editError = "";
        if (nodes.translation.value === next.translation) scheduleSave();
        else {
          nodes.translation.value = next.translation;
          handleInput();
        }
      } else if (next.status === "translationError") {
        editError = next.message || "翻译失败";
      }
      render();
      return;
    }
    if (next.playback) window.subtitleEditorPlayback = next.playback;
    if (next.status === "playback") {
      if (session?.sessionId === next.sessionId)
        extras?.updatePlayback(next.playback);
      return;
    }
    if (next.status === "draftSaved") {
      if (session?.sessionId === next.sessionId) {
        session.snapshot.draft = next.draft;
        if (!next.draft) unresolvedDraft = false;
        render();
      }
      return;
    }
    if (next.status === "draftError") {
      nodes.error.textContent = next.message;
      nodes.error.hidden = false;
      return;
    }
    if (next.status === "closed") {
      clearTimeout(saveTimer);
      if (session && preserveDraftOnClose && session.snapshot) {
        draftSessions.set(draftKey(session), {
          reviewed,
          drafts: drafts.map((draft) => ({ ...draft })),
          index,
          scrollTop: nodes.fields.scrollTop,
        });
      }
      session = null;
      clearTimeout(draftTimer);
      undo = [];
      baseline = [];
      drafts = [];
      advanceAfterSave = false;
      if (nodes["discard-dialog"].open) discardMotion.close(true);
      navigate(false);
      if (
        restoreFocus &&
        !restoreFocus.disabled &&
        restoreFocus.getClientRects().length
      )
        restoreFocus.focus();
      else {
        const mediaName = document.getElementById("media-name");
        mediaName.tabIndex = -1;
        mediaName.focus();
      }
      return;
    }
    const fresh = session?.sessionId !== next.sessionId;
    session = { ...session, ...next };
    if (fresh) {
      editError = "";
      videoIndex = -1;
      savedFocus = null;
      translating = null;
      composing = autoSave = false;
      clearTimeout(saveTimer);
      resetFilter();
      reviewed = new Set();
      clearTimeout(draftTimer);
      draftTimer = null;
      cueList.setVideoIndex(-1, false);
      baseline = [];
      drafts = [];
      index = 0;
      cueList.replace([], [], []);
      nodes.source.value = nodes.translation.value = "";
      nodes.time.textContent = nodes.count.textContent = "";
      advanceAfterSave = false;
      preserveDraftOnClose = true;
      restoreFocus = document.activeElement;
      nodes.file.textContent = next.path?.split("/").pop() || "";
      navigate(true);
      nodes.close.focus({ preventScroll: true });
    }
    if (next.status === "error") advanceAfterSave = false;
    if (next.snapshot && (next.status === "ready" || next.status === "saved")) {
      editError = "";
      clearTimeout(draftTimer);
      draftTimer = null;
      if (next.status === "saved") undo = [];
      unresolvedDraft = Boolean(next.snapshot.draft);
      const initialSnapshot = !drafts.length;
      const key = draftKey(next);
      const cached = draftSessions.get(key);
      draftSessions.delete(key);
      baseline = next.snapshot.cues.map((cue) => ({ ...cue }));
      drafts = cached?.drafts.length
        ? cached.drafts.map((draft) => ({ ...draft }))
        : baseline.map((text) => ({ ...text }));
      index = Math.min(cached?.index ?? index, drafts.length - 1);
      nodes.fields.scrollTop = cached?.scrollTop || 0;
      if (cached?.reviewed) reviewed = cached.reviewed;
      if (visible && visible.some((i) => i >= drafts.length)) resetFilter();
      const advance = next.status === "saved" && advanceAfterSave;
      if (next.status === "saved") draftSessions.delete(draftKey(next));
      if (advance) {
        reviewed.add(index);
        index = Math.min(adjacent(1) ?? index, drafts.length - 1);
        advanceAfterSave = false;
      }
      refreshList();
      showCue(advance);
      if (nodes.follow.checked && (fresh || initialSnapshot || advance)) seek();
      if (next.status === "ready" || advance) nodes.source.focus();
    }
    render();
    if (savedFocus && ["saved", "error"].includes(next.status)) {
      const { field, start, end, scrollTop } = savedFocus;
      savedFocus = null;
      field.focus({ preventScroll: true });
      field.setSelectionRange?.(start, end);
      nodes.fields.scrollTop = scrollTop;
    }
  });
  for (const field of [nodes.source, nodes.translation]) {
    field.addEventListener("compositionstart", () => {
      composing = true;
      clearTimeout(saveTimer);
      clearTimeout(draftTimer);
    });
    field.addEventListener("compositionend", () => {
      composing = false;
      queueDraft();
      scheduleSave();
      render();
    });
    field.addEventListener("input", handleInput);
  }
  function handleInput() {
    if (!drafts[index] || unresolvedDraft) return;
    if (
      drafts[index].source === nodes.source.value &&
      (drafts[index].translation || "") === nodes.translation.value
    )
      return;
    editError = "";
    remember();
    const previous = drafts;
    drafts = drafts.slice();
    drafts[index] = {
      ...drafts[index],
      source: nodes.source.value,
      translation: nodes.translation.value,
    };
    if (!composing && checkedDrafts === previous) {
      issues[index] = window.subtitleEditTools.inspectCue(
        drafts[index],
        session.snapshot.mode,
        issues[index].includes("时间重叠"),
      );
      modified[index] = changedCue(drafts[index], index);
      checkedDrafts = drafts;
    }
    queueDraft();
    scheduleSave();
    render();
  }
  nodes.fields.addEventListener("scroll", queueDraft);
  nodes.previous.addEventListener("click", () => selectCue(adjacent(-1)));
  nodes.next.addEventListener("click", () => selectCue(adjacent(1)));
  nodes.follow.addEventListener("change", () => {
    cueList.setFollow(nodes.follow.checked);
    if (nodes.follow.checked) seek();
  });
  nodes["follow-tip"].hidden = true;
  for (const name of ["mouseenter", "mouseleave"])
    nodes["follow-label"].addEventListener(name, () => {
      nodes["follow-tip"].hidden = name === "mouseleave";
    });
  for (const name of ["focus", "blur"])
    nodes.follow.addEventListener(name, () => {
      nodes["follow-tip"].hidden = name === "blur";
    });
  nodes.follow.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || nodes["follow-tip"].hidden) return;
    nodes["follow-tip"].hidden = true;
    event.preventDefault();
    event.stopPropagation();
  });
  nodes.save.addEventListener("click", () => save());
  nodes["save-next"].addEventListener("click", () => save(true));
  nodes.close.addEventListener("click", requestClose);
  nodes.keep.addEventListener("click", keepEditing);
  nodes.discard.addEventListener("click", () => close(true));
  nodes["subtitle-editor"].addEventListener("cancel", (event) => {
    event.preventDefault();
    requestClose();
  });
  nodes["subtitle-editor"].addEventListener("keydown", (event) => {
    if (composing || event.isComposing || nodes["discard-dialog"].open) return;
    if (event.key === "Escape" && !nodes["discard-dialog"].open) {
      event.preventDefault();
      requestClose();
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
      const shortcut = {
        s: () => save(),
        enter: () => save(true),
        r: () => seek(index, true),
        arrowup: () => selectCue(adjacent(-1)),
        arrowdown: () => selectCue(adjacent(1)),
      }[event.key.toLowerCase()];
      if (!shortcut) return;
      event.preventDefault();
      shortcut();
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (dirty()) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  window.subtitleEditorUI = {
    onState: (state) => {
      currentMedia = state.media?.path || "";
      if (!attached()) clearTimeout(saveTimer);
      if (session && currentMedia !== session.mediaPath && looping) {
        looping = false;
        updateLoop();
      }
      render();
    },
  };
})();
