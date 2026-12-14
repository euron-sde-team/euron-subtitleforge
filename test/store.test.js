"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createStore } = require("../src/store.js");

function tmpStore() {
  return createStore(path.join(os.tmpdir(), `sf-store-${Date.now()}-${Math.random().toString(36).slice(2)}.json`));
}

test("createProject: defaults and cue count", () => {
  const store = tmpStore();
  const p = store.createProject({ title: "A", cues: [{ start: 0, end: 1, text: "x" }] });
  assert.ok(p.id);
  assert.strictEqual(p.status, "draft");
  assert.strictEqual(p.sourceLanguage, "auto");
  assert.strictEqual(p.cues.length, 1);
});

test("listProjects: newest first, without cues", () => {
  const store = tmpStore();
  store.createProject({ title: "Old", cues: [{ start: 0, end: 1, text: "a" }] });
  store.createProject({ title: "New", cues: [{ start: 0, end: 1, text: "b" }, { start: 1, end: 2, text: "c" }] });
  const list = store.listProjects();
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[0].title, "New");
  assert.strictEqual(list[0].cueCount, 2);
  assert.strictEqual(list[0].cues, undefined);
});

test("updateProject: patches cues/title/status/language", () => {
  const store = tmpStore();
  const p = store.createProject({ title: "A", cues: [] });
  const u = store.updateProject(p.id, { title: "B", status: "translated", targetLanguage: "es", cues: [{ start: 0, end: 1, text: "hola" }] });
  assert.strictEqual(u.title, "B");
  assert.strictEqual(u.status, "translated");
  assert.strictEqual(u.targetLanguage, "es");
  assert.strictEqual(u.cues.length, 1);
  assert.strictEqual(store.updateProject("nope", { title: "x" }), null);
});

test("updateProject: invalid status ignored", () => {
  const store = tmpStore();
  const p = store.createProject({ title: "A", cues: [] });
  const u = store.updateProject(p.id, { status: "bogus" });
  assert.strictEqual(u.status, "draft");
});

test("deleteProject: removes and reports", () => {
  const store = tmpStore();
  const p = store.createProject({ title: "A", cues: [] });
  assert.strictEqual(store.deleteProject(p.id), true);
  assert.strictEqual(store.getProject(p.id), null);
  assert.strictEqual(store.deleteProject(p.id), false);
});

test("store survives restart (persists to file)", () => {
  const file = path.join(os.tmpdir(), `sf-persist-${Date.now()}.json`);
  const s1 = createStore(file);
  s1.createProject({ title: "Persist", cues: [{ start: 0, end: 1, text: "x" }] });
  const s2 = createStore(file);
  assert.strictEqual(s2.listProjects().length, 1);
  assert.strictEqual(s2.listProjects()[0].title, "Persist");
  fs.unlinkSync(file);
});