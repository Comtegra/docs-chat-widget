// Pobieranie kodu odpowiedzi na żądanie (lib/lazyModule.mjs): jedno pobranie naraz, ponowienie po
// niepowodzeniu, zawieszone połączenie i moduł, który doszedł po czasie.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

import { createLazyModule, isPending } from "../src/DocsChat/lib/lazyModule.mjs";

/** import() sterowany z testu: każde wywołanie czeka, aż test je rozstrzygnie */
function controlledImport() {
  const calls = [];
  const importModule = () => new Promise((resolve, reject) => calls.push({ resolve, reject }));
  return { calls, importModule };
}

test("nic się nie pobiera bez load(), a równoległe i późniejsze load() nie pobierają drugi raz", async () => {
  const { calls, importModule } = controlledImport();
  const loader = createLazyModule(importModule, 1000);
  assert.equal(calls.length, 0);
  assert.ok(isPending(loader.getState()));

  const first = loader.load();
  loader.load();
  assert.equal(calls.length, 1);
  assert.ok(isPending(loader.getState()), "w trakcie pierwszego pobierania wynik jest nieznany");

  const module = { default: "Markdown" };
  calls[0].resolve(module);
  await first;
  assert.deepEqual(loader.getState(), { module, loading: false, failures: 0 });
  await loader.load();
  assert.equal(calls.length, 1);
});

test("nieudane pobranie nie rzuca, zgłasza się subskrybentom i daje się ponowić", async (t) => {
  t.mock.method(console, "error", () => {});
  const { calls, importModule } = controlledImport();
  const loader = createLazyModule(importModule, 1000);
  const seen = [];
  const unsubscribe = loader.subscribe(() => seen.push(loader.getState()));

  const first = loader.load();
  calls[0].reject(new Error("404"));
  await first;
  assert.deepEqual(loader.getState(), { module: null, loading: false, failures: 1 });
  assert.equal(isPending(loader.getState()), false);
  assert.equal(seen.at(-1), loader.getState());
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1, "nieudane pobranie nie ponawia się samo");

  const second = loader.load();
  assert.equal(loader.getState().failures, 1, "podczas ponowienia nadal wiadomo, że kodu nie ma");
  calls[1].reject(new Error("offline"));
  await second;
  assert.equal(loader.getState().failures, 2);

  const third = loader.load();
  calls[2].resolve("moduł");
  await third;
  assert.equal(loader.getState().module, "moduł");

  const count = seen.length;
  unsubscribe();
  await loader.load();
  assert.equal(seen.length, count);
});

test("zawieszone połączenie kończy się po czasie, a spóźniony moduł i tak wchodzi", async (t) => {
  t.mock.method(console, "error", () => {});
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { calls, importModule } = controlledImport();
    const loader = createLazyModule(importModule, 1000);
    const attempt = loader.load();
    mock.timers.tick(999);
    await Promise.resolve();
    assert.ok(isPending(loader.getState()));
    mock.timers.tick(1);
    await attempt;
    assert.deepEqual(loader.getState(), { module: null, loading: false, failures: 1 });

    calls[0].resolve("moduł");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(loader.getState().module, "moduł");
  } finally {
    mock.timers.reset();
  }
});
