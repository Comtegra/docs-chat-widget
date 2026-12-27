import { test } from "node:test";
import assert from "node:assert/strict";

import { renderHook } from "./helpers/renderHook.mjs";
import useFollowBottom from "../src/DocsChat/useFollowBottom.js";

test("panel idzie za rosnącą odpowiedzią, ruch w górę go puszcza, nowa tura wraca na dół", async (t) => {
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
    { turnCount: 1, visible: true }
  );
  const userScrollsTo = (value) => {
    body.scrollTop = value;
    result.current.onScroll({ currentTarget: body });
  };

  grow(300);
  assert.equal(top, 300, "tekst doszedł do DOM bez zmiany stanu");
  userScrollsTo(290);
  grow(300);
  assert.equal(top, 290, "czytelnik przewinął w górę");
  await rerender({ turnCount: 2, visible: true });
  assert.equal(top, 600, "nowe pytanie");
  grow(100);
  assert.equal(top, 700, "i dalej za odpowiedzią");
  await unmount();
  assert.equal(observers.size, 0);
});
