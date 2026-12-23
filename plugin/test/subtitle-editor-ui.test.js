const test = require("node:test");
const assert = require("node:assert/strict");
const { fixture } = require("./subtitle-editor-fixture");

test("filtered cue navigation and playback keep document indices", () => {
  const f = fixture();
  f.edit.review(true);
  f.edit.filter("unreviewed");
  assert.equal(f.cueList.total, 1);
  assert.equal(f.cueList.index, 0);
  assert.equal(f.edit.getIndex(), 1);
  assert.equal(f.posts.at(-1).payload.index, 1);
  f.input("translation", " ");
  f.edit.filter("issues");
  assert.equal(f.cueList.total, 1);
  f.edit.filter("all");
  assert.equal(f.cueList.videoIndex, 1);
  f.edit.filter("modified");
  f.input("translation", "修订");
  f.click("save");
  assert.equal(f.posts.at(-1).payload.texts[1].translation, "修订");
});

test("autosaving restores caret and scroll after writing", () => {
  const f = fixture();
  f.edit.autoSave(true);
  f.input("translation", "已改");
  const field = f.node("translation");
  field.focus();
  field.selectionStart = 1;
  field.selectionEnd = 2;
  field.setSelectionRange = (start, end) => {
    field.range = [start, end];
  };
  f.node("fields").scrollTop = 61;
  f.flushDraft();
  f.document.activeElement = null;
  f.emit("saved", { snapshot: { ...f.snapshot, cues: f.edit.getCues() } });
  assert.equal(f.document.activeElement, field);
  assert.deepEqual(field.range, [1, 2]);
  assert.equal(f.node("fields").scrollTop, 61);
});

test("single cue translation preserves neighboring text, supports undo and ignores stale replies", () => {
  const f = fixture();
  f.edit.translate();
  const first = f.posts.at(-1);
  assert.equal(first.name, "translateSubtitleCue");
  assert.equal(first.payload.source, f.snapshot.cues[0].source);
  f.input("translation", "手动");
  f.emit("translated", {
    requestId: first.payload.requestId,
    translation: "过期",
  });
  assert.equal(f.node("translation").value, "手动");
  f.edit.translate();
  f.emit("translated", {
    requestId: f.posts.at(-1).payload.requestId,
    translation: "新译文",
  });
  assert.equal(f.node("translation").value, "新译文");
  assert.equal(f.edit.getCues()[1].translation, "自编二");
  f.edit.undo();
  assert.equal(f.node("translation").value, "手动");
});

test("editor shortcuts respect composition and replay requests playback", () => {
  const f = fixture();
  const key = (key, isComposing = false) =>
    f.nodes.get("subtitle-editor").listeners.get("keydown")({
      key,
      isComposing,
      metaKey: true,
      preventDefault() {},
    });
  key("Enter", true);
  assert.equal(f.edit.getIndex(), 0);
  key("Enter");
  assert.equal(f.edit.getIndex(), 1);
  key("r");
  assert.equal(f.posts.at(-1).payload.play, true);
});

test("autosave is opt-in, waits for composition and cancels on media change", () => {
  const f = fixture();
  f.edit.autoSave(true);
  f.node("source").listeners.get("compositionstart")();
  f.input("source", "编");
  f.flushDraft();
  assert.equal(f.posts.length, 0);
  f.node("source").listeners.get("compositionend")();
  f.flushDraft();
  assert.equal(f.posts.at(-1).name, "saveSubtitleEdits");
  const g = fixture();
  g.edit.autoSave(true);
  g.input("source", "不写回");
  g.onState("/other.mp4");
  g.flushDraft();
  assert.equal(
    g.posts.some((post) => post.name === "saveSubtitleEdits"),
    false,
  );
});

test("translation retry and corrected input resume autosave without stale errors", () => {
  for (const recovery of ["retry", "manual", "validation"]) {
    const f = fixture();
    f.edit.autoSave(true);
    if (recovery === "validation") {
      f.input("translation", " ");
      f.click("save");
    } else {
      f.edit.translate();
      f.emit("translationError", {
        requestId: f.posts.at(-1).payload.requestId,
        message: "翻译失败",
      });
    }
    assert.equal(f.node("error").hidden, false);
    if (recovery === "retry") {
      f.edit.translate();
      f.emit("translated", {
        requestId: f.posts.at(-1).payload.requestId,
        translation: "已修正",
      });
    } else f.input("translation", "已修正");
    f.flushDraft();
    const writes = f.posts.filter((post) => post.name === "saveSubtitleEdits");
    assert.equal(writes.length, 1, recovery);
    assert.equal(writes[0].payload.texts[0].translation, "已修正");
    assert.equal(f.node("error").hidden, true);
  }
});

