const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");

test("glossary preferences keep the last valid value on malformed edits", () => {
  const handlers = {};
  const field = {
    addEventListener(name, handler) { handlers[name] = handler; },
    setAttribute(name, value) { this[name] = value; },
  };
  let saved = "a=b";
  const preferences = {
    get(key, callback) { callback(saved); },
    set(key, value) {
      assert.equal(key, "translation_glossary");
      saved = value;
    },
  };
  runInNewContext(readFileSync(require.resolve("../preferences-glossary"), "utf8"), {
    document: { getElementById: id => id === "translation-glossary" ? field : {} },
    window: { iina: { preferences } },
  });
  assert.equal(field.value, saved);
  for (const text of ["missing", "=a", "a= ", "a=b\na=c", "a=" + "b".repeat(129)]) {
    field.value = text;
    handlers.change();
    assert.equal(field["aria-invalid"], "true");
    assert.equal(saved, "a=b");
  }
  field.value = "こんにちは = Otoha";
  handlers.change();
  assert.equal(field["aria-invalid"], "false");
  assert.equal(saved, field.value);
  field.value = "";
  handlers.change();
  assert.equal(saved, "");
});
