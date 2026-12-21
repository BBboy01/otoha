const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeDisplayMode, renderSubtitleMode, SubtitleDisplayError } = require("../subtitle-display.js");

const bilingual = `[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: OtohaSource,Arial,38,&H50FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3.5,1.5,2,48,48,74,1\nStyle: OtohaTranslation,Arial,34,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3.5,1.5,2,48,48,20,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:03.00,OtohaTranslation,,0,0,0,,译文,带逗号\\N第二行\nDialogue: 0,0:00:01.00,0:00:03.00,OtohaSource,,0,0,0,,原文{\\i1}\\N第二行\n`;

test("display mode normalization defaults unknown values to bilingual", () => {
  assert.equal(normalizeDisplayMode("source"), "source");
  assert.equal(normalizeDisplayMode("translation"), "translation");
  assert.equal(normalizeDisplayMode("bilingual"), "bilingual");
  assert.equal(normalizeDisplayMode("SOURCE"), "bilingual");
  assert.equal(normalizeDisplayMode(null), "bilingual");
});

test("bilingual projection returns the original ASS unchanged", () => {
  assert.equal(renderSubtitleMode(bilingual, "bilingual"), bilingual);
});

test("source-only subtitles remain visible even with a remembered translation display mode", () => {
  const single = bilingual.replace("[Script Info]", "[Script Info]\n; OtohaMode: source")
    .split("\n").filter(line => !line.startsWith("Dialogue:") || line.includes(",OtohaSource,")).join("\n");
  assert.equal(renderSubtitleMode(single, "translation"), renderSubtitleMode(single, "source"));
});

test("source-only detection follows actual events without a comment or unused translation style", () => {
  const single = bilingual.split("\n").filter(line => !line.includes("OtohaTranslation")).join("\n");
  assert.match(renderSubtitleMode(single, "translation"), /OtohaSingle,,0,0,0,,原文/);
  assert.match(renderSubtitleMode(single, "bilingual"), /OtohaSingle,,0,0,0,,原文/);
});

test("source projection keeps source events and uses the normal single-line style", () => {
  const output = renderSubtitleMode(bilingual, "source");
  assert.match(output, /Style: OtohaSingle,Arial,34,&H00FFFFFF/);
  assert.match(output, /Dialogue: 0,0:00:01\.00,0:00:03\.00,OtohaSingle,,0,0,0,,原文\{\\i1\}\\N第二行/);
  assert.doesNotMatch(output, /Dialogue: 0,0:00:01\.00,0:00:03\.00,OtohaSource/);
  assert.doesNotMatch(output, /OtohaTranslation,,0,0,0,,译文/);
});

test("top-aligned single captions keep the outer margin in either language", () => {
  const top = bilingual.replace(",2,48,48,74,1", ",8,48,48,20,1")
    .replace(",2,48,48,20,1", ",8,48,48,74,1");
  for (const mode of ["source", "translation"]) {
    assert.match(renderSubtitleMode(top, mode), /Style: OtohaSingle,Arial,34,&H00FFFFFF,.*,8,48,48,20,1/);
    assert.match(renderSubtitleMode(bilingual, mode), /Style: OtohaSingle,Arial,34,&H00FFFFFF,.*,2,48,48,20,1/);
  }
});

test("translation projection keeps translation events and retains commas and line breaks", () => {
  const output = renderSubtitleMode(bilingual, "translation");
  assert.match(output, /Style: OtohaSingle,Arial,34,&H00FFFFFF/);
  assert.match(output, /Dialogue: 0,0:00:01\.00,0:00:03\.00,OtohaSingle,,0,0,0,,译文,带逗号\\N第二行/);
  assert.doesNotMatch(output, /OtohaSource,,0,0,0,,原文/);
});

test("projection rejects an ASS file without the Otoha styles or selected events", () => {
  assert.throws(() => renderSubtitleMode("[Events]\nFormat: Layer, Start, End, Style, Name, Text\n", "source"), SubtitleDisplayError);
  assert.throws(() => renderSubtitleMode(bilingual.replace(/OtohaSource/g, "Other"), "source"), SubtitleDisplayError);
  assert.throws(() => renderSubtitleMode(bilingual.replace(/OtohaSource|OtohaTranslation/g, "Other"), "translation"), SubtitleDisplayError);
});