test("recovery never autosaves after a media switch, write conflict or undo to baseline", () => {
  for (const stop of ["media", "conflict", "undo"]) {
    const f = fixture();
    f.edit.autoSave(true);
    f.edit.translate();
    f.emit("translationError", { requestId: f.posts.at(-1).payload.requestId });
    f.input("source", "修订");
    if (stop === "media") {
      f.onState("/another.mp4");
      f.onState("/synthetic.mp4");
    } else if (stop === "conflict") {
      f.click("save");
      f.emit("error", { message: "文件已改变", errorCode: "subtitle.editConflict" });
      f.posts.length = 0;
      f.input("source", "继续修订");
      assert.equal(f.node("error").textContent, "文件已改变");
    } else f.edit.undo();
    f.flushDraft();
    assert.equal(f.posts.some((post) => post.name === "saveSubtitleEdits"), false, stop);
  }
});

test("a quick round trip to another video cancels the old autosave", () => {
  const f = fixture();
  f.edit.autoSave(true);
  f.input("source", "修订");
  f.onState("/another.mp4");
  f.onState("/synthetic.mp4");
  f.flushDraft();
  assert.equal(f.posts.some((post) => post.name === "saveSubtitleEdits"), false);
  assert.equal(f.node("save").disabled, false);
});

test("an unchanged translation reply resumes the pending autosave", () => {
  const f = fixture();
  f.edit.autoSave(true);
  f.input("source", "修订");
  f.edit.translate();
  const requestId = f.posts.at(-1).payload.requestId;
  f.flushDraft();
  f.emit("translated", { requestId, translation: f.snapshot.cues[0].translation });
  f.flushDraft();
  assert.equal(f.posts.at(-1).name, "saveSubtitleEdits");
});

test("keeping edits resumes an autosave deferred by the discard dialog", () => {
  const f = fixture();
  f.edit.autoSave(true);
  f.input("source", "修订");
  f.click("close");
  f.flushDraft();
  assert.equal(f.posts.some((post) => post.name === "saveSubtitleEdits"), false);
  f.click("keep");
  f.flushDraft();
  assert.equal(f.posts.at(-1).name, "saveSubtitleEdits");
});

test("drafts survive cue navigation, Escape confirmation and keeping edits", () => {
  const f = fixture();
  f.input("source", "Edited\nEnglish 日本語");
  f.click("next");
  f.input("translation", "第二句修改");
  f.click("previous");
  assert.equal(f.node("source").value, "Edited\nEnglish 日本語");
  f.nodes.get("subtitle-editor").listeners.get("cancel")({
    preventDefault() {},
  });
  assert.equal(f.node("discard-dialog").open, true);
  assert.equal(
    f.posts.filter((post) => post.name !== "seekSubtitleCue").length,
    0,
  );
  f.click("keep");
  f.click("save");
  const saved = f.posts.find((post) => post.name === "saveSubtitleEdits");
  assert.equal(saved.payload.texts[1].translation, "第二句修改");
  assert.equal(saved.payload.texts[0].start, undefined);
});

test("cue navigation animates the cue list while editing fields stay fixed", () => {
  const f = fixture();
  f.click("next");
  f.click("previous");
  assert.equal(f.node("fields").animations.length, 0);
  assert.deepEqual(f.cueList.selections.slice(-2), [
    { index: 1, animate: true },
    { index: 0, animate: true },
  ]);
});

test("cue motion respects the system reduced-motion preference", () => {
  const f = fixture(true);
  f.click("next");
  assert.equal(f.node("fields").animations.length, 0);
});

