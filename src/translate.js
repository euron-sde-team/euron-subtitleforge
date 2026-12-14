"use strict";

/**
 * Translation module.
 *
 * SubtitleForge is local-first: when SUBTITLEFORGE_TRANSLATE_URL is set it
 * POSTs {text, target} to a local LibreTranslate-compatible endpoint;
 * otherwise it falls back to a small built-in phrase table so the feature
 * is demoable offline. Cues keep their timings; only text is replaced.
 */

const DEFAULT_TARGET = "en";

// Minimal offline phrase table (demo fallback). Keys are lowercase source.
const PHRASES = {
  hello: { es: "hola", fr: "bonjour", de: "hallo", hi: "नमस्ते" },
  world: { es: "mundo", fr: "monde", de: "welt", hi: "दुनिया" },
  thanks: { es: "gracias", fr: "merci", de: "danke", hi: "धन्यवाद" },
  goodbye: { es: "adiós", fr: "au revoir", de: "auf wiedersehen", hi: "अलविदा" },
  yes: { es: "sí", fr: "oui", de: "ja", hi: "हाँ" },
  no: { es: "no", fr: "non", de: "nein", hi: "नहीं" },
  please: { es: "por favor", fr: "s'il vous plaît", de: "bitte", hi: "कृपया" },
  music: { es: "música", fr: "musique", de: "musik", hi: "संगीत" },
};

function translateWord(word, target) {
  const key = word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const row = PHRASES[key];
  return row && row[target] ? row[target] : null;
}

/** Offline fallback: translate known words, keep everything else. */
function offlineTranslate(text, target) {
  return String(text)
    .split(/(\s+)/)
    .map((tok) => {
      if (/^\s+$/.test(tok)) return tok;
      const t = translateWord(tok, target);
      return t || tok;
    })
    .join("");
}

/**
 * Translate cues into a target language.
 * @param {Array<{start:number,end:number,text:string}>} cues
 * @param {{target?: string, url?: string, fetchImpl?: Function}} [opts]
 * @returns {Promise<{cues: Array, mode: "local"|"offline"}>}
 */
async function translateCues(cues, opts = {}) {
  const target = opts.target || DEFAULT_TARGET;
  const url = opts.url || process.env.SUBTITLEFORGE_TRANSLATE_URL || "";
  const fetchImpl = opts.fetchImpl || globalThis.fetch;

  if (url && fetchImpl) {
    try {
      const out = [];
      for (const c of cues) {
        const res = await fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ q: c.text, source: "auto", target }),
        });
        if (!res.ok) throw new Error(`translate endpoint returned ${res.status}`);
        const data = await res.json();
        const translated = data.translatedText || data.detectedText || c.text;
        out.push({ ...c, text: translated });
      }
      return { cues: out, mode: "local" };
    } catch {
      // fall through to offline
    }
  }
  return { cues: cues.map((c) => ({ ...c, text: offlineTranslate(c.text, target) })), mode: "offline" };
}

module.exports = { translateCues, offlineTranslate, PHRASES, DEFAULT_TARGET };