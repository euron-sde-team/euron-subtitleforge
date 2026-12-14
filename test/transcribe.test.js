"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { transcribe, findWhisperBin, buildArgs, parseWhisperCppJson, parseWhisperPyJson } = require("../src/transcribe.js");
const { translateCues, offlineTranslate } = require("../src/translate.js");

// ---- transcribe ----

test("findWhisperBin: returns first candidate found", () => {
  const which = (cmd) => (cmd === "whisper-ctranslate2" ? "/usr/local/bin/whisper-ctranslate2" : "");
  const found = findWhisperBin(which);
  assert.strictEqual(found.bin, "/usr/local/bin/whisper-ctranslate2");
  assert.strictEqual(found.flavour, "whisper-ctranslate2");
});

test("findWhisperBin: null when nothing installed", () => {
  const found = findWhisperBin(() => "");
  assert.strictEqual(found, null);
});

test("buildArgs: whisper.cpp uses -m/-f/-ojf", () => {
  const args = buildArgs("whisper-cli", "/tmp/a.mp3", "/tmp/out.json", "small");
  assert.deepStrictEqual(args, ["-m", "models/ggml-small.bin", "-f", "/tmp/a.mp3", "-ojf", "/tmp/out.json", "-nt"]);
});

test("buildArgs: py variants use --model/--output_format json", () => {
  const a = buildArgs("whisper", "/tmp/a.mp3", "/tmp/dir/out.json", "medium");
  assert.deepStrictEqual(a, ["/tmp/a.mp3", "--model", "medium", "--output_format", "json", "--output_dir", "/tmp/dir"]);
  const b = buildArgs("whisper-ctranslate2", "/tmp/a.mp3", "/tmp/dir/out.json", "medium");
  assert.deepStrictEqual(b, a);
});

test("parseWhisperCppJson: word offsets in ms become cue times", () => {
  const raw = JSON.stringify({
    transcription: [
      { text: " Hello  there ", offsets: [{ offset: 1000, text: "Hello" }, { offset: 1500, text: "there" }, { offset: 4000, text: "there" }] },
      { text: "", offsets: [{ offset: 4000, text: "" }] }, // empty skipped
    ],
  });
  const cues = parseWhisperCppJson(raw);
  assert.strictEqual(cues.length, 1);
  assert.strictEqual(cues[0].start, 1);
  assert.strictEqual(cues[0].end, 4);
  assert.strictEqual(cues[0].text, "Hello  there");
});

test("parseWhisperPyJson: segments become cues", () => {
  const raw = JSON.stringify({ segments: [{ start: 0.5, end: 2.5, text: "Hi there" }] });
  const cues = parseWhisperPyJson(raw);
  assert.strictEqual(cues.length, 1);
  assert.strictEqual(cues[0].start, 0.5);
  assert.strictEqual(cues[0].text, "Hi there");
});

test("transcribe: runs whisper-cli and returns cues (fake runner)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sf-test-"));
  const which = (cmd) => (cmd === "whisper-cli" ? "/fake/whisper-cli" : "");
  const run = (bin, argv, cb) => {
    assert.strictEqual(bin, "/fake/whisper-cli");
    // write the JSON the fake whisper would produce
    const outIdx = argv.indexOf("-ojf");
    fs.writeFileSync(argv[outIdx + 1], JSON.stringify({
      transcription: [{ text: "Fake subtitle line", offsets: [{ offset: 0, text: "Fake" }, { offset: 2000, text: "line" }] }],
    }));
    cb(null, "", "");
  };
  const { cues, bin } = await transcribe("/fake/audio.mp3", { which, run });
  assert.strictEqual(bin, "/fake/whisper-cli");
  assert.strictEqual(cues.length, 1);
  assert.strictEqual(cues[0].text, "Fake subtitle line");
  assert.strictEqual(cues[0].end, 2);
});

test("transcribe: rejects when no whisper is installed", async () => {
  await assert.rejects(
    () => transcribe("/fake/audio.mp3", { which: () => "" }),
    /no local Whisper found/
  );
});

test("transcribe: surfaces whisper failure", async () => {
  const which = (cmd) => (cmd === "whisper" ? "/fake/whisper" : "");
  const run = (bin, argv, cb) => cb(new Error("exit 1"), "", "model not found");
  await assert.rejects(
    () => transcribe("/fake/audio.mp3", { which, run }),
    /whisper failed/
  );
});

// ---- translate ----

test("offlineTranslate: translates known words, keeps the rest", () => {
  assert.strictEqual(offlineTranslate("hello world", "es"), "hola mundo");
  assert.strictEqual(offlineTranslate("unknown xyz", "es"), "unknown xyz");
});

test("translateCues: offline mode keeps timings", async () => {
  const cues = [
    { start: 0, end: 2, text: "hello" },
    { start: 2, end: 4, text: "world" },
  ];
  const { cues: out, mode } = await translateCues(cues, { target: "es" });
  assert.strictEqual(mode, "offline");
  assert.strictEqual(out[0].text, "hola");
  assert.strictEqual(out[1].text, "mundo");
  assert.strictEqual(out[0].start, 0);
  assert.strictEqual(out[1].end, 4);
});

test("translateCues: local endpoint mode uses fetchImpl", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ translatedText: "hola" }) };
  };
  const cues = [{ start: 0, end: 2, text: "hello" }];
  const { cues: out, mode } = await translateCues(cues, { target: "es", url: "http://localhost:5000/translate", fetchImpl });
  assert.strictEqual(mode, "local");
  assert.strictEqual(out[0].text, "hola");
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].body.target, "es");
});

test("translateCues: falls back to offline when endpoint fails", async () => {
  const fetchImpl = async () => { throw new Error("connection refused"); };
  const cues = [{ start: 0, end: 2, text: "hello" }];
  const { cues: out, mode } = await translateCues(cues, { target: "es", url: "http://bad/translate", fetchImpl });
  assert.strictEqual(mode, "offline");
  assert.strictEqual(out[0].text, "hola");
});