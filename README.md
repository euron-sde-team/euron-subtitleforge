<p align="center">
  <img src="docs/assets/banner.svg" alt="subtitleforge: subtitles from local Whisper, with translation and a timing editor" width="100%">
</p>

<p align="center">
  <img alt="Open source" src="https://img.shields.io/badge/open_source-%E2%9D%A4-6d28d9?style=flat">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-0e7490?style=flat"></a>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-18+-339933?style=flat&logo=nodedotjs&logoColor=white">
  <img alt="Zero dependencies" src="https://img.shields.io/badge/dependencies-zero-2ea44f?style=flat">
  <img alt="Tests" src="https://img.shields.io/badge/tests-47_passing-34d399?style=flat">
  <br>
  <a href="https://github.com/euron-sde-team/subtitleforge/stargazers"><img alt="Star this repo" src="https://img.shields.io/github/stars/euron-sde-team/subtitleforge?style=social&label=Star%20this%20repo"></a>
  <a href="https://github.com/euron-sde-team/subtitleforge/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/euron-sde-team/subtitleforge?style=flat&color=6d28d9"></a>
  <a href="https://github.com/euron-sde-team/subtitleforge/pulls"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-34d399?style=flat"></a>
  <a href="https://euron.one/code-agent"><img alt="Built with Euron Code" src="https://img.shields.io/badge/built_with-Euron_Code-6d28d9?style=flat"></a>
</p>

<p align="center">
  <b><a href="#-quickstart">Quickstart</a></b> ·
  <b><a href="#-how-it-works">How it works</a></b> ·
  <b><a href="#%EF%B8%8F-screenshots">Screenshots</a></b> ·
  <b><a href="#-api">API</a></b> ·
  <b><a href="#-tests">Tests</a></b>
</p>

