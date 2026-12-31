// Hook Ask CGC — orkiestracja stanu (E2; plan cgc-web/docs/ai-native-ui-plan.md §3.2):
// wszystko, co nie jest renderowaniem, siedzi tutaj; komponenty dostają dane przez propsy.
// Stan wątku żyje w czystym reducerze @comtegra/docs-chat-client (conversation) (kontrakt współdzielony z cgc-web),
// transport (POST → SSE v2 → zdarzenia) w czystym @comtegra/docs-chat-client (transport); hook dokłada jeden
// AbortController na żądanie (Stop / timeout nieaktywności 30 s zerowany każdym chunkiem)
// i bramkę „bieżące żądanie" (spóźnione kontynuacje po Stop nic nie wstrzykną).
// `ask` ma STABILNĄ tożsamość (prompt/scope przez refy) — handlery dla React.memo w widoku.
//
// Persystencja: od 1b panel żyje przez całą nawigację (wrap Root), więc wystarczy
// sessionStorage (przeżycie przeładowania i remontu na /search); modułowa migawka z czasów
// montażu per strona została usunięta. Utrwalamy tylko zakończone tury i bez `reasoning`.
import { useCallback, useEffect, useRef, useState } from "react";
import useIsBrowser from "@docusaurus/useIsBrowser";

import { DocsChatRequestError, SITE_TOKEN_HEADER, streamDocsChat } from "@comtegra/docs-chat-client";
import { initialThreadState, reduceThread, threadSelectors } from "@comtegra/docs-chat-client";
import { createFrameBuffer } from "./lib/frameBuffer.mjs";
import { normalizePanelMode, normalizeScope } from "./lib/preferences.mjs";
import { createTurnTimers } from "./lib/turnTimers.mjs";
import { isValidClientId } from "@comtegra/docs-chat-client";

// Klucze sessionStorage per tenant przychodzą z lifecycle'u theme'u (options.storageKeys:
// { snapshot, clientId }) — ten sam snapshot czyta skrypt pre-hydracji (injectHtmlTags).
export const REQUEST_TIMEOUT_MS = 30000;
// twardy sufit całej tury: backend strumieniujący bez końca nie może trzymać karty w nieskończoność
export const TURN_TIMEOUT_MS = 300_000;
const STATUS_PROBE_TIMEOUT_MS = 3000;
// tekst odpowiedzi odświeża się co tyle, a nie co ramkę strumienia
const TEXT_WINDOW_MS = 80;

