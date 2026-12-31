// @ts-check
// Cytowania `[n]` w odpowiedzi modelu (schemas/): numer = indeks źródła + 1. Parser dzieli
// tekst na segmenty tekstowe i cytowania — TYLKO poza inline code i fence'ami, i tylko
// 1 ≤ n ≤ sourceCount (inne `[7]`, `arr[0]`, `[1]: http…` zostają tekstem). Cytowania są
// ozdobą, nie nośnikiem: gdy model nie cytuje, odpowiedź renderuje się bez zmian.

/** @typedef {{ type: "text", value: string } | { type: "cite", n: number }} CitationSegment */

const CITE = /\[(\d{1,3})\]/g;

/**
 * Zwraca maskę pozycji, które są wewnątrz kodu (inline `…` lub fence'a) — cytowania tam nie
 * są parsowane. Fence: dowolne wcięcie (lista `10.`, zagnieżdżony punkt) i prefiks cytatu `> `
 * (CommonMark dopuszcza; LLM-y tak piszą) — nie tylko 0–3 spacje.
 * @param {string} text
 */
function codeMask(text) {
  const mask = new Uint8Array(text.length);
  let i = 0;
  /** @type {{ char: string, len: number } | null} */
  let inFence = null;
  const lines = text.split("\n");
  for (const line of lines) {
    const start = i;
    const end = i + line.length;
    const fenceMatch = /^[ \t]*(?:>[ \t]*)*(`{3,}|~{3,})/.exec(line);
    if (inFence) {
      mask.fill(1, start, end + 1);
      if (fenceMatch && fenceMatch[1][0] === inFence.char && fenceMatch[1].length >= inFence.len) {
        inFence = null;
      }
    } else if (fenceMatch) {
      inFence = { char: fenceMatch[1][0], len: fenceMatch[1].length };
      mask.fill(1, start, end + 1);
    } else {
      // inline code spans
      const spanRe = /`+[^`]*`+/g;
      let m;
      while ((m = spanRe.exec(line))) {
        mask.fill(1, start + m.index, start + m.index + m[0].length);
      }
    }
    i = end + 1;
  }
  return mask;
}

/**
 * Dopasowania przychodzą od lewej do prawej. Czytamy każdy znak prefiksu tylko raz,
 * żeby długa linia z wieloma [n] nie wymagała ponownego skanowania od początku.
 * @param {string} text
 */
function createCitationContext(text) {
  let cursor = 0;
  let depth = 0;
  let inDestination = false;
  let inUrl = false;
  let tokenStart = 0;

  /**
   * @param {number} index     początek dopasowania `[n]`
   * @param {number} matchEnd  koniec dopasowania
   */
  return function isUnsafeCitationContext(index, matchEnd) {
    for (; cursor < index; cursor++) {
      const ch = text[cursor];
      if (ch === "\n") {
        depth = 0;
        inDestination = false;
      } else if (ch === "[") depth++;
      else if (ch === "]" && depth > 0) depth--;
      else if (ch === "(" && text[cursor - 1] === "]") inDestination = true;
      else if (ch === ")") inDestination = false;

      // URL pisany wprost: dowolne :// w słowie albo www. na jego początku.
      if (/\s/.test(ch)) {
        tokenStart = cursor + 1;
        inUrl = false;
      } else if (ch === ":" && text.startsWith("://", cursor)) {
        inUrl = true;
      }
    }
    if (depth > 0 || inDestination || inUrl || /^www\./i.test(text.slice(tokenStart, tokenStart + 4))) return true;

    const next = text[matchEnd];
    if (next === ":" || next === "(") return true;
    // [1][2] to sąsiednie cytowania, [1][ref] i [tekst][1] to referencje.
    if (next === "[" && !/^\[\d{1,3}\]/.test(text.slice(matchEnd, matchEnd + 5))) return true;
    return text[index - 1] === "]" && !/\[\d{1,3}\]$/.test(text.slice(Math.max(0, index - 5), index));
  };
}

/**
 * @param {string} text
 * @param {number} sourceCount
 * @returns {CitationSegment[]}
 */
export function parseCitations(text, sourceCount) {
  if (typeof text !== "string" || !text) {
    return [];
  }
  const max = Number.isInteger(sourceCount) ? sourceCount : 0;
  if (max <= 0 || !text.includes("[")) {
    return [{ type: "text", value: text }];
  }
  const mask = codeMask(text);
  const isUnsafeCitationContext = createCitationContext(text);
  /** @type {CitationSegment[]} */
  const out = [];
  let last = 0;
  CITE.lastIndex = 0;
  let m;
  while ((m = CITE.exec(text))) {
    const n = Number(m[1]);
    const matchEnd = m.index + m[0].length;
    if (mask[m.index] || n < 1 || n > max || isUnsafeCitationContext(m.index, matchEnd)) {
      continue;
    }
    if (m.index > last) {
      out.push({ type: "text", value: text.slice(last, m.index) });
    }
    out.push({ type: "cite", n });
    last = matchEnd;
  }
  if (last < text.length) {
    out.push({ type: "text", value: text.slice(last) });
  }
  return out;
}

/**
 * Numery źródeł zacytowanych w tekście (unikalne, w kolejności pierwszego wystąpienia).
 * @param {string} text
 * @param {number} sourceCount
 */
export function citedSourceNumbers(text, sourceCount) {
  const seen = new Set();
  for (const seg of parseCitations(text, sourceCount)) {
    if (seg.type === "cite") seen.add(seg.n);
  }
  return [...seen];
}

export const CITATION_HREF_PREFIX = "#docs-chat-source-";

/**
 * Zamienia poprawne cytowania `[n]` (poza kodem, w zakresie) na linki markdown
 * `[n](#docs-chat-source-n)`, żeby ISTNIEJĄCY pipeline react-markdown (override `a`,
 * sanitizeMarkdownHref przepuszcza `#`) wyrenderował je jako chipy — bez nowego parsera
 * w drzewie renderowania. Numer w nawiasie zostaje tekstem linku.
 * @param {string} text
 * @param {number} sourceCount
 */
export function annotateCitations(text, sourceCount) {
  return parseCitations(text, sourceCount)
    .map((seg) => (seg.type === "cite" ? `[${seg.n}](${CITATION_HREF_PREFIX}${seg.n})` : seg.value))
    .join("");
}

/**
 * Numer źródła z href linku cytowania albo null.
 * @param {unknown} href
 */
export function citationNumberFromHref(href) {
  if (typeof href !== "string" || !href.startsWith(CITATION_HREF_PREFIX)) return null;
  const n = Number(href.slice(CITATION_HREF_PREFIX.length));
  return Number.isInteger(n) && n >= 1 ? n : null;
}

/**
 * id elementu karty źródła `n` tury `turnId` — ContextCards nadaje, chip cytowania celuje.
 * @param {string} turnId
 * @param {number} n
 */
export function sourceCardId(turnId, n) {
  return `docs-chat-source-${turnId}-${n}`;
}
