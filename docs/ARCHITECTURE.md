# Architecture

SubtitleForge turns audio or video into timed subtitles using a **locally
installed** Whisper CLI — nothing is uploaded anywhere. A zero-dependency Node
server exposes a JSON API and serves a plain HTML/CSS/JS frontend; cue editing,
offline-capable translation, and SRT/VTT export all happen on the machine. All
projects persist to a single JSON file.

## Component overview

```mermaid
flowchart TD
    Browser["Browser (public/index.html + app.js)"]
    Server["src/server.js (node:http, createServer)"]
    Sub["src/subtitles.js (SRT/VTT parse + cue ops)"]
    Tr["src/transcribe.js (Whisper CLI adapter)"]
    Tr2["translate.js (LibreTranslate or offline table)"]
    Store["src/store.js (JSON-file store)"]
    Whisper["Local Whisper CLI (whisper-cli / whisper-ctranslate2 / whisper)"]
    Data[("data/projects.json")]

    Browser -- "POST /api/transcribe, /api/projects ..." --> Server
    Browser -- "base64 audio / SRT / VTT" -.-> Server
    Server -- "parseSubtitles / toSrt / toVtt" --> Sub
    Server -- "execFile" --> Tr --> Whisper
    Server -- "translateCues" --> Tr2
    Server -- "createProject / updateProject" --> Store
    Store -- "read + write" --> Data
```

The root `server.js` is a thin entry point: `createServer()` from
`src/server.js`, listening on `PORT` (default **3710**).

## Module map

| File | Responsibility |
|------|----------------|
| `server.js` | CLI entry — creates the server, listens on `process.env.PORT` (default 3710); also the `subtitleforge` bin. |
| `src/server.js` | `createServer(opts)` — HTTP layer: API routing, static serving with traversal guard, 5 MB body cap. `transcribeImpl` and `translateImpl` are **injectable** so tests never need a real Whisper binary or network. |
| `src/subtitles.js` | The cue core: `parseSubtitles` (SRT *and* VTT → `{start, end, text}` with times in seconds), `toSrt`/`toVtt` serialisers, `detectFormat`, and the editor's timing ops — `shiftCues`, `uniformCues`, `splitCue`, merge, `validateCues`. |
| `src/transcribe.js` | Whisper adapter: probes `whisper-cli` (whisper.cpp), `whisper-ctranslate2`, then `whisper` (openai-whisper) in that order (override via `SUBTITLEFORGE_WHISPER_BIN`), builds per-flavour argv, runs it with `execFile` (10-min timeout), parses either whisper.cpp `-ojf` JSON or the Python variants' JSON into cues. `run` and `which` are injectable. |
| `src/translate.js` | `translateCues` — POSTs each cue to a LibreTranslate-compatible endpoint (`SUBTITLEFORGE_TRANSLATE_URL`, injectable `fetchImpl`); on any failure falls back to an **offline phrase table** (en→es/fr/de/hi) so the feature demos without network. Cues keep timings; only text is replaced. |
| `src/store.js` | `createStore(file)` — JSON-file project store: create/get/list/update/delete, corrupt-file fallback, seq-based newest-first ordering. |
| `public/index.html` | SPA markup: Create (upload / paste SRT-VTT), Editor, Projects views. |
| `public/app.js` | Frontend logic: upload → base64 → `/api/transcribe`, cue editor with autosave, translate + export buttons, theme toggle. |
| `test/*.test.js` | `node:test` suites (subtitles, transcribe, store, server). |

## Data model & storage

All state is one file, `data/projects.json`:

```jsonc
{
  "projects": [{
    "id": "a1b2c3d4e5f6",           // crypto.randomBytes(6).hex
    "title": "Lecture 1",           // trimmed to 120 chars
    "sourceLanguage": "auto",       // max 16 chars
    "targetLanguage": "es",         // set by translate; max 16 chars
    "status": "draft",              // draft | translated | exported
    "cues": [{ "start": 0.0, "end": 2.4, "text": "..." }],  // seconds, float
    "createdAt": "2025-01-01T00:00:00.000Z",
    "seq": 1
  }]
}
```

`listProjects` strips cue bodies and adds `cueCount`. Translation updates cues
in place and flips `status` to `translated`; export flips it to `exported`.

### API surface

| Method | Path | Behaviour |
|--------|------|-----------|
| `GET` | `/api/languages` | The supported translation language codes. |
| `POST` | `/api/transcribe` | `{audioBase64, filename?, model?}` — decodes to a temp dir, runs local Whisper, deletes the temp dir, returns `{cues}`; 400 without audio, 422 if no Whisper binary or transcription fails. |
| `POST` | `/api/projects` | `{title?, cues | srt | vtt, sourceLanguage?, targetLanguage?}` — parses to cues (422 if none), returns the project + timing `warnings`. |
| `GET` / `GET :id` | `/api/projects[/:id]` | List (no cue bodies) / full project. |
| `PUT` / `DELETE` | `/api/projects/:id` | Editor updates (title, cues, languages, status) / delete. |
| `POST` | `/api/projects/:id/translate` | `{target}` — translate cues via LibreTranslate or offline fallback; persists `targetLanguage` + `status: translated`. |
| `GET` | `/api/projects/:id/export?format=srt\|vtt` | Downloads the subtitle file with a title-derived, sanitised `Content-Disposition` filename. |

## Key design decisions

- **Local-first by construction.** Transcription shells out to the user's own
  Whisper install (three flavours probed); translation prefers a local
  LibreTranslate endpoint and degrades to an offline phrase table. No cloud API
  is ever required, and failures produce a clear 422 with install instructions.
- **Everything external is injectable.** `createServer({store, transcribeImpl,
  translateImpl})`, `transcribe({run, which})`, `translateCues({fetchImpl})` —
  the whole test suite runs offline with fakes, no binary or endpoint needed.
- **Zero dependencies.** Node built-ins only (`http`, `fs`, `child_process`,
  `crypto`); the frontend uses vendored Bulma CSS (`public/vendor/`) shipped
  under its MIT licence, so there is no build step and no npm install.
- **One canonical cue shape.** Whisper output, parsed SRT/VTT, and editor edits
  all converge on `{start, end, text}` in seconds; format specifics live only in
  the parse/serialise functions.
- **Cues are pure data.** Timing ops (`shift`, `uniform`, `split`, `merge`,
  `validateCues`) are pure functions over arrays — trivially unit-testable and
  reused by both the API and the editor.
- **Fail-soft persistence.** Corrupt JSON resets to empty state; audio uploads
  are written to a temp dir that is always removed (`finally`).

## Testing strategy

`npm test` → `node --test test/*.test.js` (**47 tests**), no dependencies and
**no network**: the Whisper adapter is driven by a fake `run`/`which`, the
translation module by a fake `fetchImpl`, and API tests bind an ephemeral port
with an injected temp-file store.

- `test/subtitles.test.js` — SRT/VTT parsing, serialisation round-trips, shift/
  split/merge/uniform ops, validation.
- `test/transcribe.test.js` — binary probing order, per-flavour argv, both JSON
  output formats parsed into cues, error when no binary exists.
- `test/store.test.js` — CRUD + persistence across a simulated restart.
- `test/server.test.js` — HTTP round-trips incl. 400/404/422 paths.
- `test/e2e.mjs` — optional CDP-driven click-through of the real UI
  (`node test/e2e.mjs`, requires a running server and Chrome for Testing);
  outside `npm test` by design.

The Contributing section requires the suite to stay green and network-free.