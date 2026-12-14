"use strict";

const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseSubtitles } = require("./subtitles.js");

/**
 * Local Whisper transcription adapter.
 *
 * SubtitleForge never ships its own model: it shells out to a Whisper CLI
 * that the user already has installed. Supported (in order of probe):
 *   1. whisper-cli  (whisper.cpp, MIT)      — `whisper-cli -m model -f in -ojf out`
 *   2. whisper-ctranslate2                  — `whisper-ctranslate2 in --model small --output_format json`
 *   3. whisper      (openai-whisper, MIT)   — `whisper in --model small --output_format json --output_dir dir`
 *
 * The binary can be overridden with the SUBTITLEFORGE_WHISPER_BIN env var.
 * Everything is injectable for tests: pass `run` (a fake execFile) and
 * `which` (a fake command resolver).
 */

const DEFAULT_MODEL = process.env.SUBTITLEFORGE_WHISPER_MODEL || "small";
const CANDIDATES = ["whisper-cli", "whisper-ctranslate2", "whisper"];

/** Parse whisper.cpp `-ojf` JSON output into cues.
 *  Each transcription item has `text` and `offsets`: an array of
 *  {offset: ms, text: word} pairs. Cue times span the word offsets. */
function parseWhisperCppJson(raw) {
  const data = JSON.parse(raw);
  const out = [];
  for (const tr of data.transcription || []) {
    const text = String(tr.text || "").trim();
    if (!text) continue;
    const offs = Array.isArray(tr.offsets) ? tr.offsets : [];
    let from = offs.length ? Number(offs[0].offset ?? 0) : null;
    let to = offs.length ? Number(offs[offs.length - 1].offset ?? 0) : null;
    if (from == null) from = tr.timestamp?.[0] ?? 0;
    if (to == null) to = tr.timestamp?.[1] ?? from;
    out.push({ start: Number(from) / 1000, end: Number(to) / 1000, text });
  }
  return out;
}

/** Parse openai-whisper / ctranslate2 JSON output into cues. */
function parseWhisperPyJson(raw) {
  const data = JSON.parse(raw);
  const segments = Array.isArray(data) ? data : data.segments || [];
  return segments
    .map((s) => ({
      start: Number(s.start ?? 0),
      end: Number(s.end ?? 0),
      text: String(s.text || "").trim(),
    }))
    .filter((c) => c.text);
}

/** Find the first installed candidate binary. */
function findWhisperBin(whichImpl) {
  const envBin = process.env.SUBTITLEFORGE_WHISPER_BIN;
  if (envBin) return { bin: envBin, flavour: "auto" };
  const which = whichImpl || ((cmd) => {
    try { return require("node:child_process").execFileSync("/usr/bin/env", ["which", cmd], { encoding: "utf8" }).trim(); } catch { return ""; }
  });
  for (const cand of CANDIDATES) {
    const p = which(cand);
    if (p) return { bin: p, flavour: cand };
  }
  return null;
}

/** Build the argv for a given flavour. */
function buildArgs(flavour, audioPath, jsonOut, model) {
  switch (flavour) {
    case "whisper-cli":
      // whisper.cpp expects a .bin model; map plain names to the ggml file
      const m = model.endsWith(".bin") ? model : `models/ggml-${model}.bin`;
      return ["-m", m, "-f", audioPath, "-ojf", jsonOut, "-nt"];
    case "whisper-ctranslate2":
      return [audioPath, "--model", model, "--output_format", "json", "--output_dir", path.dirname(jsonOut)];
    case "whisper":
      return [audioPath, "--model", model, "--output_format", "json", "--output_dir", path.dirname(jsonOut)];
    default:
      throw new Error(`unknown whisper flavour: ${flavour}`);
  }
}

/**
 * Transcribe an audio/video file with local Whisper.
 * @param {string} audioPath path to the media file
 * @param {{which?: Function, run?: Function, model?: string, flavour?: string, timeoutMs?: number}} [opts]
 * @returns {Promise<{cues: Array, bin: string}>}
 */
function transcribe(audioPath, opts = {}) {
  const found = findWhisperBin(opts.which);
  if (!found) {
    return Promise.reject(new Error(
      "no local Whisper found. Install one of: whisper.cpp (whisper-cli), whisper-ctranslate2 or openai-whisper, or set SUBTITLEFORGE_WHISPER_BIN."
    ));
  }
  const flavour = opts.flavour || found.flavour;
  const model = opts.model || DEFAULT_MODEL;
  const tmpJson = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sf-whisper-")), "out.json");
  const args = buildArgs(flavour, audioPath, tmpJson, model);
  const run = opts.run || ((bin, argv, cb) => require("node:child_process").execFile(bin, argv, { timeout: opts.timeoutMs || 10 * 60 * 1000 }, cb));

  return new Promise((resolve, reject) => {
    run(found.bin, args, (err, stdout, stderr) => {
      if (err) return reject(new Error(`whisper failed: ${err.message}${stderr ? " — " + String(stderr).slice(0, 300) : ""}`));
      try {
        let cues;
        if (flavour === "whisper-cli") {
          cues = parseWhisperCppJson(fs.readFileSync(tmpJson, "utf8"));
        } else {
          // py variants write <stem>.json next to the output dir
          const dir = path.dirname(tmpJson);
          const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
          if (!files.length) throw new Error("whisper produced no JSON output");
          cues = parseWhisperPyJson(fs.readFileSync(path.join(dir, files[0]), "utf8"));
        }
        resolve({ cues, bin: found.bin });
      } catch (e) {
        reject(new Error(`could not read whisper output: ${e.message}`));
      }
    });
  });
}

module.exports = { transcribe, findWhisperBin, buildArgs, parseWhisperCppJson, parseWhisperPyJson, CANDIDATES, DEFAULT_MODEL };