"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { parseSubtitles, toSrt, toVtt, validateCues } = require("./subtitles.js");
const { transcribe } = require("./transcribe.js");
const { translateCues } = require("./translate.js");
const { createStore } = require("./store.js");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

const LANGS = new Set(["auto", "en", "es", "fr", "de", "hi", "ar", "zh", "ja", "pt", "ru", "it", "ko", "tr", "nl", "pl"]);

/**
 * Create the SubtitleForge HTTP server.
 * @param {{store?: object, publicDir?: string, transcribeImpl?: Function, translateImpl?: Function}} [opts]
 */
function createServer(opts = {}) {
  const store = opts.store || createStore(path.join(__dirname, "..", "data", "projects.json"));
  const publicDir = opts.publicDir || path.join(__dirname, "..", "public");
  const doTranscribe = opts.transcribeImpl || transcribe;
  const doTranslate = opts.translateImpl || translateCues;

  function sendJson(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let raw = "";
      req.on("data", (c) => {
        raw += c;
        if (raw.length > 5_000_000) { reject(new Error("body too large")); req.destroy(); }
      });
      req.on("end", () => {
        if (!raw) return resolve({});
        try { resolve(JSON.parse(raw)); } catch { reject(new Error("invalid JSON")); }
      });
      req.on("error", reject);
    });
  }

  async function handleApi(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean); // ["api", ...]

    // GET /api/languages
    if (req.method === "GET" && url.pathname === "/api/languages") {
      return sendJson(res, 200, { languages: [...LANGS] });
    }

    // POST /api/transcribe  {audioBase64, filename, model?} — local Whisper
    if (req.method === "POST" && url.pathname === "/api/transcribe") {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      if (!body.audioBase64 || typeof body.audioBase64 !== "string") {
        return sendJson(res, 400, { error: "audioBase64 is required" });
      }
      const tmpDir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "sf-upload-"));
      const audioPath = path.join(tmpDir, path.basename(String(body.filename || "audio.mp3")));
      try {
        fs.writeFileSync(audioPath, Buffer.from(body.audioBase64, "base64"));
        const { cues } = await doTranscribe(audioPath, { model: body.model });
        return sendJson(res, 201, { cues });
      } catch (err) {
        return sendJson(res, 422, { error: err.message });
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }

    // POST /api/projects  {title?, cues | srt | vtt, sourceLanguage?, targetLanguage?}
    if (req.method === "POST" && url.pathname === "/api/projects") {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      let cues = [];
      if (Array.isArray(body.cues)) cues = body.cues;
      else if (typeof body.srt === "string") cues = parseSubtitles(body.srt);
      else if (typeof body.vtt === "string") cues = parseSubtitles(body.vtt);
      else return sendJson(res, 400, { error: "cues, srt or vtt is required" });
      if (cues.length === 0) return sendJson(res, 422, { error: "no subtitle cues found in the input" });
      const problems = validateCues(cues);
      const project = store.createProject({
        title: body.title || "Untitled project",
        cues,
        sourceLanguage: body.sourceLanguage,
        targetLanguage: body.targetLanguage,
      });
      return sendJson(res, 201, { project: { ...project, cueCount: cues.length }, warnings: problems });
    }

    // GET /api/projects
    if (req.method === "GET" && url.pathname === "/api/projects") {
      return sendJson(res, 200, { projects: store.listProjects() });
    }

    // GET /api/projects/:id
    if (req.method === "GET" && parts[1] === "projects" && parts[2] && !parts[3]) {
      const project = store.getProject(parts[2]);
      if (!project) return sendJson(res, 404, { error: "project not found" });
      return sendJson(res, 200, project);
    }

    // PUT /api/projects/:id  (editor: fix timings/text/title/status)
    if (req.method === "PUT" && parts[1] === "projects" && parts[2] && !parts[3]) {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      const updated = store.updateProject(parts[2], body);
      if (!updated) return sendJson(res, 404, { error: "project not found" });
      return sendJson(res, 200, updated);
    }

    // DELETE /api/projects/:id
    if (req.method === "DELETE" && parts[1] === "projects" && parts[2] && !parts[3]) {
      const ok = store.deleteProject(parts[2]);
      if (!ok) return sendJson(res, 404, { error: "project not found" });
      return sendJson(res, 200, { deleted: true });
    }

    // POST /api/projects/:id/translate  {target}
    if (req.method === "POST" && parts[1] === "projects" && parts[2] && parts[3] === "translate") {
      let body;
      try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      const project = store.getProject(parts[2]);
      if (!project) return sendJson(res, 404, { error: "project not found" });
      const target = String(body.target || "").slice(0, 16);
      if (!target) return sendJson(res, 400, { error: "target language is required" });
      const { cues, mode } = await doTranslate(project.cues, { target });
      store.updateProject(parts[2], { cues, targetLanguage: target, status: "translated" });
      return sendJson(res, 200, { cues, mode });
    }

    // GET /api/projects/:id/export?format=srt|vtt
    if (req.method === "GET" && parts[1] === "projects" && parts[2] && parts[3] === "export") {
      const project = store.getProject(parts[2]);
      if (!project) return sendJson(res, 404, { error: "project not found" });
      const format = url.searchParams.get("format") === "vtt" ? "vtt" : "srt";
      const content = format === "vtt" ? toVtt(project.cues) : toSrt(project.cues);
      const ext = format;
      const safeTitle = (project.title.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/_+$/g, "").slice(0, 60)) || "subtitles";
      store.updateProject(parts[2], { status: "exported" });
      res.writeHead(200, {
        "Content-Type": format === "vtt" ? "text/vtt; charset=utf-8" : "application/x-subrip; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeTitle}.${ext}"`,
      });
      return res.end(content);
    }

    return sendJson(res, 404, { error: "not found" });
  }

  function serveStatic(res, url) {
    let rel = url.pathname === "/" ? "/index.html" : url.pathname;
    const full = path.join(publicDir, path.normalize(rel));
    if (!full.startsWith(publicDir)) { res.writeHead(403); return res.end("forbidden"); }
    fs.readFile(full, (err, buf) => {
      if (err) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("not found"); }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      res.end(buf);
    });
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    try {
      if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
      return serveStatic(res, url);
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  });
}

module.exports = { createServer };