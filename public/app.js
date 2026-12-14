"use strict";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error) || `HTTP ${res.status}`);
  return data;
}

// ---- icons (inline SVG, stroke style) ----
const ICONS = {
  edit: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>',
  split: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12"/></svg>',
  trash: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M10 11v6M14 11v6"/></svg>',
  film: '<svg class="icon-svg icon-svg-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5M7 12h10"/></svg>',
  moon: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  sun: '<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>',
};

// ---- toast ----
function toast(message, kind = "success") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  $("#toast-root").appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.3s ease";
    setTimeout(() => el.remove(), 300);
  }, 2600);
}

function showView(name) {
  for (const v of ["new", "projects", "editor", "404"]) {
    $(`#view-${v}`).hidden = v !== name;
  }
  document.querySelectorAll("nav [data-view]").forEach((a) => {
    a.classList.toggle("active", a.dataset.view === name);
  });
}

function skeletons(container, n = 3) {
  container.innerHTML = "";
  for (let i = 0; i < n; i++) {
    const s = document.createElement("div");
    s.className = "skeleton";
    container.appendChild(s);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function fmtTime(sec) {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const milli = ms % 1000;
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)}.${p(milli, 3)}`;
}

// ---- theme ----
const themeRoot = document.documentElement;
function applyTheme(theme) {
  themeRoot.dataset.theme = theme;
  const icon = document.querySelector("#theme-toggle .theme-icon");
  if (icon) icon.innerHTML = theme === "dark" ? ICONS.sun : ICONS.moon;
  try { localStorage.setItem("sf-theme", theme); } catch { /* private mode */ }
}
(function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem("sf-theme"); } catch { /* ignore */ }
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved || (prefersDark ? "dark" : "light"));
})();
$("#theme-toggle").addEventListener("click", () => {
  applyTheme(themeRoot.dataset.theme === "dark" ? "light" : "dark");
});

// ---- router ----
let currentProject = null;

async function route() {
  const hash = location.hash || "#/";
  const parts = hash.replace(/^#\//, "").split("/");
  if (parts[0] === "" || parts[0] === "new") { showView("new"); return; }
  if (parts[0] === "projects") {
    showView("projects");
    await loadProjects();
    return;
  }
  if (parts[0] === "editor" && parts[1]) {
    const ok = await openEditor(parts[1]);
    if (!ok) showView("404");
    return;
  }
  showView("404");
}
window.addEventListener("hashchange", route);

// ---- new view: tabs ----
$$(".tabs li[data-tab]").forEach((li) => {
  li.addEventListener("click", () => {
    $$(".tabs li[data-tab]").forEach((x) => x.classList.remove("is-active"));
    li.classList.add("is-active");
    $("#tab-transcribe").hidden = li.dataset.tab !== "transcribe";
    $("#tab-paste").hidden = li.dataset.tab !== "paste";
  });
});

$("#audio-file").addEventListener("change", () => {
  const f = $("#audio-file").files[0];
  $("#audio-file-name").textContent = f ? f.name : "No file chosen";
});

$("#btn-transcribe").addEventListener("click", async () => {
  const errEl = $("#new-error");
  errEl.hidden = true;
  const f = $("#audio-file").files[0];
  if (!f) { errEl.textContent = "Choose an audio or video file first."; errEl.hidden = false; return; }
  const btn = $("#btn-transcribe");
  btn.classList.add("is-loading");
  btn.disabled = true;
  try {
    const audioBase64 = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1]);
      r.onerror = () => reject(new Error("could not read the file"));
      r.readAsDataURL(f);
    });
    const data = await api("POST", "/api/transcribe", {
      audioBase64,
      filename: f.name,
      model: $("#whisper-model").value,
    });
    const title = f.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Untitled project";
    const created = await api("POST", "/api/projects", { title, cues: data.cues });
    toast(`Transcribed — ${created.project.cueCount} cues`);
    location.hash = `#/editor/${created.project.id}`;
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    btn.classList.remove("is-loading");
    btn.disabled = false;
  }
});

