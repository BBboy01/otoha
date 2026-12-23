const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createSubtitleEditorController,
} = require("../subtitle-editor-controller");

function fixture() {
  const messages = [],
    calls = [],
    writes = [],
    deleted = [],
    reloads = [];
  const context = {
    mediaPath: "/synthetic.mp4",
    outputDirectoryPath: "/library",
    helperPath: "/helper",
    files: [{ path: "/library/video.ass" }],
    busy: false,
  };
  let failSave = false;
  let release;
  let delayed = false;
  let brokenStdout = false;
  const temporaryFiles = new Map();
  const controller = createSubtitleEditorController({
    getContext: () => context,
    onChanged() {},
    file: {
      write(path, content) {
        writes.push({ path, content });
        temporaryFiles.set(path.replace("@tmp", "/tmp"), content);
      },
      read: (path) => temporaryFiles.get(path.replace("@tmp", "/tmp")),
      delete(path) {
        deleted.push(path);
      },
    },
    utils: {
      resolvePath: (path) => path.replace("@tmp", "/tmp"),
      async exec(file, args) {
        calls.push({ file, args });
        const request = JSON.parse(
          args[0] === "--read-subtitle-json"
            ? args[1]
            : temporaryFiles.get(args[1]),
        );
        if (delayed)
          await new Promise((resolve) => {
            release = resolve;
          });
        const response = JSON.stringify({
          protocolVersion: 1,
          requestId: request.requestId,
          ...(args[0] === "--translate-cue-file"
            ? { translation: "重译" }
            : failSave && args[0] === "--save-subtitle-file"
            ? { code: "subtitle.editConflict", message: "changed externally" }
            : {
                snapshot: {
                  path: request.subtitlePath,
                  revision: "a".repeat(64),
                  cues: [
                    {
                      start: 1,
                      end: 2,
                      source: request.texts?.[0].source || "Source",
                      translation: "译文",
                    },
                  ],
                  ...(request.action === "draft" ? { draft: request.draft } : {}),
                },
              }),
        });
        const destination = args.indexOf("--subtitle-response-file");
        if (destination >= 0)
          temporaryFiles.set(args[destination + 1], response);
        return {
          status: 0,
          stdout: brokenStdout ? response.slice(0, 20) : response,
        };
      },
    },
    send: (value) => messages.push(value),
    onSaved: async (...args) => reloads.push(args),
    seek() {},
  });
  return {
    controller,
    context,
    messages,
    calls,
    writes,
    deleted,
    reloads,
    truncateStdout() {
      brokenStdout = true;
    },
    failSave() {
      failSave = true;
    },
    allowSave() {
      failSave = false;
    },
    delay() {
      delayed = true;
    },
    release() {
      release();
    },
  };
}

test("retranslation uses the current subtitle languages and only returns a draft", async () => {
  const f = fixture();
  Object.assign(f.context.files[0], { sourceLanguage: "en", targetLanguage: "zh" });
  f.context.translationGlossary = "甲=乙";
  const handlers = {};
  f.controller.register({ onMessage: (key, handler) => { handlers[key] = handler; } });
  await f.controller.open("/library/video.ass");
  const sessionId = f.messages.at(-1).sessionId;
  const payload = { sessionId, requestId: "1", source: "changed" };
  await handlers.translateSubtitleCue(payload);
  assert.deepEqual(f.messages.at(-1), {
    sessionId, requestId: "1", status: "translated", translation: "重译",
  });
  const request = JSON.parse(f.writes.find((entry) => entry.content).content);
  assert.equal(request.translationGlossary, "甲=乙");
  assert.equal(request.source, "changed");
  assert.equal(request.targetLanguage, "zh");
  assert.equal(f.reloads.length, 0);
  f.delay();
  const late = handlers.translateSubtitleCue(payload);
  f.context.mediaPath = "/other.mp4";
  f.release();
  await late;
  assert.equal(f.messages.at(-1).status, "translationError");
});

test("editor saves canonical text through a temporary request file and reloads once", async () => {
  const f = fixture();
  await f.controller.open("/library/video.ass");
  const sessionId = f.messages.at(-1).sessionId;
  await f.controller.save({
    sessionId,
    texts: [{ source: "Edited\nCJK 日本語", translation: "修正" }],
  });
  assert.equal(
    f.writes.filter((item) => !item.path.includes("response")).length,
    1,
  );
  assert.equal(f.calls[1].args[0], "--save-subtitle-file");
  assert.equal(f.calls[1].args.length, 4);
  assert.equal(f.deleted.length, 3);
  assert.equal(f.reloads.length, 1);
  assert.equal(f.messages.at(-1).status, "saved");
});

