import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { initialThreadState, reduceThread } from "@comtegra/docs-chat-client";
import { createFrameBuffer } from "../src/DocsChat/lib/frameBuffer.mjs";

/** bufor podpięty do prawdziwego reducera; `sent` = zdarzenia w kolejności wysłania */
function thread() {
  const sent = [];
  let state = reduceThread(initialThreadState, { type: "start", id: "t", prompt: "?", scope: "all", at: 0 });
  const frames = createFrameBuffer({
    windowMs: 80,
    onEvent: (event) => {
      sent.push(event);
      state = reduceThread(state, event);
    },
  });
  return { frames, sent, turn: () => state.turns.at(-1).turn, reduce: (event) => (state = reduceThread(state, event)) };
}
const content = (text) => ({ type: "content", content: text });

/** uruchamia `run` z atrapą zegara, także gdy asercja rzuci */
function withTimers(run) {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    run();
  } finally {
    mock.timers.reset();
  }
}

test("pierwsza ramka treści idzie od razu, następne jednym zdarzeniem co okno", () => {
  withTimers(() => {
    const { frames, sent, turn } = thread();
    frames.push(content("a"));
    assert.deepEqual(sent, [content("a")]);
    frames.push(content("b"));
    mock.timers.tick(50);
    frames.push(content("c"));
    assert.equal(sent.length, 1);
    mock.timers.tick(30);
    assert.deepEqual(sent, [content("a"), content("bc")]);
    frames.push(content("d")); // okno liczy się od ostatniego wysłania
    mock.timers.tick(79);
    assert.equal(sent.length, 2);
    mock.timers.tick(1);
    assert.equal(turn().answer, "abcd");
    mock.timers.tick(1000);
    assert.equal(sent.length, 3, "bez nowych ramek nic nie jest wysyłane");
    frames.push(content("e"));
    assert.equal(turn().answer, "abcde", "po przerwie znowu od razu");
  });
});

test("inne zdarzenia nie wyprzedzają tekstu, a rozumowanie nie miesza się z odpowiedzią", () => {
  withTimers(() => {
    const { frames, sent, turn } = thread();
    const step = { type: "step", id: "answer", status: "running" };
    const reasoning = (text) => ({ type: "reasoning", content: text });
    const done = { type: "done", traceId: "x", at: 1 };
    const events = ["1", "2", "3"].map(reasoning).concat(["a", "", "b", "c"].map(content), step, ["d", "e"].map(content), done);
    for (const event of events) frames.push(event);
    assert.deepEqual(sent.filter((event) => event.type !== "content" && event.type !== "reasoning"), [step, done]);
    const textBefore = (last) => sent.slice(0, sent.indexOf(last)).filter((e) => e.type === "content").map((e) => e.content).join("");
    assert.equal(textBefore(step), "abc");
    assert.equal(textBefore(done), "abcde");
    assert.equal(turn().reasoning, "123");
    assert.equal(turn().status, "done");
    const count = sent.length;
    assert.ok(count < events.length - 1, "ramki są sklejane");
    mock.timers.tick(1000);
    assert.equal(sent.length, count);
  });
});

test("Stop, przekroczony czas i błąd zostawiają cały odebrany tekst", () => {
  withTimers(() => {
    for (const reason of ["stopped", "timeout"]) {
      const { frames, turn, reduce } = thread();
      frames.push(content("a"));
      frames.push(content("b"));
      frames.flush(); // hook: flush przed `abort`
      reduce({ type: "abort", reason, at: 1 });
      mock.timers.tick(1000);
      assert.equal(turn().answer, "ab");
      assert.equal(turn().status, "stopped");
    }
    const { frames, turn } = thread();
    frames.push(content("a"));
    frames.push(content("b"));
    frames.push({ type: "error", code: "llm_error", at: 1 });
    assert.equal(turn().answer, "ab");
    assert.equal(turn().status, "error");
  });
});

test("take() oddaje niewysłany tekst i nie zostawia timera", () => {
  withTimers(() => {
    const { frames, sent } = thread();
    for (const text of ["a", "b", "c"]) frames.push(content(text));
    assert.deepEqual(frames.take(), content("bc"));
    assert.equal(frames.take(), null);
    mock.timers.tick(1000);
    assert.deepEqual(sent, [content("a")]);
  });
});