$("#btn-paste").addEventListener("click", async () => {
  const errEl = $("#new-error");
  errEl.hidden = true;
  const text = $("#paste-text").value;
  if (!text.trim()) { errEl.textContent = "Paste SRT or VTT text first."; errEl.hidden = false; return; }
  const btn = $("#btn-paste");
  btn.classList.add("is-loading");
  btn.disabled = true;
  try {
    const isVtt = /^WEBVTT/.test(text.trim());
    const body = { title: $("#paste-title").value || "Pasted subtitles" };
    if (isVtt) body.vtt = text; else body.srt = text;
    const created = await api("POST", "/api/projects", body);
    toast(`Project created — ${created.project.cueCount} cues`);
    $("#paste-text").value = "";
    $("#paste-title").value = "";
    location.hash = `#/editor/${created.project.id}`;
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    btn.classList.remove("is-loading");
    btn.disabled = false;
  }
});

// ---- projects list ----
async function loadProjects() {
  const list = $("#project-list");
  skeletons(list);
  let data;
  try {
    data = await api("GET", "/api/projects");
  } catch (err) {
    list.innerHTML = "";
    toast(err.message, "error");
    return;
  }
  list.innerHTML = "";
  if (data.projects.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <p class="display-emoji">${ICONS.film}</p>
        <p><b>No projects yet.</b></p>
        <p class="mt-2">Transcribe audio with local Whisper, or paste an existing SRT/VTT.</p>
        <a href="#/new" class="button is-primary mt-4">Create subtitles</a>
      </div>`;
    return;
  }
  for (const p of data.projects) {
    const card = document.createElement("div");
    card.className = "project-card";
    card.innerHTML = `
      <div>
        <div class="project-name"></div>
        <div class="project-meta"></div>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <span class="tag status-${p.status}">${p.status}</span>
        <button class="button is-small is-light btn-delete" title="Delete project" aria-label="Delete project">${ICONS.trash}</button>
      </div>`;
    card.querySelector(".project-name").textContent = p.title;
    card.querySelector(".project-meta").textContent =
      `${p.cueCount} cue${p.cueCount === 1 ? "" : "s"} · created ${p.createdAt.slice(0, 10)}` +
      (p.targetLanguage ? ` · translated to ${p.targetLanguage}` : "");
    card.addEventListener("click", () => { location.hash = `#/editor/${p.id}`; });
    card.querySelector(".btn-delete").addEventListener("click", async (ev) => {
      ev.stopPropagation();
      try {
        await api("DELETE", `/api/projects/${p.id}`);
        toast("Project deleted", "info");
        await loadProjects();
      } catch (err) {
        toast(err.message, "error");
      }
    });
    list.appendChild(card);
  }
}

// ---- editor ----
async function openEditor(id) {
  let project;
  try {
    project = await api("GET", `/api/projects/${id}`);
  } catch {
    return false;
  }
  currentProject = project;
  showView("editor");
  $("#editor-title").textContent = project.title;
  $("#editor-meta").textContent =
    `${project.cues.length} cues · source: ${project.sourceLanguage}` +
    (project.targetLanguage ? ` · target: ${project.targetLanguage}` : "");
  renderCues();
  return true;
}

function renderCues() {
  const wrap = $("#cue-list");
  wrap.innerHTML = "";
  currentProject.cues.forEach((cue, i) => {
    const row = document.createElement("div");
    row.className = "cue-row";
    row.dataset.index = String(i);
    row.innerHTML = `
      <span class="cue-num">${i + 1}</span>
      <div class="cue-time">${fmtTime(cue.start)} → ${fmtTime(cue.end)}</div>
      <div class="cue-text"></div>
      <div class="cue-actions">
        <button class="button is-small is-light btn-edit" title="Edit this cue" aria-label="Edit this cue">${ICONS.edit}</button>
        <button class="button is-small is-light btn-split" title="Split into two" aria-label="Split into two">${ICONS.split}</button>
        <button class="button is-small is-light btn-del" title="Delete cue" aria-label="Delete cue">${ICONS.trash}</button>
      </div>`;
    const textEl = row.querySelector(".cue-text");
    const ta = document.createElement("textarea");
    ta.className = "textarea";
    ta.rows = 2;
    ta.value = cue.text;
    textEl.appendChild(ta);
    ta.addEventListener("change", async () => {
      currentProject.cues[i].text = ta.value;
      await saveCues();
    });
    row.querySelector(".btn-edit").addEventListener("click", () => {
      const editing = row.classList.toggle("editing");
      if (editing) ta.focus();
    });
    row.querySelector(".btn-split").addEventListener("click", () => {
      const parts = splitCueLocal(currentProject.cues[i]);
      currentProject.cues.splice(i, 1, ...parts);
      renderCues();
      saveCues();
      toast("Cue split in two", "info");
    });
    row.querySelector(".btn-del").addEventListener("click", () => {
      currentProject.cues.splice(i, 1);
      renderCues();
      saveCues();
    });
    wrap.appendChild(row);
  });
}

