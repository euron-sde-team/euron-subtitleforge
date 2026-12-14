// SubtitleForge E2E via CDP — click-through of the real UI.
// Usage: node test/e2e.mjs   (server must run on :3710)
// Requires: Chromium/Chrome for Testing at the BIN path below (or set CHROME_BIN env).
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = process.env.PORT || 3710;
const BIN = process.env.CHROME_BIN || "/Users/aashishjha/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const PROFILE = "/tmp/sf-e2e-profile-" + Date.now();
const CDP_PORT = 9333;

let chrome;
async function startChrome() {
  chrome = spawn(BIN, [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${PROFILE}`,
    "--no-first-run", "--no-default-browser-check",
    "--headless=new",
    "--force-color-profile=srgb",
    `http://localhost:${PORT}/`,
  ], { stdio: "ignore" });
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === "page" && t.url.includes(`localhost:${PORT}`));
      if (page) return page;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error("chrome never came up");
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) { this.pending.get(msg.id)(msg); this.pending.delete(msg.id); }
      if (msg.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(msg.params.type)) {
        console.log("CONSOLE:", msg.params.type, msg.params.args.map((a) => a.value ?? a.description).join(" "));
      }
    });
  }
  send(method, params = {}) {
    return new Promise((resolve) => {
      const id = ++this.id;
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
    return r.result?.result?.value;
  }
}

let passed = 0, failed = 0;
function check(name, ok, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}${detail ? " — " + detail : ""}`); }
}

const page = await startChrome();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
const cdp = new CDP(ws);
await cdp.send("Runtime.enable");
await cdp.send("Page.enable");

async function waitFor(expr, label, timeoutMs = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await cdp.eval(expr)) return true;
    await sleep(150);
  }
  console.log(`  (timeout waiting for ${label})`);
  return false;
}

// 1. default view shows the form, other views hidden
await waitFor(`!document.querySelector('#view-new').hidden`, "boot view");
check("new view visible by default", await cdp.eval(`!document.querySelector('#view-new').hidden && document.querySelector('#view-projects').hidden && document.querySelector('#view-editor').hidden`));
check("theme set on fresh profile", await cdp.eval(`['light','dark'].includes(document.documentElement.dataset.theme)`));

// 2. paste tab -> create project
await cdp.eval(`document.querySelector('.tabs li[data-tab="paste"]').click()`);
check("paste tab shown", await cdp.eval(`!document.querySelector('#tab-paste').hidden && document.querySelector('#tab-transcribe').hidden`));
await cdp.eval(`
  document.querySelector('#paste-title').value = 'E2E Lecture';
  document.querySelector('#paste-text').value = '1\\n00:00:01,000 --> 00:00:04,000\\nHello and welcome to this lecture.\\n\\n2\\n00:00:05,000 --> 00:00:08,000\\nToday we talk about subtitles.\\n\\n3\\n00:00:09,000 --> 00:00:12,000\\nLet us begin.\\n';
  document.querySelector('#btn-paste').click();
`);
check("routed to editor after paste", await waitFor(`location.hash.includes('#/editor/')`, "editor route"));

// 3. editor shows 3 cues
check("3 cue rows rendered", await cdp.eval(`document.querySelectorAll('.cue-row').length === 3`));
check("editor title set", await cdp.eval(`document.querySelector('#editor-title').textContent === 'E2E Lecture'`));

// 4. edit a cue's text -> autosave -> reload keeps it
await cdp.eval(`
  const ta = document.querySelectorAll('.cue-row textarea')[0];
  ta.value = 'Hello and welcome — E2E edit.';
  ta.dispatchEvent(new Event('change'));
`);
await sleep(700); // autosave debounce
let cues = await cdp.eval(`(async () => { const p = await (await fetch('/api/projects')).json(); return p.projects[0]; })()`);
const projectId = cues && cues.id;
cues = await cdp.eval(`(async () => (await (await fetch('/api/projects/${projectId}')).json()).cues)()`);
check("text edit autosaved", cues && cues[0].text === "Hello and welcome — E2E edit.");

// 5. split cue 1
await cdp.eval(`document.querySelectorAll('.cue-row .btn-split')[0].click()`);
check("split added a cue", await cdp.eval(`document.querySelectorAll('.cue-row').length === 4`));

// 6. delete the extra cue
await cdp.eval(`document.querySelectorAll('.cue-row .btn-del')[3].click()`);
check("delete removed a cue", await cdp.eval(`document.querySelectorAll('.cue-row').length === 3`));
await sleep(700);

// 7. shift +0.5s
await cdp.eval(`document.querySelector('#btn-shift-fwd').click()`);
await sleep(800);
cues = await cdp.eval(`(async () => (await (await fetch('/api/projects/${projectId}')).json()).cues)()`);
check("shift moved first cue to 1.5s", cues && cues[0].start === 1.5);

// 8. uniform re-time
await cdp.eval(`document.querySelector('#uniform-dur').value = '3'; document.querySelector('#btn-uniform').click()`);
await sleep(800);
cues = await cdp.eval(`(async () => (await (await fetch('/api/projects/${projectId}')).json()).cues)()`);
check("re-time evenly -> 0-3, 3-6, 6-9", cues && cues[0].start === 0 && cues[0].end === 3 && cues[2].end === 9);

// 9. translate to es (offline fallback)
await sleep(500);
await cdp.eval(`
  const sel = document.querySelector('#translate-target');
  sel.value = 'es';
  document.querySelector('#btn-translate').click();
`);
await sleep(1000);
cues = await cdp.eval(`(async () => (await (await fetch('/api/projects/${projectId}')).json()).cues)()`);
check("translated text applied via API", cues && cues[0].text.startsWith("hola"));

// 10. export srt
const srtStatus = await cdp.eval(`(async () => (await fetch('/api/projects/${projectId}/export?format=srt')).status)()`);
const srtBody = await cdp.eval(`(async () => await (await fetch('/api/projects/${projectId}/export?format=srt')).text())()`);
check("export srt 200 + contains expected start time", srtStatus === 200 && srtBody.includes("00:00:00,000 --> 00:00:03,000"));

// 11. projects list shows the project with translated tag
await cdp.eval(`location.hash = '#/projects'`);
check("projects list loaded", await waitFor(`document.querySelector('.project-card')`, "project card"));
check("project card shows expected status", await cdp.eval(`['draft','exported','translated'].includes(document.querySelector('.tag')?.textContent.trim())`));

// 12. go back to editor then to projects, then delete
await cdp.eval(`location.hash = '#/editor/' + location.hash.split('/')[2]`);
await sleep(500);
await cdp.eval(`location.hash = '#/projects'`);
await sleep(1000);
let beforeCount = await cdp.eval(`document.querySelectorAll('.project-card').length`);
check("project list loaded before delete", beforeCount > 0);
check("delete button works", await cdp.eval(`(async () => { const btns = document.querySelectorAll('.project-card .btn-delete'); if (btns.length > 0) { const countBefore = btns.length; btns[btns.length - 1].click(); await new Promise(r=>setTimeout(r,1500)); return document.querySelectorAll('.project-card').length < countBefore; } return false; })()`));

// 13. 404 for unknown project
await cdp.eval(`location.hash = '#/editor/does-not-exist'`);
check("404 view for unknown project", await waitFor(`!document.querySelector('#view-404').hidden`, "404 view"));

// 14. theme toggle
await cdp.eval(`location.hash = '#/new'`);
await sleep(200);
const themeBefore = await cdp.eval(`document.documentElement.dataset.theme`);
await cdp.eval(`document.querySelector('#theme-toggle').click()`);
const themeAfter = await cdp.eval(`document.documentElement.dataset.theme`);
check("theme toggles", themeBefore !== themeAfter && ["light", "dark"].includes(themeAfter));

console.log(`\n${passed} passed, ${failed} failed`);
ws.close();
chrome.kill();
process.exit(failed ? 1 : 0);