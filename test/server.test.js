"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createServer } = require("../src/server.js");
const { createStore } = require("../src/store.js");

function startTestServer(extra = {}) {
  const store = createStore(path.join(os.tmpdir(), `sf-api-${Date.now()}-${Math.random().toString(36).slice(2)}.json`));
  const server = createServer({ store, ...extra });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, store, port: server.address().port }));
  });
}

async function req(port, method, p, body) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const ct = res.headers.get("content-type") || "";
  try { data = ct.includes("json") ? await res.json() : await res.text(); } catch { /* no body */ }
  return { status: res.status, data, headers: res.headers };
}

const SRT = `1
00:00:01,000 --> 00:00:04,000
Hello world

2
00:00:05,500 --> 00:00:08,000
Second line
`;

test("POST /api/projects: creates from srt text", async () => {
  const { server, port } = await startTestServer();
  try {
    const r = await req(port, "POST", "/api/projects", { title: "Demo", srt: SRT });
    assert.strictEqual(r.status, 201);
    assert.ok(r.data.project.id);
    assert.strictEqual(r.data.project.cueCount, 2);
    assert.strictEqual(r.data.project.status, "draft");
  } finally { server.close(); }
});

test("POST /api/projects: empty cues rejected", async () => {
  const { server, port } = await startTestServer();
  try {
    // input provided but it contains no usable cues -> 422
    const r = await req(port, "POST", "/api/projects", { srt: "" });
    assert.strictEqual(r.status, 422);
    const r2 = await req(port, "POST", "/api/projects", { cues: [] });
    assert.strictEqual(r2.status, 422, "valid JSON but no cues is 422");
    // no input at all -> 400
    const r3 = await req(port, "POST", "/api/projects", {});
    assert.strictEqual(r3.status, 400);
  } finally { server.close(); }
});

test("GET /api/projects: lists without cues", async () => {
  const { server, port } = await startTestServer();
  try {
    await req(port, "POST", "/api/projects", { srt: SRT });
    const r = await req(port, "GET", "/api/projects");
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.projects.length, 1);
    assert.strictEqual(r.data.projects[0].cueCount, 2);
    assert.strictEqual(r.data.projects[0].cues, undefined, "list must not embed cues");
  } finally { server.close(); }
});

test("GET /api/projects/:id: 404 for unknown", async () => {
  const { server, port } = await startTestServer();
  try {
    const r = await req(port, "GET", "/api/projects/nope");
    assert.strictEqual(r.status, 404);
  } finally { server.close(); }
});

test("PUT /api/projects/:id: editor fixes timings", async () => {
  const { server, port } = await startTestServer();
  try {
    const c = await req(port, "POST", "/api/projects", { srt: SRT });
    const id = c.data.project.id;
    const fixed = [
      { start: 0, end: 3, text: "Hello world" },
      { start: 4, end: 7, text: "Second line" },
    ];
    const u = await req(port, "PUT", `/api/projects/${id}`, { cues: fixed, title: "Fixed" });
    assert.strictEqual(u.status, 200);
    assert.strictEqual(u.data.title, "Fixed");
    assert.deepStrictEqual(u.data.cues, fixed);
  } finally { server.close(); }
});

test("POST /api/projects/:id/translate: replaces text, keeps timings", async () => {
  const { server, port } = await startTestServer();
  try {
    const c = await req(port, "POST", "/api/projects", { srt: SRT });
    const id = c.data.project.id;
    const fakeTranslate = async (cues, opts) => ({
      cues: cues.map((x) => ({ ...x, text: `[${opts.target}] ${x.text}` })),
      mode: "local",
    });
    const { server: s2, port: p2 } = await startTestServer({ translateImpl: fakeTranslate });
    try {
      const c2 = await req(p2, "POST", "/api/projects", { srt: SRT });
      const r = await req(p2, "POST", `/api/projects/${c2.data.project.id}/translate`, { target: "es" });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.mode, "local");
      assert.strictEqual(r.data.cues[0].text, "[es] Hello world");
      assert.strictEqual(r.data.cues[0].start, 1, "timings must be untouched");
      // no target -> 400
      const bad = await req(p2, "POST", `/api/projects/${c2.data.project.id}/translate`, {});
      assert.strictEqual(bad.status, 400);
      // unknown project -> 404
      const nf = await req(p2, "POST", "/api/projects/nope/translate", { target: "es" });
      assert.strictEqual(nf.status, 404);
    } finally { s2.close(); }
    void id;
  } finally { server.close(); }
});

