const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ERROR_CODES,
  EVENT_TYPES,
  JOB_PHASES,
  PROTOCOL_VERSION,
  parseHelperEvent,
} = require("../protocol");

test("phase events without measured progress remain indeterminate across JSONL", () => {
  const { createJsonLineParser } = require("../controller");
  const events = [];
  const parser = createJsonLineParser((event) => events.push(event));
  for (const phase of JOB_PHASES) {
    parser.push(JSON.stringify({ protocolVersion: 1, type: "phase", jobId: "long-job", phase }) + "\n");
  }
  assert.equal(events.length, JOB_PHASES.length);
  assert.ok(events.every((event) => event.progress === undefined));
});

test("helper protocol v1 accepts a phase event with a stable job identity", () => {
  const event = parseHelperEvent({
    protocolVersion: PROTOCOL_VERSION,
    type: "phase",
    jobId: "job-123",
    phase: "transcribing",
    progress: 0.4,
    message: "正在转录",
  });

  assert.deepEqual(event, {
    protocolVersion: 1,
    type: "phase",
    jobId: "job-123",
    phase: "transcribing",
    progress: 0.4,
    message: "正在转录",
  });
});

test("helper protocol v1 rejects unsupported versions and unstable errors", () => {
  assert.throws(
    () => parseHelperEvent({ protocolVersion: 2, type: "cancelled", jobId: "job-123" }),
    /protocolVersion/
  );
  assert.throws(
    () => parseHelperEvent({ protocolVersion: 1, type: "error", jobId: "job-123", message: "失败" }),
    /error code/
  );
});

test("helper protocol v1 rejects malformed event payloads", () => {
  for (const value of [null, [], "event", 42]) {
    assert.throws(() => parseHelperEvent(value), /event must be an object/);
  }
  assert.throws(
    () => parseHelperEvent({ protocolVersion: 1, type: "unknown", jobId: "job-123" }),
    /event type/
  );
  assert.throws(
    () => parseHelperEvent({ protocolVersion: 1, type: "phase", jobId: "job-123", phase: "finished" }),
    /phase/
  );
  assert.throws(
    () => parseHelperEvent({ protocolVersion: 1, type: "phase", jobId: "job-123", phase: "transcribing", progress: 2 }),
    /progress/
  );
  assert.throws(
    () => parseHelperEvent({ protocolVersion: 1, type: "completed", jobId: "job-123", path: "relative.ass" }),
    /absolute path/
  );
  assert.throws(
    () => parseHelperEvent({ protocolVersion: 1, type: "error", jobId: "job-123", code: "helper.unknown", message: " " }),
    /message/
  );
});

test("helper protocol exports the state machine vocabulary", () => {
  assert.deepEqual(EVENT_TYPES, ["phase", "completed", "cancelled", "error"]);
  assert.ok(JOB_PHASES.includes("checkingTranscriptionCache"));
  assert.ok(JOB_PHASES.includes("saving"));
  assert.ok(ERROR_CODES.includes("speech.noSpeech"));
  assert.ok(ERROR_CODES.includes("ffmpeg.notFound"));
  assert.ok(ERROR_CODES.includes("subtitle.loadFailed"));
});
