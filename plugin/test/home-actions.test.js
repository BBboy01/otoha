const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

test("home preserves manual expansion until media or task changes", () => {
  const elements = {};
  const document = {
    getElementById(id) {
      return elements[id] ||= { addEventListener() {}, setAttribute() {} };
    },
    addEventListener() {},
  };
  const window = {};
  vm.runInNewContext(fs.readFileSync(require.resolve("../home-actions.js"), "utf8"), { document, window });
  const view = { tracks: [], capabilities: { configure: true }, subtitle: {} };
  const render = (path, status) => window.homeActions.render({ media: { path }, job: { status } }, view);
  render("a");
  const form = elements["job-form"];
  assert.equal(form.hidden, true);
  elements["toggle-generation"].onclick();
  render("a");
  assert.equal(form.hidden, false);
  render("b");
  assert.equal(form.hidden, true);
  render("b", "failed");
  assert.equal(form.hidden, false);
  view.subtitle = null;
  render("c");
  assert.equal(form.hidden, false);
});
