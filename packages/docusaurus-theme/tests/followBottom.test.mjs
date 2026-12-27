import { test } from "node:test";
import assert from "node:assert/strict";

import { followsBottom } from "../src/DocsChat/lib/followBottom.mjs";

const at = (scrollTop, scrollHeight = 1000) => ({ scrollTop, scrollHeight, clientHeight: 400 }); // dół = 600

test("ruch w górę, choćby mały, puszcza panel; zjazd w okolice dołu wraca do śledzenia", () => {
  assert.equal(followsBottom(true, 600, at(590)), false);
  assert.equal(followsBottom(false, 590, at(300)), false);
  assert.equal(followsBottom(false, 300, at(450)), false, "w dół, ale wciąż daleko od dołu");
  assert.equal(followsBottom(false, 450, at(540)), true);
});

test("sama zmiana wysokości treści nie jest ruchem czytelnika", () => {
  assert.equal(followsBottom(true, 600, at(600, 1500)), true, "doszedł długi tekst, zanim przyszło zdarzenie");
  assert.equal(followsBottom(false, 300, at(300, 740)), false, "czytelnik stoi wyżej, treść się skróciła");
  assert.equal(followsBottom(true, 600, at(550, 950)), true, "treść się skróciła, widok został na dole");
});
