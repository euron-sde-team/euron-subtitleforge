"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

/**
 * Simple JSON-file project store. All state lives in one file so the app
 * has zero dependencies and survives restarts.
 * A project: { id, title, sourceLanguage, targetLanguage, status,
 *              cues: [{start,end,text}], createdAt, seq }
 * @param {string} file - path to the JSON data file
 */
function createStore(file) {
  let data = { projects: [] };

  function load() {
    try {
      if (fs.existsSync(file)) {
        data = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!Array.isArray(data.projects)) data.projects = [];
      }
    } catch {
      data = { projects: [] }; // corrupt file: start fresh
    }
  }

  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  }

  load();

  let counter = data.projects.reduce((m, p) => Math.max(m, p.seq || 0), 0);

  return {
    createProject({ title, cues, sourceLanguage, targetLanguage, status }) {
      const project = {
        id: crypto.randomBytes(6).toString("hex"),
        title: String(title || "Untitled project").slice(0, 120),
        sourceLanguage: String(sourceLanguage || "auto").slice(0, 16),
        targetLanguage: String(targetLanguage || "").slice(0, 16),
        status: ["draft", "translated", "exported"].includes(status) ? status : "draft",
        cues: Array.isArray(cues) ? cues : [],
        createdAt: new Date().toISOString(),
        seq: ++counter,
      };
      data.projects.push(project);
      save();
      return project;
    },

    getProject(id) {
      return data.projects.find((p) => p.id === id) || null;
    },

    listProjects() {
      return [...data.projects]
        .sort((a, b) => (b.seq || 0) - (a.seq || 0) || b.createdAt.localeCompare(a.createdAt))
        .map(({ cues, ...rest }) => ({ ...rest, cueCount: cues.length }));
    },

    updateProject(id, patch) {
      const project = data.projects.find((p) => p.id === id);
      if (!project) return null;
      if (typeof patch.title === "string") project.title = patch.title.slice(0, 120);
      if (typeof patch.targetLanguage === "string") project.targetLanguage = patch.targetLanguage.slice(0, 16);
      if (Array.isArray(patch.cues)) project.cues = patch.cues;
      if (["draft", "translated", "exported"].includes(patch.status)) project.status = patch.status;
      save();
      return project;
    },

    deleteProject(id) {
      const idx = data.projects.findIndex((p) => p.id === id);
      if (idx === -1) return false;
      data.projects.splice(idx, 1);
      save();
      return true;
    },
  };
}

module.exports = { createStore };