function splitCueLocal(cue) {
  const words = String(cue.text).split(/\s+/).filter(Boolean);
  const half = Math.max(1, Math.ceil(words.length / 2));
  const first = words.slice(0, half).join(" ");
  const second = words.slice(half).join(" ");
  const span = (cue.end - cue.start) / 2;
  return [
    { start: cue.start, end: cue.start + span, text: first },
    { start: cue.start + span, end: cue.end, text: second || first },
  ];
}

let saveTimer = null;
async function saveCues() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await api("PUT", `/api/projects/${currentProject.id}`, { cues: currentProject.cues });
    } catch (err) {
      toast(err.message, "error");
    }
  }, 400);
}

$("#btn-back").addEventListener("click", () => { location.hash = "#/projects"; });

$("#btn-shift-back").addEventListener("click", () => shiftAll(-0.5));
$("#btn-shift-fwd").addEventListener("click", () => shiftAll(0.5));
function shiftAll(delta) {
  currentProject.cues = currentProject.cues.map((c) => ({ ...c, start: c.start + delta, end: c.end + delta }));
  renderCues();
  saveCues();
  toast(`All cues shifted ${delta > 0 ? "+" : ""}${delta}s`, "info");
}

$("#btn-uniform").addEventListener("click", () => {
  const dur = Number($("#uniform-dur").value);
  if (!dur || dur <= 0) { toast("Enter seconds per cue first", "error"); return; }
  currentProject.cues = currentProject.cues.map((c, i) => ({ ...c, start: i * dur, end: (i + 1) * dur }));
  renderCues();
  saveCues();
  toast(`Re-timed evenly at ${dur}s per cue`, "info");
});

// ---- translate ----
async function loadLanguages() {
  try {
    const data = await api("GET", "/api/languages");
    const sel = $("#translate-target");
    for (const lang of data.languages) {
      if (lang === "auto") continue;
      const opt = document.createElement("option");
      opt.value = lang;
      opt.textContent = lang.toUpperCase();
      sel.appendChild(opt);
    }
  } catch { /* languages optional */ }
}
loadLanguages();

$("#btn-translate").addEventListener("click", async () => {
  if (!currentProject) return;
  const target = $("#translate-target").value;
  if (!target) { toast("Pick a target language first", "error"); return; }
  const btn = $("#btn-translate");
  btn.classList.add("is-loading");
  try {
    const data = await api("POST", `/api/projects/${currentProject.id}/translate`, { target });
    currentProject.cues = data.cues;
    currentProject.targetLanguage = target;
    renderCues();
    toast(data.mode === "local" ? `Translated to ${target} (local endpoint)` : `Translated to ${target} (offline phrase table)`, "info");
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.classList.remove("is-loading");
  }
});

// ---- export / re-transcribe ----
$("#btn-export-srt").addEventListener("click", () => { window.location = `/api/projects/${currentProject.id}/export?format=srt`; });
$("#btn-export-vtt").addEventListener("click", () => { window.location = `/api/projects/${currentProject.id}/export?format=vtt`; });

$("#replace-audio").addEventListener("change", async () => {
  const f = $("#replace-audio").files[0];
  if (!f || !currentProject) return;
  try {
    const audioBase64 = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1]);
      r.onerror = () => reject(new Error("could not read the file"));
      r.readAsDataURL(f);
    });
    const data = await api("POST", "/api/transcribe", { audioBase64, filename: f.name });
    await api("PUT", `/api/projects/${currentProject.id}`, { cues: data.cues });
    currentProject.cues = data.cues;
    renderCues();
    toast(`Re-transcribed — ${data.cues.length} cues`, "info");
  } catch (err) {
    toast(err.message, "error");
  }
});

// ---- boot ----
route();