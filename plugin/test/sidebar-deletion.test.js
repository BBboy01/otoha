const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("deletion dialog announces the target, blocks Escape while deleting, and restores focus", async () => {
  const handlers = new Map();
  const posts = [];
  const listeners = new Map();
  const dialog = {
    open: false,
    addEventListener: (name, fn) => listeners.set(name, fn),
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
  };
  const elements = new Map(
    [
      "#delete-dialog",
      "#delete-button",
      "#more-actions",
      "#delete-cancel",
      "#delete-confirm",
      "#delete-description",
      "#delete-error",
      "#existing-subtitles",
      "#subtitle-choice",
      "#source-language",
    ].map((id) => [
      id,
      {
        id: id.slice(1),
        disabled: false,
        hidden: false,
        value: "/library/episode [en to ja].ass",
        textContent: "",
        listeners: new Map(),
        addEventListener(name, fn) {
          this.listeners.set(name, fn);
        },
        focus() {
          this.focused = true;
        },
      },
    ]),
  );
  elements.set("#delete-dialog", dialog);
  const source = fs.readFileSync(
    path.join(__dirname, "../sidebar-deletion.js"),
    "utf8",
  );
  vm.runInNewContext(source, {
    window: {
      createDialogMotion: (dialog, trigger, dismiss) => {
        dialog.addEventListener("cancel", (event) => {
          event.preventDefault();
          dismiss();
        });
        return {
          open: () => dialog.showModal(),
          close: async () => dialog.close(),
        };
      },
    },
    document: { querySelector: (selector) => elements.get(selector) },
    iina: {
      onMessage: (name, fn) => handlers.set(name, fn),
      postMessage: (name, payload) => posts.push({ name, payload }),
    },
  });
  const button = elements.get("#delete-button");
  button.listeners.get("click")();
  assert.deepEqual(posts.pop(), {
    name: "requestSubtitleDeletion",
    payload: "/library/episode [en to ja].ass",
  });
  handlers.get("deletion")({
    status: "confirm",
    requestId: "delete-1",
    path: "/library/episode [en to ja] (5).ass",
    title: "Episode 3",
    mediaPath: "/video.mkv",
    sourceLanguage: "en",
    targetLanguage: "ja",
  });
  assert.equal(dialog.open, true);
  assert.match(
    elements.get("#delete-description").textContent,
    /Episode 3.*en → ja.*episode \[en to ja\] \(5\)\.ass/,
  );
  assert.doesNotMatch(elements.get("#delete-description").textContent, /\/library\//);
  assert.equal(elements.get("#delete-cancel").focused, true);
  handlers.get("deletion")({
    status: "deleting",
    requestId: "delete-1",
    title: "Episode 3",
    mediaPath: "/video.mkv",
    sourceLanguage: "en",
    targetLanguage: "ja",
  });
  let prevented = false;
  listeners.get("cancel")({
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.equal(posts.length, 0);
  assert.equal(elements.get("#delete-confirm").disabled, true);
  handlers.get("deletion")({ status: "closed" });
  await Promise.resolve();
  assert.equal(dialog.open, false);
  assert.equal(elements.get("#more-actions").focused, true);
});