test("empty text focuses the invalid cue; save errors keep drafts and permit retry", () => {
  const f = fixture();
  f.input("source", " ");
  f.click("next");
  f.click("save");
  assert.equal(
    f.posts.filter((post) => post.name !== "seekSubtitleCue").length,
    0,
  );
  assert.equal(f.document.activeElement, f.node("source"));
  assert.equal(f.cueList.index, 0);
  f.input("source", "Corrected");
  f.click("save");
  f.emit("saving");
  assert.equal(f.node("close").disabled, true);
  assert.equal(f.node("source").disabled, true);
  f.emit("error", { message: "权限不足，请检查字幕目录" });
  assert.equal(f.node("source").value, "Corrected");
  assert.equal(f.node("error").textContent, "权限不足，请检查字幕目录");
  assert.equal(f.node("save").disabled, false);
  f.emit("saved", {
    message: "已保存",
    snapshot: {
      ...f.snapshot,
      cues: f.snapshot.cues.map((cue, index) =>
        index ? cue : { ...cue, source: "Corrected" },
      ),
    },
  });
  assert.equal(f.node("save").disabled, true);
  f.click("close");
  assert.equal(f.posts.at(-1).name, "closeSubtitleEditor");
  assert.equal(f.node("discard-dialog").open, false);
});

test("media changes preserve drafts and block save and seek until returning", () => {
  const f = fixture();
  f.input("translation", "保留草稿");
  f.onState("/another-synthetic.mp4");
  assert.equal(f.node("save").disabled, true);
  assert.equal(f.node("follow").disabled, true);
  assert.equal(f.node("translation").value, "保留草稿");
  f.onState("/synthetic.mp4");
  assert.equal(f.node("save").disabled, false);
  assert.equal(f.node("follow").disabled, false);
  f.cueList.onSeek(0);
  assert.equal(f.posts[0].name, "seekSubtitleCue");
  f.click("close");
  f.click("discard");
  assert.equal(f.posts.at(-1).name, "closeSubtitleEditor");
  f.emit("closed");
  assert.equal(f.nodes.get("subtitle-editor").open, false);
  assert.equal(f.document.activeElement, f.opener);
});

