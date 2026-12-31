// Hook z prawdziwym reducerem i transportem; atrapą jest tylko sieć i zegar.
import { afterEach, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { act } from "react";

import { renderHook } from "./helpers/renderHook.mjs";

// alias webpacka Docusaurusa — poza bundlerem trzeba go podstawić
const useIsBrowser = `data:text/javascript,${encodeURIComponent("export default () => true;")}`;
register(
  `data:text/javascript,${encodeURIComponent(
    `export const resolve = (name, context, next) => name === "@docusaurus/useIsBrowser" ? { url: ${JSON.stringify(useIsBrowser)}, shortCircuit: true } : next(name, context);`
  )}`
);
const { default: useDocsChat, TURN_TIMEOUT_MS } = await import("../src/DocsChat/useDocsChat.js");

const OPTIONS = { apiUrl: "/chat", locale: "pl", page: null, storageKeys: { snapshot: "s", clientId: "c" } };
const realFetch = globalThis.fetch;
/** wysłane pytania; `send` oddaje ramki tekstu, także po przerwaniu żądania */
let requests;

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  requests = [];
  globalThis.fetch = async () => {
    let controller;
    const body = new ReadableStream({ start: (c) => (controller = c) });
    const write = (event) => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
    requests.push({
      send: (...texts) => act(async () => texts.forEach((content) => write({ type: "content", content }))),
      done: () => act(async () => write({ type: "done" })),
      close: () => act(async () => controller.close()),
    });
    return { ok: true, body };
  };
});
afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = realFetch;
});

const tick = (ms) => act(async () => mock.timers.tick(ms));
const lastTurn = (result) => result.current.turns.at(-1).turn;

test("Stop zostawia cały odebrany tekst, a stare pytanie nic nie dopisuje do nowego", async () => {
  const { result, unmount } = await renderHook(useDocsChat, OPTIONS);
  await act(async () => void result.current.ask("all", "pierwsze"));
  await requests[0].send("a", "b", "c");
  await act(async () => result.current.stop());
  assert.equal(lastTurn(result).answer, "abc");
  assert.equal(lastTurn(result).status, "stopped");

  await act(async () => void result.current.ask("all", "drugie"));
  await requests[0].send("spóźniona", "ramka");
  await tick(1000);
  assert.equal(lastTurn(result).answer, "");
  await requests[1].send("d");
  assert.equal(lastTurn(result).answer, "d");
  assert.equal(result.current.turns[0].turn.answer, "abc");
  await unmount();
});

test("przekroczony czas i zerwany strumień zostawiają cały odebrany tekst", async () => {
  const { result, unmount } = await renderHook(useDocsChat, OPTIONS);
  await act(async () => void result.current.ask("all", "pierwsze"));
  await requests[0].send("a", "b");
  await requests[0].close(); // bez `done`
  assert.equal(lastTurn(result).answer, "ab");
  assert.equal(lastTurn(result).status, "error");

  await act(async () => void result.current.ask("all", "drugie"));
  for (let left = TURN_TIMEOUT_MS - 40; left > 0; left -= 20_000) {
    await tick(Math.min(left, 20_000)); // krócej niż limit nieaktywności
    await requests[1].send(".");
  }
  await requests[1].send("koniec"); // czeka na okno, gdy mija limit całej tury
  await tick(40);
  assert.equal(lastTurn(result).answer, `${".".repeat(15)}koniec`);
  assert.equal(lastTurn(result).notice, "timeout");
  await unmount();
});

test("tekst przysłany po `done` nie trafia do następnego pytania", async () => {
  const { result, unmount } = await renderHook(useDocsChat, OPTIONS);
  await act(async () => void result.current.ask("all", "pierwsze"));
  await requests[0].send("a");
  await requests[0].done();
  await requests[0].send("po końcu");
  await requests[0].close();
  await act(async () => void result.current.ask("all", "drugie"));
  await tick(1000);
  assert.deepEqual(result.current.turns.map(({ turn }) => turn.answer), ["a", ""]);
  await unmount();
});

test("odmontowanie zapisuje turę razem z tekstem, który czekał na odświeżenie", async () => {
  const { result, storage, unmount } = await renderHook(useDocsChat, OPTIONS);
  await act(async () => void result.current.ask("all", "pytanie"));
  await requests[0].send("a", "b", "c");
  await unmount();
  const [{ turn }] = JSON.parse(storage.get("s")).turns;
  assert.equal(turn.answer, "abc");
  assert.equal(turn.status, "stopped");
});

test("pagehide utrwala także bufor i nie gubi tekstu po powrocie z pamięci przeglądarki", async () => {
  const { result, storage, unmount } = await renderHook(useDocsChat, OPTIONS);
  await act(async () => void result.current.ask("page", "pytanie"));
  await requests[0].send("a", "b", "c");
  window.dispatchEvent(new Event("pagehide"));
  const [saved] = JSON.parse(storage.get("s")).turns;
  assert.equal(saved.prompt, "pytanie");
  assert.equal(saved.scope, "page");
  assert.equal(saved.turn.answer, "abc");
  assert.equal(saved.turn.status, "stopped");

  await requests[0].send("d");
  await requests[0].done();
  await requests[0].close();
  assert.equal(lastTurn(result).answer, "abcd");
  assert.equal(lastTurn(result).status, "done");
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(JSON.parse(storage.get("s")).turns[0].turn.status, "done");
  await unmount();
});

test("pagehide między wysłaniem pytania a renderem i po wyczyszczeniu rozmowy", async () => {
  const { result, storage, unmount } = await renderHook(useDocsChat, OPTIONS);
  await act(async () => result.current.setPrompt("wysłane"));
  await act(async () => {
    void result.current.ask("all");
    window.dispatchEvent(new Event("pagehide"));
    const { turns: [{ turn }], prompt } = JSON.parse(storage.get("s"));
    assert.equal(prompt, "");
    assert.equal(turn.prompt, "wysłane");
    assert.equal(turn.status, "stopped");
  });
  await act(async () => {
    result.current.clearConversation();
    window.dispatchEvent(new Event("pagehide"));
    assert.equal(storage.has("s"), false);
  });
  await unmount();
});

test("Stop + odmontowanie w tej samej kolejce", async () => {
  const { result, storage, unmount } = await renderHook(useDocsChat, OPTIONS);
  await act(async () => void result.current.ask("all", "pytanie"));
  await requests[0].send("a", "b", "c");
  await act(async () => {
    result.current.stop();
    await unmount();
  });
  const [last] = JSON.parse(storage.get("s")).turns;
  assert.equal(last?.turn?.answer, "abc");
  assert.equal(last?.turn?.status, "stopped");
});

test("odmontowanie tuż po done utrwala zakończoną odpowiedź przed renderem", async () => {
  const { result, storage, unmount } = await renderHook(useDocsChat, OPTIONS);
  await act(async () => void result.current.ask("all", "pytanie"));
  await requests[0].send("a", "b", "c");
  await act(async () => {
    await requests[0].done();
    await unmount();
  });
  const [last] = JSON.parse(storage.get("s")).turns;
  assert.equal(last?.turn.answer, "abc");
  assert.equal(last?.turn.status, "done");
});
