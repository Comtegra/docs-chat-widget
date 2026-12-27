// @ts-check
// Moduł pobierany na żądanie, z ponowieniem. React.lazy zapamiętuje nieudane pobranie na zawsze
// i rzuca w renderze (panel znika), a tu brak pliku to zwykły stan: karta otwarta sprzed nowego
// wydania strony albo zerwana sieć. Kształt pod useSyncExternalStore.

/**
 * @template T
 * @typedef {{ module: T|null, loading: boolean, failures: number }} LazyModuleState
 */

/**
 * Pierwsza próba trwa albo dopiero ruszy — jeszcze nie wiadomo, czy moduł będzie.
 * @param {LazyModuleState<unknown>} state
 */
export function isPending(state) {
  return !state.module && state.failures === 0;
}

/**
 * @template T
 * @param {() => Promise<T>} importModule
 * @param {number} timeoutMs  po tylu ms uznajemy pobranie za nieudane (zawieszone połączenie);
 *   moduł, który dojdzie później, i tak zostanie użyty
 */
export function createLazyModule(importModule, timeoutMs) {
  /** @type {LazyModuleState<T>} */
  let state = { module: null, loading: false, failures: 0 };
  const listeners = new Set();
  /** @param {Partial<LazyModuleState<T>>} change */
  const update = (change) => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  return {
    getState: () => state,
    /** @param {() => void} listener */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Pobiera moduł (nic nie robi, gdy już jest albo właśnie się pobiera). Nigdy nie rzuca. */
    async load() {
      if (state.module || state.loading) return;
      update({ loading: true });
      let timer;
      try {
        await Promise.race([
          // moduł wchodzi przy samym imporcie, więc także wtedy, gdy wyścig przegrał z limitem czasu
          importModule().then((module) => update({ module })),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`no response in ${timeoutMs} ms`)), timeoutMs);
          }),
        ]);
        update({ loading: false });
      } catch (error) {
        console.error("Docs chat: loading the answer code failed:", error);
        update({ loading: false, failures: state.failures + 1 });
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