test("closing and reopening the same subtitle restores its unsaved draft and selected cue", () => {
  const f = fixture();
  f.input("translation", "保留的未保存译文");
  f.click("next");
  f.node("fields").scrollTop = 64;
  f.click("close");
  f.emit("closed");
  f.emit("ready", {
    sessionId: "session-2",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  assert.equal(f.cueList.index, 1);
  assert.equal(f.node("count").textContent, "2 / 2");
  f.click("previous");
  assert.equal(f.node("translation").value, "保留的未保存译文");
  assert.equal(f.node("save").disabled, false);
  assert.equal(f.node("fields").scrollTop, 64);
});

test("closing a clean editor restores the last selected cue", () => {
  const f = fixture();
  f.click("next");
  f.click("close");
  f.emit("closed");
  f.emit("ready", {
    sessionId: "session-2",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  assert.equal(f.cueList.index, 1);
});

test("entering the editor moves focus without scrolling during the transition", () => {
  const f = fixture();
  f.emit("closed");
  f.emit("ready", {
    sessionId: "session-2",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  assert.equal(f.node("close").focusOptions?.preventScroll, true);
});

test("editor keeps its controls visible and disabled while cue content loads", () => {
  const f = fixture();
  f.emit("closed");
  f.emit("loading", {
    sessionId: "session-2",
    path: f.snapshot.path,
    message: "正在读取字幕",
  });
  assert.equal(f.node("fields").hidden, false);
  assert.equal(f.node("fields").dataset.loading, "true");
  assert.equal(f.node("save-area").hidden, false);
  assert.equal(f.node("source").value, "");
  assert.equal(f.node("translation").value, "");
  for (const name of [
    "source",
    "translation",
    "follow",
    "previous",
    "next",
    "save",
    "save-next",
  ])
    assert.equal(f.node(name).disabled, true, name);

  f.emit("ready", {
    sessionId: "session-2",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  assert.equal(f.node("fields").hidden, false);
  assert.equal(f.node("fields").dataset.loading, "false");
  assert.equal(f.node("save-area").hidden, false);
  assert.equal(f.node("source").value, "Self-authored one");
  assert.equal(f.node("source").disabled, false);
  assert.equal(f.node("next").disabled, false);
});

test("undoing back to the saved baseline clears an autosaved draft", () => {
  const f = fixture();
  f.input("source", "临时修改");
  f.flushDraft();
  f.emit("draftSaved", {
    draft: {
      revision: f.snapshot.revision,
      cues: f.snapshot.cues.map((cue, index) =>
        index ? cue : { ...cue, source: "临时修改" },
      ),
      index: 0,
      scrollTop: 0,
    },
  });
  f.edit.undo();
  assert.equal(f.node("save").disabled, true);
  assert.equal(
    f.posts.filter((post) => post.name === "persistSubtitleDraft").at(-1)
      ?.payload.discard,
    true,
  );
});

test("undoing to baseline clears a draft whose acknowledgement is pending", () => {
  const f = fixture();
  f.input("source", "Pending draft");
  f.flushDraft();
  f.edit.undo();
  f.click("close");
  assert.equal(
    f.posts.filter((post) => post.name === "persistSubtitleDraft").at(-1)
      ?.payload.discard,
    true,
  );
});

test("discarding edits clears the cached draft before reopening", () => {
  const f = fixture();
  f.input("translation", "不应恢复");
  f.click("close");
  f.click("discard");
  f.emit("closed");
  f.emit("ready", {
    sessionId: "session-2",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  assert.equal(f.node("translation").value, f.snapshot.cues[0].translation);
  assert.equal(f.node("save").disabled, true);
});

test("cached editor drafts do not cross subtitle revisions", () => {
  const f = fixture();
  f.input("translation", "旧版本草稿");
  f.click("close");
  f.emit("closed");
  const nextRevision = { ...f.snapshot, revision: "b".repeat(64) };
  f.emit("ready", {
    sessionId: "session-2",
    path: f.snapshot.path,
    snapshot: nextRevision,
  });
  assert.equal(f.node("translation").value, nextRevision.cues[0].translation);
  assert.equal(f.node("save").disabled, true);
});

test("saving consumes an old revision cache and reopening uses the saved revision", () => {
  const f = fixture();
  f.input("translation", "旧版本草稿");
  f.click("close");
  f.emit("closed");
  f.emit("ready", {
    sessionId: "session-2",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  f.click("save");
  const savedSnapshot = {
    ...f.snapshot,
    revision: "c".repeat(64),
    cues: f.snapshot.cues.map((cue, index) =>
      index ? cue : { ...cue, translation: "已保存译文" },
    ),
  };
  f.emit("saved", { snapshot: savedSnapshot });
  f.click("close");
  f.emit("closed");
  f.emit("ready", {
    sessionId: "session-3",
    path: f.snapshot.path,
    snapshot: savedSnapshot,
  });
  assert.equal(f.node("translation").value, "已保存译文");
  assert.equal(f.node("save").disabled, true);
  f.click("close");
  f.emit("closed");
  f.emit("ready", {
    sessionId: "session-4",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  assert.equal(f.node("translation").value, f.snapshot.cues[0].translation);
  assert.equal(f.node("save").disabled, true);
});

test("save and next advances only after successful persistence and marks modified cues", () => {
  const f = fixture();
  assert.equal(f.node("count").textContent, "1 / 2");
  f.input("source", "Corrected");
  assert.equal(f.cueList.updates.at(-1).modified, true);
  f.node("save-next").focus();
  f.click("save-next");
  assert.equal(f.posts.at(-1).name, "saveSubtitleEdits");
  assert.equal(f.cueList.index, 0);
  f.emit("error", { message: "保存失败" });
  assert.equal(f.cueList.index, 0);
  f.click("save-next");
  f.emit("saved", {
    snapshot: {
      ...f.snapshot,
      cues: f.snapshot.cues.map((cue, index) =>
        index ? cue : { ...cue, source: "Corrected" },
      ),
    },
  });
  assert.equal(f.cueList.index, 1);
  assert.equal(f.node("count").textContent, "2 / 2");
  assert.equal(f.document.activeElement, f.node("source"));
  assert.equal(f.cueList.updates.at(-1).modified, false);
});

test("save and next moves the playback loop to the new cue after persistence", () => {
  const f = fixture();
  f.edit.loop(true);
  f.input("source", "修订");
  f.click("save-next");
  f.emit("saved", { snapshot: { ...f.snapshot, cues: f.edit.getCues() } });
  const loop = f.posts.filter((post) => post.name === "loopSubtitleCue").at(-1);
  assert.equal(f.edit.getIndex(), 1);
  assert.equal(loop.payload.cue.start, f.snapshot.cues[1].start);
});

test("video follows selection by default; disabling follow requires double-click seeking", () => {
  const f = fixture();
  f.posts.length = 0;
  f.click("next");
  assert.equal(f.posts.at(-1).name, "seekSubtitleCue");
  assert.equal(f.posts.at(-1).payload.index, 1);
  f.node("follow").checked = false;
  f.node("follow").listeners.get("change")();
  f.posts.length = 0;
  f.cueList.onSelect(0);
  assert.equal(f.posts.length, 0);
  f.cueList.onSeek(0);
  assert.equal(f.posts.at(-1).payload.index, 0);
  f.node("follow").checked = true;
  f.node("follow").listeners.get("change")();
  assert.equal(f.posts.at(-1).payload.index, 0);
});

test("the initial subtitle follows video even when loading arrives before ready", () => {
  const f = fixture();
  f.emit("closed");
  f.posts.length = 0;
  f.emit("loading", { sessionId: "new-session", path: f.snapshot.path });
  f.emit("ready", {
    sessionId: "new-session",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  assert.equal(
    f.posts.filter((post) => post.name === "seekSubtitleCue").length,
    1,
  );
});

test("splitting a cue leaves unrelated review marks attached to their cues and undo restores progress", () => {
  const f = fixture();
  const first = { ...f.snapshot.cues[0], id: "one", origins: ["one"] };
  const second = { ...f.snapshot.cues[1], id: "two", origins: ["two"] };
  f.edit.change([first, second]);
  f.edit.review(true);
  f.edit.change([
    { ...first, id: "left" },
    { ...first, id: "right" },
    { ...second },
  ]);
  f.edit.filter("unreviewed");
  assert.equal(f.cueList.total, 1);
  assert.equal(f.edit.getIndex(), 2);
  f.edit.undo();
  f.edit.review(false);
  f.edit.filter("unreviewed");
  assert.equal(f.cueList.total, 1);
  assert.equal(f.edit.getIndex(), 1);
});

test("review-only progress persists across an editor process restart", () => {
  const original = fixture();
  const cues = original.snapshot.cues.map((cue, index) => ({
    ...cue,
    id: `origin-${index}`,
    origins: [`origin-${index}`],
  }));
  original.emit("ready", {
    snapshot: { ...original.snapshot, cues },
    path: original.snapshot.path,
  });
  original.edit.review(true);
  original.flushDraft();
  const persisted = original.posts.find(
    (post) => post.name === "persistSubtitleDraft" && post.payload.draft,
  );
  assert.deepEqual(Array.from(persisted.payload.draft.reviewedOrigins), ["origin-0"]);

  const reopened = fixture();
  reopened.emit("ready", {
    snapshot: {
      ...reopened.snapshot,
      cues,
      draft: persisted.payload.draft,
    },
    path: reopened.snapshot.path,
  });
  assert.equal(reopened.node("source").disabled, false);
  assert.equal(reopened.node("save").disabled, true);
  reopened.edit.filter("unreviewed");
  assert.equal(reopened.cueList.total, 1);
  assert.equal(reopened.edit.getIndex(), 1);
});

test("closing warns only while review progress is waiting to persist", () => {
  const f = fixture();
  assert.equal(f.beforeUnload(), false);
  f.edit.review(true);
  assert.equal(f.beforeUnload(), true);

  f.flushDraft();
  const saved = f.posts.findLast((post) => post.name === "persistSubtitleDraft");
  f.emit("draftSaved", { draft: saved.payload.draft });

  assert.equal(f.beforeUnload(), false);
});

test("merging reviewed and unreviewed cues stays unreviewed until the merged cue is reviewed", () => {
  const f = fixture();
  const first = { ...f.snapshot.cues[0], id: "one", origins: ["one"] };
  const second = { ...f.snapshot.cues[1], id: "two", origins: ["two"] };
  f.edit.change([first, second]);
  f.edit.review(true);
  f.edit.change([{ ...first, id: "merged", origins: ["one", "two"] }]);
  f.edit.filter("unreviewed");
  assert.equal(f.cueList.total, 1);
  f.edit.review(true);
  f.flushDraft();
  const persisted = f.posts.filter(
    (post) => post.name === "persistSubtitleDraft" && post.payload.draft,
  ).at(-1);
  assert.deepEqual(Array.from(persisted.payload.draft.reviewedOrigins), ["one", "two"]);
});

test("editing a reviewed cue clears its mark and undo restores the mark", () => {
  const f = fixture();
  f.edit.review(true);
  f.input("source", "Edited after review");
  f.edit.filter("unreviewed");
  assert.equal(f.cueList.total, 2);

  f.edit.undo();
  f.edit.filter("unreviewed");
  assert.equal(f.cueList.total, 1);
  assert.equal(f.edit.getIndex(), 1);
});

test("undoing an unreviewed edit keeps review marks on other cues", () => {
  const f = fixture();
  f.edit.select(1);
  f.edit.review(true);
  f.edit.select(0);
  f.input("source", "Edit an unreviewed cue");
  f.edit.undo();
  f.edit.filter("unreviewed");
  assert.equal(f.cueList.total, 1);
  assert.equal(f.edit.getIndex(), 0);
});

test("closing preserves structural drafts and undo restores the previous structure", () => {
  const f = fixture();
  const joined = [{ ...f.snapshot.cues[0], source: "Joined", end: 4 }];
  f.edit.change(joined);
  assert.equal(f.cueList.total, 1);
  f.edit.undo();
  assert.equal(f.cueList.total, 2);
  f.edit.change(joined);
  f.click("close");
  f.emit("closed");
  f.emit("ready", {
    sessionId: "reopened",
    path: f.snapshot.path,
    snapshot: f.snapshot,
  });
  assert.equal(f.cueList.total, 1);
  assert.equal(f.node("source").value, "Joined");
});

test("draft discard acknowledgements clear the persisted draft controls", () => {
  const f = fixture();
  f.emit("ready", {
    snapshot: {
      ...f.snapshot,
      draft: {
        revision: f.snapshot.revision,
        cues: f.snapshot.cues,
        index: 0,
        scrollTop: 0,
      },
    },
  });
  assert.ok(f.edit.getSnapshot().draft);
  f.emit("draftSaved", { draft: null });
  assert.equal(f.edit.getSnapshot().draft, null);
});

test("successful saving clears undo entries whose origin IDs belong to an older revision", () => {
  const f = fixture();
  const oldCues = f.snapshot.cues.map((cue, index) => ({
    ...cue,
    id: `old:${index}`,
    origins: [`old:${index}`],
  }));
  f.emit("ready", { snapshot: { ...f.snapshot, cues: oldCues } });
  f.edit.change(oldCues.map((cue) => ({ ...cue, source: "Edited" })));
  const newCues = oldCues.map((cue, index) => ({
    ...cue,
    source: "Edited",
    id: `new:${index}`,
    origins: [`new:${index}`],
  }));
  f.emit("saved", {
    snapshot: { ...f.snapshot, revision: "b".repeat(64), cues: newCues },
  });
  f.edit.undo();
  assert.equal(f.edit.getCues()[0].id, "new:0");
  assert.equal(f.node("save").disabled, true);
});

test("undo retains the latest 50 immutable editing states", () => {
  const f = fixture();
  for (let value = 1; value <= 60; value++) f.input("source", `Edit ${value}`);
  for (let step = 0; step < 50; step++) f.edit.undo();
  assert.equal(f.node("source").value, "Edit 10");
  assert.equal(f.node("translation").value, "自编一");
  f.edit.undo();
  assert.equal(f.node("source").value, "Edit 10");
  f.input("source", "New branch");
  f.edit.undo();
  assert.equal(f.node("source").value, "Edit 10");
});

test("a playback refresh updates split defaults without replacing drafts or undo", () => {
  const f = fixture();
  f.input("source", "Local draft");
  f.emit("playback", {
    playback: { position: 1.8, paused: true, duration: 10 },
  });
  assert.equal(f.receivedPlayback.at(-1)?.position, 1.8);
  assert.equal(f.node("source").value, "Local draft");
  f.edit.undo();
  assert.equal(f.node("source").value, f.snapshot.cues[0].source);
});

test("cue navigation sends the follow seek before requesting a current split position", () => {
  const f = fixture(false, { refreshOnCueChange: true });
  f.click("next");
  assert.deepEqual(
    f.posts.map((post) => post.name),
    ["seekSubtitleCue", "refreshSubtitlePlayback"],
  );
});