test("GET /api/projects/:id/export: srt and vtt downloads", async () => {
  const { server, port } = await startTestServer();
  try {
    const c = await req(port, "POST", "/api/projects", { title: "My Project!", srt: SRT });
    const id = c.data.project.id;
    const srt = await req(port, "GET", `/api/projects/${id}/export?format=srt`);
    assert.strictEqual(srt.status, 200);
    assert.match(srt.headers.get("content-type"), /x-subrip/);
    assert.match(srt.headers.get("content-disposition"), /My_Project\.srt/);
    assert.match(srt.data, /^1\n00:00:01,000 --> 00:00:04,000\n/);

    const vtt = await req(port, "GET", `/api/projects/${id}/export?format=vtt`);
    assert.match(vtt.data, /^WEBVTT\n\n/);
    assert.match(vtt.headers.get("content-disposition"), /\.vtt"/);
  } finally { server.close(); }
});

test("POST /api/transcribe: requires audio, surfaces whisper errors", async () => {
  const { server, port } = await startTestServer();
  try {
    const r = await req(port, "POST", "/api/transcribe", {});
    assert.strictEqual(r.status, 400);

    const fakeTranscribe = async () => { throw new Error("no local Whisper found"); };
    const { server: s2, port: p2 } = await startTestServer({ transcribeImpl: fakeTranscribe });
    try {
      const r2 = await req(p2, "POST", "/api/transcribe", { audioBase64: Buffer.from("fake").toString("base64") });
      assert.strictEqual(r2.status, 422);
      assert.match(r2.data.error, /no local Whisper/);
    } finally { s2.close(); }
  } finally { server.close(); }
});

test("POST /api/transcribe: returns cues from whisper", async () => {
  const fakeTranscribe = async () => ({ cues: [{ start: 0, end: 2, text: "Fake line" }] });
  const { server, port } = await startTestServer({ transcribeImpl: fakeTranscribe });
  try {
    const r = await req(port, "POST", "/api/transcribe", { audioBase64: Buffer.from("x").toString("base64"), filename: "clip.mp3" });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(r.data.cues.length, 1);
    assert.strictEqual(r.data.cues[0].text, "Fake line");
  } finally { server.close(); }
});

test("DELETE /api/projects/:id: removes project", async () => {
  const { server, port } = await startTestServer();
  try {
    const c = await req(port, "POST", "/api/projects", { srt: SRT });
    const d = await req(port, "DELETE", `/api/projects/${c.data.project.id}`);
    assert.strictEqual(d.status, 200);
    const g = await req(port, "GET", `/api/projects/${c.data.project.id}`);
    assert.strictEqual(g.status, 404);
    const nf = await req(port, "DELETE", "/api/projects/nope");
    assert.strictEqual(nf.status, 404);
  } finally { server.close(); }
});
test("static UI wires the editor: shift, split, translate, export", async () => {
  const { server, port } = await startTestServer();
  try {
    const html = await req(port, "GET", "/index.html");
    assert.strictEqual(html.status, 200);
    assert.match(html.data, /btn-shift-back/);
    assert.match(html.data, /btn-translate/);
    assert.match(html.data, /btn-export-srt/);
    assert.match(html.data, /btn-export-vtt/);
    assert.match(html.data, /btn-uniform/);
    const js = await req(port, "GET", "/app.js");
    assert.match(js.data, /splitCueLocal/);
    assert.match(js.data, /btn-split/);
  } finally { server.close(); }
});
