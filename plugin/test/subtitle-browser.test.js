const test = require("node:test");
const assert = require("node:assert/strict");
const { entries, activeIndex } = require("../subtitle-browser.js");
const { createBrowserController } = require("../browser-controller.js");

const cues = [
  { start: 1, end: 2, source: "Hello", translation: "你好" },
  { start: 3, end: 4, source: "Bye", translation: "再见" },
];

test("search both languages, saved ranges and aligned version changes", () => {
  const saved = new Set(["1/2"]);
  assert.equal(entries(cues, null, saved, " HELLO ", true).length, 1);
  assert.equal(entries(cues, null, saved, "再见", false)[0].index, 1);
  assert.equal(entries(cues, null, saved, "再见", true).length, 0);
  const old = [
    { start: 0, end: 1, source: "Old" },
    { ...cues[0], translation: "您好" },
    cues[1],
  ];
  const rows = entries(cues, old, saved, "", false);
  assert.deepEqual(rows.map((row) => row.index), [-1, 0]);
  assert.equal(rows[1].old.translation, "您好");
  assert.equal(entries(cues, old.slice(1, 2), saved, "Bye", false)[0].index, 1);
  assert.equal(entries(cues, old, saved, "您好", false)[0].index, 0);
});

test("follow skips silence and handles 5000 cues", () => {
  const many = Array.from({length: 5000}, (_, index) => ({start: index, end: index + 0.9}));
  assert.equal(activeIndex(many, 4999), 4999);
  assert.equal(activeIndex(many, 4999.95), -1);
  assert.equal(activeIndex(cues, 2), -1);
  assert.equal(activeIndex(cues, 0), -1);
});

test("follow preserves document indices and resumes long overlapping cues", () => {
  const overlapping = [
    { start: 3, end: 4 },
    { start: 1, end: 7 },
    { start: 2, end: 3 },
  ];
  assert.equal(activeIndex(overlapping, 3.5), 0);
  assert.equal(activeIndex(overlapping, 4), 1);
  assert.equal(activeIndex(overlapping, 2.5), 2);
  assert.equal(activeIndex(overlapping, 7), -1);
  assert.equal(overlapping[0].start, 3);
});

test("comparison matches unchanged simultaneous cues before additions or deletions", () => {
  const first = cues[0];
  const second = { ...first, source: "Another" };
  const changed = { ...first, translation: "Hi" };
  const diff = (a, b) => entries(a, b, new Set(), "", false);
  assert.deepEqual(diff([second], [first, second]).map(row => row.old), [first]);
  assert.deepEqual(diff([first, second], [second]).map(row => row.cue), [first]);
  assert.deepEqual(diff([first, second], [first, second]), []);
  const rows = diff([changed, second], [first, second]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].old, first);
  assert.equal(rows[0].cue, changed);
});

function fixture(items = cues) {
  const timers = new Set();
  const context = { mediaPath: "/video", files: [{path: "/a"}, {path: "/b"}] };
  const events = [];
  const storage = new Map();
  const { handle } = createBrowserController({
    scheduleLoop: (fn) => { timers.add(fn); return fn; },
    unscheduleLoop: (fn) => timers.delete(fn),
    getContext: () => context,
    play: () => events.push("play"),
    seek: (time) => events.push(time),
    getPlayback: () => ({position: 3, duration: 10, paused: false}),
    preferences: { get: (k) => storage.get(k), set: (k, v) => storage.set(k, v), sync() {} },
    readSnapshot: async (path) => {
      events.push(path);
      return { cues: items };
    },
    send: (message) => events.push(message),
  });
  const tick = () => {
    for (const fn of [...timers]) {
      timers.delete(fn);
      fn();
    }
  };
  return { context, events, tick, timers, run: (action, args) => handle({
    action, id: 1, path: "/a", mediaPath: "/video", index: 0, ...args,
  }) };
}

test("simultaneous cues can be favorited individually across browser sessions", async () => {
  const items = [cues[0], { ...cues[0], source: "Another" }];
  const { events, run } = fixture(items);
  const starred = () => entries(items, null, new Set(events.at(-1).favorites), "", true)
    .map(row => row.index);
  await run("open");
  await run("favorite", { index: 1 });
  assert.deepEqual(starred(), [1]);
  await run("open");
  assert.deepEqual(starred(), [1]);
  await run("favorite", { index: 0 });
  assert.deepEqual(starred(), [0, 1]);
  await run("favorite", { index: 1 });
  assert.deepEqual(starred(), [0]);
});

test("a loop continues without WebKit polling and stops when the player changes media", async () => {
  const { context, events, run, tick, timers } = fixture();
  await run("open");
  events.length = 0;
  await run("loop");
  tick();
  tick();
  assert.deepEqual(events, [1, "play", 0.7, 0.7]);
  context.mediaPath = "/next";
  tick();
  assert.equal(timers.size, 0);
  assert.equal(events.length, 4);
});

test("ignore non-library paths, stale reads and wrong media", async () => {
  const { context, events, run } = fixture();
  await run("open", { path: "/other" });
  assert.deepEqual(events, []);
  const read = run("open");
  context.mediaPath = "/changed";
  await read;
  await run("seek");
  assert.deepEqual(events, ["/a"]);
});

test("persist favorites per version, restrict comparison, stop looping on seek", async () => {
  const { events, run, tick, timers } = fixture();
  await run("open");
  await run("favorite");
  await run("open", { path: "/b" });
  assert.deepEqual(events.at(-1).favorites, []);
  await run("open");
  assert.deepEqual(events.at(-1).favorites, ["1/2"]);
  await run("compare", { path: "/b" });
  assert.equal(events.at(-1).path, "/b");
  events.length = 0;
  await run("compare", { path: "/other" });
  await run("seek", { index: -1 });
  await run("loop");
  tick();
  await run("playback");
  await run("seek", {index: 1});
  assert.equal(timers.size, 0);
  await run("playback");
  assert.deepEqual(events, [1, "play", 0.7, { id: 1, position: 3 }, 3, { id: 1, position: 3 }]);
});
