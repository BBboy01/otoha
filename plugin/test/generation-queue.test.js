const test = require("node:test");
const assert = require("node:assert/strict");
const { createGenerationQueue } = require("../generation-queue.js");

function fixture({ onGenerate, onProbe } = {}) {
  const playlist = ["/a.mp4", "file:///b%20c.mp4", "/a.mp4", "https://host/d.mp4"];
  const requests = [];
  const files = [];
  const handlers = new Map();
  const state = {};
  const queue = createGenerationQueue({
    mpv: { getNative: key => key === "playlist" ? playlist.map(filename => ({ filename })) :
      [{ id: 1, type: "audio", lang: "eng", "ff-index": 5 }] },
    preferences: { get: () => "/bin/ffmpeg" },
    utils: {
      resolvePath: path => path,
      async exec(executable, args, _, stdout) {
        if (executable === "/bin/ffprobe") {
          if (onProbe) return onProbe(args.at(-1));
          const index = args.at(-1) === "/a.mp4" ? 5 : 2;
          return { status: 0, stdout: JSON.stringify({ streams: [{ index, codec_type: "audio", tags: { language: "eng" } }] }) };
        }
        if (executable === "/helper") {
          const request = JSON.parse(args[1]);
          requests.push(request);
          if (onGenerate) await onGenerate(request);
          stdout(JSON.stringify({ protocolVersion: 1, jobId: request.jobId, type: "completed", path: request.mediaPath + ".ass" }));
        }
        return { status: 0 };
      },
    },
    getContext: () => ({ helperPath: "/helper", mediaPath: "/a.mp4", allowed: true }),
    getSettings: () => ({ outputDirectoryPath: "/subs" }),
    send: payload => Object.assign(state, payload),
    onChanged() {},
    onCompleted: mediaPath => files.push(mediaPath),
  });
  queue.register({ onMessage: (name, callback) => handlers.set(name, callback) });
  const start = (paths = ["/a.mp4", "/b c.mp4"]) => handlers.get("startQueue")({
    mediaPath: "/a.mp4", paths, sourceLanguage: "en", targetLanguage: "ja", generationMode: "bilingual", trackId: 1,
  });
  return { requests, files, handlers, start, state, queue };
}

test("batch runs local playlist items serially with each episode's actual stream index", async () => {
  let release;
  const fixtureState = fixture({ onGenerate: () => new Promise(resolve => { release = resolve; }) });
  const { start, requests, files, handlers, state, queue } = fixtureState;
  handlers.get("listQueue")();
  assert.deepEqual(state.items.map(item => item.path), ["/a.mp4", "/b c.mp4"]);
  const running = start();
  await new Promise(setImmediate);
  assert.equal(queue.active(), true);
  await start();
  assert.equal(requests.length, 1);
  release();
  await new Promise(setImmediate);
  assert.equal(requests.length, 2);
  release();
  await running;
  assert.deepEqual(requests.map(request => request.audioStreamIndex), [5, 2]);
  assert.deepEqual(files, ["/a.mp4", "/b c.mp4"]);
  assert.equal(queue.active(), false);
});

test("rejects paths outside the current playlist", async () => {
  const { start, requests } = fixture();
  await start(["/other.mp4"]);
  assert.equal(requests.length, 0);
});

test("matches the selected audio language after a stream reorder and uses the episode's dimensions", async () => {
  const { start, requests } = fixture({
    onProbe: () => ({ status: 0, stdout: JSON.stringify({ streams: [
      { index: 0, codec_type: "video", width: 1280, height: 720 },
      { index: 1, codec_type: "audio", tags: { language: "jpn" } },
      { index: 4, codec_type: "audio", tags: { language: "eng" } },
    ] }) }),
  });
  await start(["/b c.mp4"]);
  assert.equal(requests[0].audioStreamIndex, 4);
  assert.equal(requests[0].videoHeight, 720);
});

test("prefers an exact language match over an untagged track and falls back to ordinal without tags", async () => {
  const { start, requests } = fixture({
    onProbe: path => ({ status: 0, stdout: JSON.stringify({ streams: [
      { index: 1, codec_type: "audio" },
      { index: 4, codec_type: "audio", tags: { language: path === "/a.mp4" ? "eng" : "und" } },
    ] }) }),
  });
  await start();
  assert.deepEqual(requests.map(request => request.audioStreamIndex), [4, 1]);
});

test("a missing track does not block the next episode", async () => {
  const { start, files, state } = fixture({
    onProbe: path => ({ status: 0, stdout: JSON.stringify({ streams: path === "/a.mp4" ? [] :
      [{ index: 6, codec_type: "audio", tags: { language: "eng" } }] }) }),
  });
  await start();
  assert.deepEqual(files, ["/b c.mp4"]);
  assert.equal(state.items[0].status, "error");
});

test("cancelling during stream lookup stops all remaining episodes", async () => {
  const { start, requests, handlers, state } = fixture({
    onProbe: () => {
      handlers.get("cancelQueue")();
      return { status: 0, stdout: JSON.stringify({ streams: [] }) };
    },
  });
  await start();
  assert.equal(requests.length, 0);
  assert.deepEqual(state.items.map(item => item.status), ["cancelled", "cancelled"]);
});
