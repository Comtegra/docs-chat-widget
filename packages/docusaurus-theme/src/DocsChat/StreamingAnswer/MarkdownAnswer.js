// Markdown odpowiedzi: react-markdown + remark-gfm + bloki kodu. Osobny plik, bo pobiera się dopiero
// po otwarciu panelu (../answerParts.js).
import React, { useMemo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import styles from "./styles.module.css";
import CodeBlock from "./CodeBlock";
import { splitBlocks } from "../lib/markdownBlocks.mjs";
import { annotateCitations, citationNumberFromHref, sanitizeMarkdownHref, sourceCardId } from "@comtegra/docs-chat-client";

const MARKDOWN_PLUGINS = [remarkGfm];

/**
 * Overrides react-markdown dla jednej tury (cytowania potrzebują `turnId` i listy źródeł).
 * @param {{ turnId: string, sources: Array<{ title: string }>, copy: any }} ctx
 */
export function buildMarkdownComponents({ turnId, sources, copy, settled = true, externalLinks = "allow" }) {
  const focusCard = (n) => (event) => {
    const card = typeof document !== "undefined" ? document.getElementById(sourceCardId(turnId, n)) : null;
    if (!card) return; // brak karty (np. źródła jeszcze nie przyszły) → zwykła nawigacja hash
    event.preventDefault();
    card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    card.focus({ preventScroll: true });
  };

  return {
    a({ href, children, node, ...props }) {
      const n = citationNumberFromHref(href);
      if (n && sources && n <= sources.length) {
        const title = sources[n - 1]?.title || "";
        return (
          <a
            href={`#${sourceCardId(turnId, n)}`}
            className={styles.cite}
            aria-label={`${copy.citation.replace("{n}", String(n))}${title ? `: ${title}` : ""}`}
            title={title || undefined}
            onClick={focusCard(n)}
          >
            {n}
          </a>
        );
      }

      const safeHref = sanitizeMarkdownHref(href);
      if (!safeHref) {
        return <span {...props}>{children}</span>;
      }
      const isExternal = /^https?:\/\//i.test(safeHref) || /^mailto:/i.test(safeHref);
      if (isExternal && externalLinks === "text") {
        // polityka "text": link spoza strony jako tekst z widocznym celem — treść indeksu (indirect
        // prompt injection) nie może podsunąć klikalnego phishingu; użytkownik widzi dokąd prowadził
        let target = safeHref;
        try {
          target = /^mailto:/i.test(safeHref) ? safeHref : new URL(safeHref).host;
        } catch {
          // zostaje pełny href
        }
        return (
          <span {...props}>
            {children} <span>({target})</span>
          </span>
        );
      }
      return (
        <a href={safeHref} target={isExternal ? "_blank" : undefined} rel={isExternal ? "noreferrer" : undefined} {...props}>
          {children}
        </a>
      );
    },
    pre({ children }) {
      return <CodeBlock proposalLabel={copy.startingProposal} settled={settled}>{children}</CodeBlock>;
    },
    // obrazki z odpowiedzi modelu: tylko alt jako tekst (żaden zdalny host nie dostaje żądania)
    img({ alt }) {
      return alt ? <span>{alt}</span> : null;
    },
    table({ children }) {
      return (
        <div className={styles.tableScroll}>
          <table>{children}</table>
        </div>
      );
    },
  };
}

// memo: w strumieniu zmienia się tekst tylko ostatniego bloku, więc tylko on jest parsowany od nowa
const MarkdownBlock = React.memo(function MarkdownBlock({ text, components, remarkRehypeOptions }) {
  return (
    <Markdown remarkPlugins={MARKDOWN_PLUGINS} remarkRehypeOptions={remarkRehypeOptions} components={components} urlTransform={sanitizeMarkdownHref}>
      {text}
    </Markdown>
  );
});

/**
 * @param {{
 *   answer: string, sources: Array<{ title: string }>, turnId: string, copy: any,
 *   streaming?: boolean, growing?: boolean, externalLinks?: "allow"|"text",
 * }} props  growing — ostatni blok odpowiedzi może jeszcze urosnąć
 */
function MarkdownAnswer({ answer, sources, turnId, copy, streaming = false, growing = false, externalLinks = "allow" }) {
  // `settled` (blok już nie rośnie) → CodeBlock montuje blok motywu na nowo, żeby jego przycisk zawijania
  // zmierzył pełną szerokość kodu (motyw mierzy tylko przy montażu i resize okna); w strumieniu rośnie
  // tylko ostatni blok odpowiedzi, więc wcześniejsze są gotowe od razu, a koniec tury ich nie rusza
  const [components, liveComponents] = useMemo(
    () => [true, false].map((settled) => buildMarkdownComponents({ turnId, sources, copy, settled, externalLinks })),
    [turnId, sources, copy, externalLinks]
  );
  const content = useMemo(() => annotateCitations(answer, sources.length), [answer, sources.length]);
  // przypisy GFM: unikalne id per tura (domyślne `user-content-fn-1` powtarzałoby się w wątku)
  const remarkRehypeOptions = useMemo(() => ({ clobberPrefix: `${turnId}-` }), [turnId]);
  if (!content || !content.trim()) {
    return null;
  }
  return (
    <div className={`${styles.answer} ${streaming ? styles.streaming : ""}`}>
      {splitBlocks(content).map((text, index, blocks) => (
        <React.Fragment key={index}>
          {index > 0 && "\n"}
          <MarkdownBlock
            text={text}
            components={growing && index === blocks.length - 1 ? liveComponents : components}
            remarkRehypeOptions={remarkRehypeOptions}
          />
        </React.Fragment>
      ))}
    </div>
  );
}

export default React.memo(MarkdownAnswer);