**subtitleforge** turns any audio or video file into timed subtitles using
your locally installed [Whisper](https://github.com/openai/whisper) — nothing is
uploaded anywhere. Fix timings in a visual editor (shift, split, merge, re-time
evenly), translate cue texts to another language via a local LibreTranslate
endpoint or an offline phrase table, and export as SRT or VTT. Built with zero
dependencies: Node's built-in `http` server, a JSON-file store, and a plain
HTML/CSS/JS frontend.

## ⚡ Quickstart

```bash
git clone https://github.com/euron-sde-team/subtitleforge.git
cd subtitleforge
npm start          # no npm install needed — zero dependencies
# open http://localhost:3710
```

PORT is configurable: `PORT=8080 npm start`.

### Requirements

- **Node.js ≥ 18.17** (tested on 22)
- A locally installed Whisper CLI (one of):
  - **whisper.cpp** → `whisper-cli` on `$PATH`
  - **whisper-ctranslate2** → `whisper-ctranslate2` on `$PATH`
  - **openai-whisper** → `whisper` on `$PATH`
- Optionally: `ffmpeg` for best audio format compatibility.
- Translation: set `SUBTITLEFORGE_TRANSLATE_URL` to a LibreTranslate endpoint,
  or it falls back to an offline phrase table (en/es/fr/de/hi).

## 🔁 How it works

1. **Transcribe** — upload an audio/video file or paste existing SRT/VTT text.
   The server shells out to your local Whisper CLI (whisper.cpp,
   whisper-ctranslate2, or openai-whisper) and parses the JSON output into cues
   with start/end times. If no Whisper binary is found, the server returns a
   clear 422 error.
2. **Fix timings** — the editor shows every cue with its timestamps. Shift all
   cues ±0.5s, split a cue in half, merge nearby cues, re-time evenly (set a
   uniform duration per cue), or click any cue to edit its text and times
   directly. Changes autosave.
3. **Translate** — pick a target language (es, fr, de, hi, …) and click
   Translate. With `SUBTITLEFORGE_TRANSLATE_URL` set, cues are translated via
   your local LibreTranslate endpoint; otherwise an offline phrase table
   translates common words. Timings are kept.
4. **Export** — download as SRT or VTT with a single click. The filename is
   derived from the project title.

## 🖼️ Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/01-create.png" alt="Create view (light)"><br><sub><b>Create.</b> Upload audio or paste SRT/VTT — in the light theme.</sub></td>
    <td width="50%"><img src="docs/assets/screenshots/02-create-dark.png" alt="Create view (dark)"><br><sub><b>Dark theme.</b> One click in the navbar switches; the choice is remembered.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/03-editor.png" alt="Editor view"><br><sub><b>Editor.</b> Cue list with timestamps; shift, split, re-time, translate, export.</sub></td>
    <td width="50%"><img src="docs/assets/screenshots/04-editor-editing.png" alt="Editor editing mode"><br><sub><b>Editing.</b> Click a cue to edit its text and timings directly.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/05-projects.png" alt="Projects list"><br><sub><b>Projects.</b> All saved projects with status and cue count.</sub></td>
    <td></td>
  </tr>
</table>

## 🔌 API

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/api/languages` | Supported translation languages |
| `POST` | `/api/transcribe` | Transcribe a base64 audio file via local Whisper |
| `POST` | `/api/projects` | Create project from cues, SRT or VTT text |
| `GET` | `/api/projects` | List all projects |
| `GET` | `/api/projects/:id` | Get one project with cues |
| `PUT` | `/api/projects/:id` | Update title, cues, timings |
| `DELETE` | `/api/projects/:id` | Remove a project |
| `POST` | `/api/projects/:id/translate` | Translate cues to a target language |
| `GET` | `/api/projects/:id/export?format=srt\|vtt` | Download subtitle file |

## 🧪 Tests

```bash
npm test              # 47 unit tests (node --test), no dependencies, no network
node test/e2e.mjs     # CDP-driven E2E click-through (requires Chrome for Testing)
```

Covering SRT/VTT parsing and serialization, cue operations (shift, split,
merge, uniform re-time, validation), the Whisper adapter (injectable fake
runner — no real binary needed), the offline translation fallback, the JSON
store (create/update/delete, persistence across restarts), and the HTTP API
(including 400/404/422 paths) against an ephemeral-port server.

## 🏗️ Architecture

SubtitleForge is a zero-dependency, local-first Node process: transcription
shells out to the user's own Whisper CLI (three flavours probed), translation
prefers a local LibreTranslate endpoint and degrades to an offline phrase
table, and all parsing/cue-editing logic is pure functions over one canonical
`{start, end, text}` cue shape. External effects (Whisper binary, translate
endpoint, store file) are injectable everywhere, so the test suite runs fully
offline with fakes.

Full architecture document → [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

<h3 align="center">Built with Euron Code</h3>

<p align="center">This repository was built with <b><a href="https://euron.one/code-agent">Euron Code</a></b>, the terminal coding agent for Euron students — from the people who build these platforms. If you like how this repository is built, come and see what we build with it.</p>

<p align="center">
  <a href="https://euron.one"><img src="https://img.shields.io/badge/Euron-learn_with_industry_experts-6d28d9?style=flat" alt="Euron"></a>
  <a href="https://www.instagram.com/euron_official"><img src="https://img.shields.io/badge/Instagram-E4405F?style=flat-square&logo=instagram&logoColor=white" alt="Instagram"></a>
  <a href="https://www.linkedin.com/company/euronone/posts/"><img src="https://img.shields.io/badge/LinkedIn-0A66C2?style=flat-square&logo=linkedin&logoColor=white" alt="LinkedIn"></a>
  <a href="https://x.com/euron712"><img src="https://img.shields.io/badge/X-000000?style=flat-square&logo=x&logoColor=white" alt="X"></a>
  <a href="https://www.youtube.com/@Euron-official"><img src="https://img.shields.io/badge/YouTube-FF0000?style=flat-square&logo=youtube&logoColor=white" alt="YouTube"></a>
</p>

---

## 📚 Table of contents

- [Quickstart](#-quickstart)
- [How it works](#-how-it-works)
- [Screenshots](#️-screenshots)
- [API](#-api)
- [Tests](#-tests)
- [Architecture](docs/ARCHITECTURE.md)
- [Contributing](#-contributing)
- [License](#-license)

## 🤝 Contributing

Issues and pull requests are welcome. Please run `npm test` before opening a PR —
the suite must stay green and must not require network access.

## 📄 License

[MIT](LICENSE) © ENGAGESPHERE TECHNOLOGY PRIVATE LIMITED