function loadStoredChatState(key) {
  if (typeof window === "undefined" || !key) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function writePersistedChatState(key, snapshot) {
  if (typeof window === "undefined" || !key) {
    return;
  }
  try {
    window.sessionStorage.setItem(key, JSON.stringify(snapshot));
  } catch (error) {
    // storage niedostępny / pełny — stan żyje w React do końca sesji SPA
  }
}

function clearPersistedChatState(key) {
  if (typeof window === "undefined" || !key) {
    return;
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch (error) {
    // nic do zrobienia — następny zapis nadpisze
  }
}

/** id wdrożenia utrwalone przez skrypt pre-hydracji (parametr URL, np. ?r=…) — atrybucja, nie auth */
function readClientId(key) {
  if (typeof window === "undefined" || !key) {
    return null;
  }
  try {
    const value = window.sessionStorage.getItem(key);
    if (value && isValidClientId(value)) return value;
    // stara/obca wartość (migawka z 0.1.0, inny skrypt same-origin) — backend by ją odrzucał
    // przy KAŻDYM pytaniu bez drogi wyjścia w UI; lepiej zgubić atrybucję
    if (value) window.sessionStorage.removeItem(key);
    return null;
  } catch (error) {
    return null;
  }
}

/**
 * @param {{ apiUrl: string, feedbackUrl?: string, statusUrl?: string|null, locale: string, page: { permalink: string }, storageKeys?: { snapshot: string, clientId: string }, siteToken?: string|null }} options
 *   `siteToken` — token strony tenanta niepublicznego (nagłówek X-Site-Token w czacie i feedbacku)
 */
export default function useDocsChat({ apiUrl, feedbackUrl, statusUrl, locale, page, storageKeys, siteToken = null }) {
  const snapshotKey = storageKeys?.snapshot;
  const clientIdKey = storageKeys?.clientId;
  // nagłówki auth dla czatu i feedbacku; sonda /status jest publiczna (bez tokena, bez preflightu)
  const authHeaders = siteToken ? { [SITE_TOKEN_HEADER]: siteToken } : {};
  // pagehide może nadejść między odebraniem ramki a renderem Reacta.
  // Aktualizujemy migawkę synchronicznie, także dla pierwszej ramki i zdarzenia done.
  const threadRef = useRef(initialThreadState);
  // Przy odmontowaniu zapisujemy też Stop/done sprzed renderu, ale nie nadpisujemy
  // migawki podczas odtwarzania rozmowy (podwójny montaż w StrictMode).
  const hasAskedRef = useRef(false);
  const [thread, setThread] = useState(initialThreadState);
  const dispatch = useCallback((event) => {
    threadRef.current = reduceThread(threadRef.current, event);
    setThread(threadRef.current);
  }, []);
  // SSR i pierwszy render klienta zawsze z domyślnymi wartościami (brak niezgodności hydratacji);
  // odtworzenie z sessionStorage w efekcie po montażu
  const [prompt, setPrompt] = useState("");
  const [scope, setScope] = useState("all");
  // tryb panelu synchronicznie z migawki przy remoncie po stronie klienta (docs ↔ /search):
  // useIsBrowser jest false podczas hydratacji (zgodność z SSR), true przy późniejszych montażach
  const isBrowser = useIsBrowser();
  const [panelMode, setPanelMode] = useState(() => (isBrowser ? normalizePanelMode(loadStoredChatState(snapshotKey)?.panelMode) : "collapsed"));
  const controllerRef = useRef(null);
  const restoredRef = useRef(false);
  // po odtworzeniu z sessionStorage — dopiero wtedy wolno nadpisywać migawkę
  const [hydrated, setHydrated] = useState(false);
  // bieżące wartości dla stabilnego `ask` (bez zależności od prompt/scope)
  const promptRef = useRef(prompt);
  promptRef.current = prompt;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const panelModeRef = useRef(panelMode);
  panelModeRef.current = panelMode;

  const loading = threadSelectors.loading(thread);

  // timery bieżącej tury (nieaktywność + całkowity) — lib/turnTimers.mjs; ref trzyma instancję
  const timersRef = useRef(null);
  const clearTimer = () => {
    timersRef.current?.clear();
    timersRef.current = null;
  };
  // tekst bieżącej tury czekający na wysłanie do reducera — lib/frameBuffer.mjs
  const framesRef = useRef(null);

  // odtworzenie z sessionStorage (raz, po montażu — przeładowanie strony lub remont na /search)
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    const stored = loadStoredChatState(snapshotKey);
    if (stored) {
      if (stored.panelMode) setPanelMode(normalizePanelMode(stored.panelMode));
      if (stored.scope) setScope(normalizeScope(stored.scope));
      if (typeof stored.prompt === "string") setPrompt(stored.prompt);
      if (Array.isArray(stored.turns) && stored.turns.length > 0) {
        dispatch({ type: "restore", turns: stored.turns }); // reducer waliduje kształt (isRestorableTurn)
      }
    }
    // ZAWSZE — także bez migawki (świeża sesja musi zacząć zapisywać; runda weryfikacyjna E2)
    setHydrated(true);
  }, []);

  // panel/zakres/szkic zmieniają się rzadko — utrwalamy od razu (panel przeżywa nawigację
  // także w trakcie streamu); wątek tylko po zakończeniu tury (nie serializujemy per token).
  // Nigdy przed odtworzeniem (domyślny stan nadpisałby migawkę).
  useEffect(() => {
    if (!hydrated) return;
    writePersistedChatState(snapshotKey, { panelMode, scope, prompt, turns: threadSelectors.persistable(thread) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, panelMode, scope, prompt]);
  useEffect(() => {
    if (!hydrated || loading) return;
    writePersistedChatState(snapshotKey, { panelMode, scope, prompt, turns: threadSelectors.persistable(thread) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, thread, loading]);

  // Przeładowanie strony nie musi odmontować Reacta. Przy pagehide strona może też
  // trafić do bfcache i wrócić, więc zatrzymujemy tylko kopię, nie strumień ani bufor.
  useEffect(() => {
    const saveSnapshot = () => {
      if (!threadRef.current.turns.length) return;
      const unsent = framesRef.current?.peek();
      const current = unsent ? reduceThread(threadRef.current, unsent) : threadRef.current;
      const snapshot = threadSelectors.loading(current)
        ? reduceThread(current, { type: "abort", reason: "stopped", at: Date.now() })
        : current;
      writePersistedChatState(snapshotKey, {
        panelMode: panelModeRef.current,
        scope: scopeRef.current,
        prompt: promptRef.current,
        turns: threadSelectors.persistable(snapshot),
      });
    };
    window.addEventListener("pagehide", saveSnapshot);
    return () => {
      window.removeEventListener("pagehide", saveSnapshot);
      if (hasAskedRef.current) saveSnapshot();
      clearTimer();
      controllerRef.current?.abort();
      controllerRef.current = null;
      framesRef.current?.take();
    };
  }, []);

  const stop = useCallback(() => {
    if (!controllerRef.current) return;
    framesRef.current?.flush();
    controllerRef.current.abort();
    controllerRef.current = null;
    clearTimer();
    dispatch({ type: "abort", reason: "stopped", at: Date.now() });
  }, []);

  // Sonda dostępności: przy pierwszym otwarciu panelu GET /status z krótkim timeoutem.
  // Sieci z allowlistą (on-prem) tną ruch do API — zamiast wiecznego spinnera użytkownik dostaje
  // komunikat z adresem do odblokowania. Jedna sonda per mount (Root nie remontuje się
  // przy nawigacji); udany strumień odpowiedzi zdejmuje komunikat (wolny cold-start ≠ brak dostępu).
  const [backendStatus, setBackendStatus] = useState("unknown");
  const probedRef = useRef(false);
  const isPanelOpen = panelMode !== "collapsed";
  useEffect(() => {
    if (!statusUrl || !isPanelOpen || probedRef.current) return;
    probedRef.current = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), STATUS_PROBE_TIMEOUT_MS);
    fetch(statusUrl, { signal: controller.signal })
      .then((response) => setBackendStatus(response.ok ? "ok" : "unreachable"))
      .catch(() => setBackendStatus("unreachable"))
      .finally(() => clearTimeout(timer));
  }, [statusUrl, isPanelOpen]);

  /**
   * @param {"page"|"all"} [nextScope]     domyślnie bieżący zakres
   * @param {string} [promptOverride]      domyślnie szkic z composera (i tylko wtedy jest czyszczony)
   */
  const ask = useCallback(
    async (nextScope, promptOverride) => {
      const fromComposer = promptOverride === undefined;
      const trimmedPrompt = String(fromComposer ? promptRef.current : promptOverride ?? "").trim();
      const targetScope = nextScope ?? scopeRef.current;
      if (!trimmedPrompt || controllerRef.current) {
        return;
      }
      // zakres żądania ≠ preferencja: `ask` nie zapisuje `scope` (poza docs pytanie idzie z „all",
      // a preferencja „ta strona" ma przetrwać) — zmienia ją tylko użytkownik (ScopeSwitch, retry-all)
      if (fromComposer) {
        promptRef.current = "";
        setPrompt("");
      }

      const controller = new AbortController();
      controllerRef.current = controller;
      const { signal } = controller;

      // zdarzenia TEGO pytania przez `emit`: po Stop/timeout spóźnione kontynuacje nie mogą już
      // nic wstrzyknąć (kontrakt hooka jak w cgc-web useCgcChat)
      const isCurrent = () => controllerRef.current === controller;
      const frames = createFrameBuffer({ windowMs: TEXT_WINDOW_MS, onEvent: dispatch });
      framesRef.current = frames;
      const emit = (event) => {
        if (isCurrent()) frames.push(event);
      };

      // timeout nieaktywności (zerowany każdym chunkiem) + twardy limit całej tury → abort + notice "timeout"
      clearTimer();
      const timers = createTurnTimers({
        inactivityMs: REQUEST_TIMEOUT_MS,
        turnMs: TURN_TIMEOUT_MS,
        onTimeout: () => {
          if (controllerRef.current !== controller) return;
          frames.flush();
          controllerRef.current = null;
          controller.abort();
          dispatch({ type: "abort", reason: "timeout", at: Date.now() });
        },
      });
      timersRef.current = timers;
      const armTimeout = () => {
        if (!isCurrent()) return;
        timers.activity();
      };

      const startedAt = Date.now();
      hasAskedRef.current = true;
      dispatch({ type: "start", id: `turn-${startedAt}`, prompt: trimmedPrompt, scope: targetScope, at: startedAt });
      timers.start();

      try {
        const client = readClientId(clientIdKey);
        await streamDocsChat({
          apiUrl,
          body: { prompt: trimmedPrompt, locale, scope: targetScope, ...(page ? { page } : {}), ...(client ? { client } : {}) },
          signal,
          onEvent: emit,
          onActivity: armTimeout,
          headers: authHeaders,
        });
        if (isCurrent()) setBackendStatus("ok"); // udany strumień = API osiągalne (sonda mogła spaść na cold-starcie)
      } catch (error) {
        if (signal.aborted) {
          // Stop / timeout — reducer dostał już `abort`
          return;
        }
        console.error("Docs chat error:", error);
        // 401/403 = brak/zły token strony (build bez EDORADCA_SITE_TOKEN, token zrotowany) — osobny
        // komunikat, żeby administrator nie szukał awarii modelu
        const unauthorized = error instanceof DocsChatRequestError && (error.status === 401 || error.status === 403);
        emit({ type: "error", code: unauthorized ? "unauthorized" : "llm_error", at: Date.now() });
      } finally {
        // timer tylko dla bieżącego żądania — nowszego nie wolno rozbroić
        if (controllerRef.current === controller) {
          clearTimer();
          frames.flush(); // tekst przysłany po `done` czekałby na okno i trafił do następnego pytania
          controllerRef.current = null;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apiUrl, locale, page, clientIdKey, siteToken]
  );

  // Feedback (kciuk w górę / w dół) → cgc-web /api/chat/feedback po `traceId` z ramki `done`.
  // Stan per traceId (nie w przypiętym reducerze — to nie stan rozmowy): {value, pending, stored}.
  const [feedbackByTrace, setFeedbackByTrace] = useState({});
  const sendFeedback = useCallback(
    async (traceId, value) => {
      if (!feedbackUrl || !traceId || (value !== 1 && value !== -1)) return;
      setFeedbackByTrace((current) => ({ ...current, [traceId]: { value, pending: true, stored: null } }));
      try {
        const response = await fetch(feedbackUrl, {
          method: "POST",
          headers: { ...authHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ traceId, value }),
        });
        const payload = response.ok ? await response.json().catch(() => ({})) : {};
        setFeedbackByTrace((current) => ({
          ...current,
          [traceId]: { value, pending: false, stored: response.ok ? Boolean(payload.stored) : false },
        }));
      } catch (error) {
        console.error("Docs chat feedback error:", error);
        setFeedbackByTrace((current) => ({ ...current, [traceId]: { value, pending: false, stored: false } }));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [feedbackUrl, siteToken]
  );

  const clearConversation = useCallback(() => {
    if (controllerRef.current) {
      stop();
    }
    hasAskedRef.current = false;
    dispatch({ type: "clear" });
    setPrompt("");
    clearPersistedChatState(snapshotKey);
  }, [stop]);

  return {
    turns: thread.turns,
    loading,
    backendStatus,
    prompt,
    setPrompt,
    scope,
    setScope,
    panelMode,
    hydrated,
    setPanelMode,
    ask,
    stop,
    clearConversation,
    feedbackByTrace,
    sendFeedback,
  };
}
