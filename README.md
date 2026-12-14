# 🎬 SubtitleForge

**Subtitles from local Whisper, with translation and an editor to fix timings.**

[![built with euron code](https://img.shields.io/badge/built%20with-euron%20code-7c3aed)](https://euron.one/code-agent)

SubtitleForge runs entirely on your machine — **nothing is uploaded anywhere**.

- 🔮 **Transcribe** any audio or video file using your locally installed [Whisper](https://github.com/openai/whisper) (whisper.cpp, whisper-ctranslate2, or openai-whisper).
- 🌐 **Translate** cue texts to another language via a local LibreTranslate endpoint, or an offline phrase-table fallback.
- ✏️ **Edit timings** in a visual editor — shift, split, merge, re-time evenly, or edit individual cues.
- 📥 **Export** as SRT or VTT with a single click.
- 🌙 Dark theme, zero external JS dependencies.

## Quick start

```bash
node server.js
# → http://localhost:3710
```

The server stores projects as a JSON file (`subtitleforge-projects.json` in the working directory).

## Requirements

- **Node.js ≥ 18.17** (tested on 22)
- A locally installed Whisper CLI (one of):
  - **whisper.cpp** → `whisper-cli` on `$PATH`
  - **whisper-ctranslate2** → `whisper-ctranslate2` on `$PATH`
  - **openai-whisper** → `whisper` on `$PATH`
- Optionally: `ffmpeg` for best audio format compatibility.
- Translation: set `SUBTITLEFORGE_TRANSLATE_URL` to a LibreTranslate endpoint, or it falls back to an offline phrase table.

## API

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/languages` | Supported translation languages |
| `POST` | `/api/transcribe` | Transcribe a base64 audio file via local Whisper |
| `POST` | `/api/projects` | Create project from cues, SRT or VTT text |
| `GET` | `/api/projects` | List all projects |
| `GET` | `/api/projects/:id` | Get one project with cues |
| `PUT` | `/api/projects/:id` | Update title, cues, timings |
| `DELETE` | `/api/projects/:id` | Remove a project |
| `POST` | `/api/projects/:id/translate` | Translate cues to a target language |
| `GET` | `/api/projects/:id/export?format=srt\|vtt` | Download subtitle file |

## Tests

```bash
npm test               # 47 unit tests (node --test)
node sf-e2e.mjs        # CDP-driven E2E click-through (Chrome)
```

---

Built with [Euron Code](https://euron.one/code-agent).