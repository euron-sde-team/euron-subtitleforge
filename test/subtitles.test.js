"use strict";

const test = require("node:test");
const assert = require("node:assert");

const {
  parseSubtitles, toSrt, toVtt, detectFormat,
  shiftCues, uniformCues, splitCue, mergeCues, validateCues,
  formatSrtTime, formatVttTime,
} = require("../src/subtitles.js");

const SRT = `1
00:00:01,000 --> 00:00:04,000
Hello world, this is a test.

2
00:00:05,500 --> 00:00:08,000
Second line here.
`;

const VTT = `WEBVTT

00:00:01.000 --> 00:00:04.000
Hello world

00:00:05.500 --> 00:00:08.000
Second line
`;

test("parseSubtitles: parses SRT cues with times in seconds", () => {
  const cues = parseSubtitles(SRT);
  assert.strictEqual(cues.length, 2);
  assert.strictEqual(cues[0].start, 1);
  assert.strictEqual(cues[0].end, 4);
  assert.strictEqual(cues[0].text, "Hello world, this is a test.");
  assert.strictEqual(cues[1].start, 5.5);
  assert.strictEqual(cues[1].end, 8);
});

test("parseSubtitles: parses WebVTT (skips WEBVTT header)", () => {
  const cues = parseSubtitles(VTT);
  assert.strictEqual(cues.length, 2);
  assert.strictEqual(cues[0].start, 1);
  assert.strictEqual(cues[1].text, "Second line");
});

test("parseSubtitles: empty/garbage input gives no cues", () => {
  assert.deepStrictEqual(parseSubtitles(""), []);
  assert.deepStrictEqual(parseSubtitles("   "), []);
  assert.deepStrictEqual(parseSubtitles("no timestamps at all"), []);
});

test("parseSubtitles: multi-line cue text is joined", () => {
  const raw = "1\n00:00:01,000 --> 00:00:03,000\nLine one\nLine two\n";
  const cues = parseSubtitles(raw);
  assert.strictEqual(cues.length, 1);
  assert.strictEqual(cues[0].text, "Line one\nLine two");
});

test("parseSubtitles: cues are sorted by start time", () => {
  const raw = "1\n00:00:10,000 --> 00:00:12,000\nLater\n\n2\n00:00:01,000 --> 00:00:03,000\nEarlier\n";
  const cues = parseSubtitles(raw);
  assert.strictEqual(cues[0].text, "Earlier");
  assert.strictEqual(cues[1].text, "Later");
});

test("formatSrtTime / formatVttTime: zero-padded formats", () => {
  assert.strictEqual(formatSrtTime(0), "00:00:00,000");
  assert.strictEqual(formatSrtTime(3661.5), "01:01:01,500");
  assert.strictEqual(formatVttTime(3661.5), "01:01:01.500");
});

test("toSrt: round-trips through parseSubtitles", () => {
  const cues = parseSubtitles(SRT);
  const srt = toSrt(cues);
  const again = parseSubtitles(srt);
  assert.deepStrictEqual(again, cues);
  assert.match(srt, /^1\n00:00:01,000 --> 00:00:04,000\n/);
});

test("toVtt: emits WEBVTT header and round-trips", () => {
  const cues = parseSubtitles(VTT);
  const vtt = toVtt(cues);
  assert.match(vtt, /^WEBVTT\n\n/);
  const again = parseSubtitles(vtt);
  assert.strictEqual(again.length, 2);
  assert.strictEqual(again[1].text, "Second line");
});

test("detectFormat: WEBVTT header vs SRT", () => {
  assert.strictEqual(detectFormat(VTT), "vtt");
  assert.strictEqual(detectFormat(SRT), "srt");
  assert.strictEqual(detectFormat(""), "srt");
});

test("shiftCues: shifts every cue by delta", () => {
  const cues = parseSubtitles(SRT);
  const shifted = shiftCues(cues, 2);
  assert.strictEqual(shifted[0].start, 3);
  assert.strictEqual(shifted[0].end, 6);
  assert.strictEqual(shifted[1].start, 7.5);
});

test("shiftCues: negative delta is allowed", () => {
  const cues = [{ start: 5, end: 8, text: "x" }];
  const shifted = shiftCues(cues, -1.5);
  assert.strictEqual(shifted[0].start, 3.5);
  assert.strictEqual(shifted[0].end, 6.5);
});

test("uniformCues: equal durations from zero", () => {
  const cues = [{ text: "a" }, { text: "b" }, { text: "c" }];
  const fixed = uniformCues(cues, 2);
  assert.deepStrictEqual(fixed.map((c) => [c.start, c.end]), [[0, 2], [2, 4], [4, 6]]);
});

test("uniformCues: bad duration falls back to 0.5s", () => {
  const cues = [{ text: "a" }, { text: "b" }];
  const fixed = uniformCues(cues, "not-a-number");
  assert.deepStrictEqual(fixed.map((c) => [c.start, c.end]), [[0, 0.5], [0.5, 1]]);
});

test("splitCue: halves a cue into two equal parts", () => {
  const cue = { start: 0, end: 4, text: "one two three four" };
  const parts = splitCue(cue, 2);
  assert.strictEqual(parts.length, 2);
  assert.strictEqual(parts[0].start, 0);
  assert.strictEqual(parts[1].end, 4);
  assert.strictEqual(parts[0].text + " " + parts[1].text, "one two three four");
});

test("mergeCues: joins cues separated by small gaps", () => {
  const cues = [
    { start: 0, end: 2, text: "Hello" },
    { start: 2.3, end: 4, text: "world" },
    { start: 10, end: 12, text: "far away" },
  ];
  const merged = mergeCues(cues, 0.5);
  assert.strictEqual(merged.length, 2);
  assert.strictEqual(merged[0].text, "Hello world");
  assert.strictEqual(merged[0].end, 4);
});

test("validateCues: detects overlap and bad ordering", () => {
  assert.deepStrictEqual(validateCues([]), ["no cues"]);
  const bad = [
    { start: 0, end: 5, text: "a" },
    { start: 3, end: 6, text: "b" }, // overlaps
    { start: 6, end: 4, text: "c" }, // end before start
  ];
  const problems = validateCues(bad);
  assert.ok(problems.some((p) => /overlaps/.test(p)));
  assert.ok(problems.some((p) => /end must be after start/.test(p)));
});

test("validateCues: clean cues have no problems", () => {
  assert.deepStrictEqual(validateCues(parseSubtitles(SRT)), []);
});