test("editor reads and saves a complete snapshot even if the host truncates stdout", async () => {
  const f = fixture();
  f.truncateStdout();
  await f.controller.open("/library/video.ass");
  assert.equal(f.messages.at(-1).status, "ready");
  await f.controller.save({
    sessionId: f.messages.at(-1).sessionId,
    texts: [{ source: "日本語", translation: "修正" }],
  });
  assert.equal(f.messages.at(-1).status, "saved");
  assert.equal(f.messages.at(-1).snapshot.cues[0].source, "日本語");
  assert.equal(f.deleted.length, 3);
});

test("closing without saving never writes subtitles and stale read cannot reopen the editor", async () => {
  const f = fixture();
  f.delay();
  const opening = f.controller.open("/library/video.ass");
  f.controller.close();
  f.release();
  await opening;
  assert.equal(f.controller.isOpen(), false);
  assert.equal(f.messages.at(-1).status, "closed");
  assert.equal(
    f.writes.filter((item) => !item.path.includes("response")).length,
    0,
  );
  assert.equal(f.reloads.length, 0);
});

test("editor close waits for draft persistence and remains open when it fails", async () => {
  const f = fixture();
  const handlers = {};
  f.controller.register({ onMessage: (key, handler) => { handlers[key] = handler; } });
  await f.controller.open("/library/video.ass");
  const sessionId = f.messages.at(-1).sessionId;
  const draft = {
    revision: "a".repeat(64),
    cues: [{ id: "cue-1", origins: ["cue-1"], start: 1, end: 2, source: "Source", translation: "译文" }],
    reviewedOrigins: ["cue-1"],
    index: 0,
    scrollTop: 0,
  };
  f.delay();
  const persist = handlers.persistSubtitleDraft({ sessionId, draft });
  const close = handlers.closeSubtitleEditor();
  await Promise.resolve();
  assert.equal(f.controller.isOpen(), true);
  f.release();
  await Promise.all([persist, close]);
  assert.equal(f.controller.isOpen(), false);
  assert.deepEqual(f.messages.slice(-2).map((message) => message.status), ["draftSaved", "closed"]);

  const retry = fixture();
  const retryHandlers = {};
  retry.controller.register({ onMessage: (key, handler) => { retryHandlers[key] = handler; } });
  await retry.controller.open("/library/video.ass");
  const retrySession = retry.messages.at(-1).sessionId;
  retry.failSave();
  await retryHandlers.persistSubtitleDraft({ sessionId: retrySession, draft });
  await retryHandlers.closeSubtitleEditor();
  assert.equal(retry.controller.isOpen(), true);
  assert.equal(retry.messages.at(-1).status, "draftError");
  retry.allowSave();
  await retryHandlers.persistSubtitleDraft({ sessionId: retrySession, draft });
  await retryHandlers.closeSubtitleEditor();
  assert.equal(retry.controller.isOpen(), false);
});

test("conflict preserves the editable snapshot and media switch prevents saving another video's file", async () => {
  const f = fixture();
  await f.controller.open("/library/video.ass");
  const sessionId = f.messages.at(-1).sessionId;
  f.failSave();
  await f.controller.save({
    sessionId,
    texts: [{ source: "Edited", translation: "修正" }],
  });
  assert.equal(f.messages.at(-1).errorCode, "subtitle.editConflict");
  assert.equal(f.messages.at(-1).snapshot.cues[0].source, "Source");
  assert.equal(f.reloads.length, 0);
  f.context.mediaPath = "/next.mp4";
  await f.controller.save({
    sessionId,
    texts: [{ source: "Edited", translation: "修正" }],
  });
  assert.equal(
    f.writes.filter((item) => !item.path.includes("response")).length,
    1,
  );
  assert.equal(f.messages.at(-1).errorCode, "subtitle.editOutsideLibrary");
});

test("a save finishing after a media switch never loads into the new video", async () => {
  const f = fixture();
  await f.controller.open("/library/video.ass");
  const sessionId = f.messages.at(-1).sessionId;
  f.delay();
  const saving = f.controller.save({
    sessionId,
    texts: [{ source: "Edited", translation: "修正" }],
  });
  f.context.mediaPath = "/next.mp4";
  f.release();
  await saving;
  assert.equal(f.reloads.length, 0);
  assert.equal(f.messages.at(-1).status, "saved");
});
