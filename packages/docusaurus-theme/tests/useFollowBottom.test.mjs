import { test } from "node:test";
import assert from "node:assert/strict";

import { renderHook } from "./helpers/renderHook.mjs";
import useFollowBottom from "../src/DocsChat/useFollowBottom.js";

/** panel 400 px z wątkiem, który rośnie przez `grow` */
async function renderPanel(t, initialProps) {
  const observers = new Set();
  globalThis.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.targets = new Set();
      observers.add(this);
    }
    observe(target) {
      this.targets.add(target);
    }
    disconnect() {
      observers.delete(this);
    }
  };
  t.after(() => delete globalThis.ResizeObserver);

  const thread = {};
  let top = 0;
  const body = {
    style: {},
    clientHeight: 400,
    scrollHeight: 400,
    get scrollTop() {
      return top;
    },
    set scrollTop(value) {
      top = Math.max(0, Math.min(value, body.scrollHeight - body.clientHeight));
    },
  };
  const grow = (px) => {
    body.scrollHeight += px;
    for (const observer of observers) if (observer.targets.has(thread)) observer.callback();
  };
  const { result, rerender, unmount } = await renderHook(
    (props) => {
      const follow = useFollowBottom(props);
      follow.bodyRef.current = body;
      follow.threadRef.current = thread;
      return follow;
    },
    initialProps
  );
  const userScrollsTo = (value) => {
    body.scrollTop = value;
    result.current.onScroll({ currentTarget: body });
  };
  return { body, grow, observers, result, rerender, unmount, userScrollsTo };
}

test("panel idzie za rosnącą odpowiedzią, ruch w górę go puszcza, nowa tura wraca na dół", async (t) => {
  const { body, grow, observers, rerender, unmount, userScrollsTo } = await renderPanel(t, { turnCount: 1, visible: true, loading: true });
  grow(300);
  assert.equal(body.scrollTop, 300, "tekst doszedł do DOM bez zmiany stanu");
  userScrollsTo(290);
  grow(300);
  assert.equal(body.scrollTop, 290, "czytelnik przewinął w górę");
  await rerender({ turnCount: 2, visible: true, loading: true });
  assert.equal(body.scrollTop, 600, "nowe pytanie");
  grow(100);
  assert.equal(body.scrollTop, 700, "i dalej za odpowiedzią");
  await unmount();
  assert.equal(observers.size, 0);
});

test("klik po końcu odpowiedzi nie przewija panelu, w trakcie odpowiedzi nie przerywa podążania", async (t) => {
  const { body, grow, result, rerender, unmount } = await renderPanel(t, { turnCount: 1, visible: true, loading: true });
  grow(300);
  result.current.onClick();
  grow(100); // rozwinięty ślad pracy albo następny kawałek tekstu
  assert.equal(body.scrollTop, 400, "odpowiedź jeszcze płynie");
  await rerender({ turnCount: 1, visible: true, loading: false });
  grow(50);
  assert.equal(body.scrollTop, 450, "przyciski pod gotową odpowiedzią");
  result.current.onClick();
  grow(200);
  assert.equal(body.scrollTop, 450, "kliknięty przycisk zostaje na miejscu");
  await rerender({ turnCount: 2, visible: true, loading: true });
  assert.equal(body.scrollTop, 650, "nowe pytanie");
  await unmount();
});
