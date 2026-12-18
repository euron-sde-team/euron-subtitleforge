// SubtitleForge README screenshots via CDP.
// Seed data is created through the API; the browser only renders.
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { mkdir, writeFile } from "node:fs/promises";

const PORT = 3710;
const API = `http://localhost:${PORT}`;
const BIN = "/Users/aashishjha/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const CDP = 9352;
const OUT = new URL("../docs/assets/screenshots/", import.meta.url).pathname;
await mkdir(OUT, { recursive: true });

async function api(path, method = "GET", body) {
  const res = await fetch(API + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

// seed SRT data
const SRT = `1
00:00:01,000 --> 00:00:04,500
Welcome to SubtitleForge.

2
00:00:05,000 --> 00:00:09,200
The modern subtitle editor for the web.

3
00:00:10,000 --> 00:00:14,800
You can upload, edit, translate and export.

4
00:00:15,000 --> 00:00:18,300
All right in your browser, completely free.`;

// clear old projects
const { projects } = await api("/api/projects").catch(() => ({ projects: [] }));
for (const p of projects ?? []) await api(`/api/projects/${p.id}`, "DELETE").catch(() => {});

const chrome = spawn(BIN, [
  `--remote-debugging-port=${CDP}`,
  `--user-data-dir=/tmp/sf-shots-${Date.now()}`,
  "--no-first-run", "--headless=new", "--force-color-profile=srgb",
  "--window-size=1280,900",
  `http://localhost:${PORT}/`,
], { stdio: "ignore" });

let page;
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.includes(String(PORT)));
    if (page) break;
  } catch {}
  await sleep(250);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res) => {
  const i = ++id;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const ev = async (expr) =>
  (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 2, mobile: false });

async function save(name) {
  await sleep(700);
  const r = await send("Page.captureScreenshot", { format: "png" });
  if (r.result?.data) {
    await writeFile(`${OUT}${name}.png`, Buffer.from(r.result.data, "base64"));
    console.log("saved", name);
  }
}
const until = async (expr, tries = 30) => {
  for (let i = 0; i < tries; i++) {
    if (await ev(expr)) return true;
    await sleep(300);
  }
  return false;
};

// 01 — create view (paste tab visible)
await ev(`location.hash = "#/"`);
await until(`document.querySelector("#view-new") && !document.querySelector("#view-new").hidden`);
await ev(`window.scrollTo(0, 0)`);
await save("01-create");

// 02 — paste SRT and create project
await ev(`document.querySelector("#paste-text").value = ${JSON.stringify(SRT)}`);
await ev(`document.querySelector("#btn-paste").click()`);
await until(`location.hash.startsWith("#/editor/")`);
await sleep(600);

// 03 — editor view with cues
await ev(`window.scrollTo(0, 0)`);
await save("02-editor");

// 04 — edit a cue (click first cue textarea)
await until(`document.querySelector(".cue-row textarea")`);
await ev(`document.querySelector(".cue-row textarea").focus()`);
await ev(`document.querySelector(".cue-row textarea").value = "Welcome to SubtitleForge — the modern way to create subtitles."`);
await ev(`document.querySelector(".cue-row textarea").dispatchEvent(new Event("input", { bubbles: true }))`);
await sleep(200);
await ev(`window.scrollTo(0, 0)`);
await save("03-editor-edit");

// 05 — projects view
await ev(`location.hash = "#/projects"`);
await until(`document.querySelectorAll(".project-card").length > 0`);
await ev(`window.scrollTo(0, 0)`);
await save("04-projects");

// 06 — dark theme editor
await ev(`document.querySelector("#theme-toggle").click()`);
await sleep(300);
// go back to editor
const hash = await ev(`location.hash`);
if (!hash.startsWith("#/editor/")) {
  // re-create in dark mode
  const p = await api("/api/projects", "POST", { title: "Dark demo", srt: SRT });
  await ev(`location.hash = "#/editor/${p.project.id}"`);
  await until(`document.querySelector(".cue-row")`);
  await sleep(400);
}
await save("05-editor-dark");

ws.close();
chrome.kill();
process.exit(0);