// Odpowiedź asystenta jednej tury — wzorzec BUI „Streaming Text" (plan §7): markdown przez
// react-markdown (jak dotąd), karetka ::after podczas strumienia, cytowania `[n]` jako chipy
// (annotateCitations → link `#docs-chat-source-n` → override `a` → chip do karty źródła tej
// tury), bloki kodu przez @theme/CodeBlock. Niedomknięty fence w strumieniu domyka sam
// micromark (CommonMark: fence bez zamknięcia trwa do końca dokumentu) — bez własnego skanera.
// Akcje po zakończeniu: kopiuj, zapytaj ponownie, kciuki (tylko z traceId).
// React.memo + useDeferredValue: tura zakończona nie rerenderuje się, gdy strumieniuje
// następna; propsy to prymitywy/stabilne obiekty (kontener daje handlery z useCallback).
// Sam markdown dochodzi po otwarciu panelu (../answerParts.js): do tego czasu kropki, a gdy pobranie
// się nie uda — ta sama odpowiedź zwykłym tekstem. Akcje i komunikaty błędów działają zawsze.
import React, { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";

import styles from "./styles.module.css";
import { isPending } from "../lib/lazyModule.mjs";
import { sanitizeMarkdownHref } from "@comtegra/docs-chat-client";
import { CopyIcon, CheckIcon, RetryIcon, ThumbUpIcon, ThumbDownIcon } from "../icons";

export { sanitizeMarkdownHref };

const COPIED_RESET_MS = 1500;

/** kropki oczekiwania: na pierwszy token albo na kod, który pokaże odpowiedź */
export function AnswerDots() {
  return (
    <span className={styles.dots} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

// notice z reducera (kontrakt §4.2) → tekst dla użytkownika (no_context zależy od zakresu)
export function errorMessageFor(copy, notice, scope = "all") {
  if (!notice) return null;
  if (notice === "rate_limited") return copy.rateLimited;
  if (notice === "unauthorized") return copy.unauthorized;
  if (notice === "no_context") return scope === "page" ? copy.noContext : copy.noContextAll;
  if (notice === "timeout") return copy.timeoutError;
  // kontrakt: unsafe/pricing kończą turę statusem done (to nie błędy) — treść z backendu
  // renderuje się normalnie, bez czerwonej ramki role=alert
  if (notice === "unsafe" || notice === "pricing") return null;
  return copy.genericError;
}

/**
 * @param {{
 *   turnId: string,
 *   turn: import("@comtegra/docs-chat-client/src/conversation.mjs").ConversationState,
 *   prompt: string,
 *   scope: "page"|"all",
 *   isLast: boolean,
 *   loading: boolean,
 *   copy: any,
 *   feedback: { value: 1|-1, pending: boolean, stored: boolean|null } | undefined,
 *   onFeedback: (traceId: string, value: 1|-1) => void,
 *   onRetry: (scope: "page"|"all", prompt: string) => void,
 *   externalLinks?: "allow"|"text",
 *   parts: import("../lib/lazyModule.mjs").LazyModuleState<typeof import("../answerParts")>,
 * }} props
 */
function StreamingAnswer({ turnId, turn, prompt, scope, isLast, loading, copy, feedback, onFeedback, onRetry, externalLinks = "allow", parts }) {
  const errorMessage = errorMessageFor(copy, turn.notice, scope);
  const hasReasoning = Boolean(turn.reasoning && turn.reasoning.trim());
  const isRunning = turn.status === "running";
  // źródła/kroki przyszły, ale ani reasoning, ani treść jeszcze nie — czekamy na pierwszy token
  // (reasoning pokazuje ślad pracy; gdy jego kodu nie ma, zostają kropki)
  const isAwaiting = isRunning && isLast && !(hasReasoning && parts.module) && !turn.answer && !errorMessage;
  const sources = turn.sources || [];

  // useDeferredValue: przy szybkim strumieniu React może pominąć pośrednie renderowania markdownu
  const answer = useDeferredValue(turn.answer);
  const MarkdownAnswer = parts.module?.MarkdownAnswer;
  const streaming = isRunning && isLast;
  const isGrowing = isRunning || answer !== turn.answer; // odroczony tekst może dojść już po końcu tury

  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef(null);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);
  const copyAnswer = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(turn.answer);
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), COPIED_RESET_MS);
    } catch (error) {
      // brak uprawnień / niebezpieczny kontekst — bez potwierdzenia, bez wyjątku w UI
    }
  }, [turn.answer]);

  const finished = !isRunning && turn.status !== "idle";
  const showActions = finished && (Boolean(turn.answer) || Boolean(errorMessage));
  const canFeedback = Boolean(turn.traceId) && Boolean(turn.answer);
  const feedbackNote = feedback && !feedback.pending
    ? feedback.stored ? copy.feedbackThanks : feedback.stored === false ? copy.feedbackNotStored : null
    : null;

  return (
    <>
      {(isAwaiting || (turn.answer && isPending(parts))) && <AnswerDots />}
      {answer && MarkdownAnswer && (
        <MarkdownAnswer answer={answer} sources={sources} turnId={turnId} copy={copy} streaming={streaming} growing={isGrowing} externalLinks={externalLinks} />
      )}
      {answer && !MarkdownAnswer && !isPending(parts) && (
        <div className={`${styles.answer} ${styles.plain} ${streaming ? styles.streaming : ""}`}>
          <p>{answer}</p>
        </div>
      )}
      {turn.status === "stopped" && !turn.notice && <span className={styles.stoppedTag}>{copy.stopped}</span>}
      {errorMessage && (
        <div className={styles.error} role="alert">
          <p>{errorMessage}</p>
          {turn.notice === "no_context" && scope === "page" && (
            <button type="button" onClick={() => onRetry("all", prompt)}>
              {copy.retryAll}
            </button>
          )}
        </div>
      )}
      {showActions && (
        <div className={styles.actions}>
          {turn.answer && (
            <button type="button" className={styles.actionButton} onClick={copyAnswer} aria-label={copied ? copy.copied : copy.copyAnswer} title={copy.copyAnswer}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              <span>{copied ? copy.copied : copy.copyAnswer}</span>
            </button>
          )}
          <button
            type="button"
            className={styles.actionButton}
            onClick={() => { if (!loading) onRetry(scope, prompt); }}
            aria-disabled={loading || undefined}
            aria-label={copy.retry}
            title={copy.retry}
          >
            <RetryIcon />
            <span>{copy.retry}</span>
          </button>
          {canFeedback && (
            <>
              <span className={styles.actionsSpacer} />
              <button
                type="button"
                className={styles.actionButton}
                aria-label={copy.thumbsUp}
                title={copy.thumbsUp}
                aria-pressed={feedback?.value === 1}
                aria-disabled={Boolean(feedback?.pending) || undefined}
                onClick={() => { if (!feedback?.pending) onFeedback(/** @type {string} */ (turn.traceId), 1); }}
              >
                <ThumbUpIcon />
              </button>
              <button
                type="button"
                className={styles.actionButton}
                aria-label={copy.thumbsDown}
                title={copy.thumbsDown}
                aria-pressed={feedback?.value === -1}
                aria-disabled={Boolean(feedback?.pending) || undefined}
                onClick={() => { if (!feedback?.pending) onFeedback(/** @type {string} */ (turn.traceId), -1); }}
              >
                <ThumbDownIcon />
              </button>
              {feedbackNote && (
                <span className={styles.feedbackNote} role="status">
                  {feedbackNote}
                </span>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

export default React.memo(StreamingAnswer);
