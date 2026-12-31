// Uruchamia hook w prawdziwym React bez przeglądarki: komponent nic nie rysuje, więc react-dom wystarcza
// atrapa kontenera, a hookom `window` z sessionStorage.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/** @param {(props: any) => any} useHook  wynik ostatniego renderu jest w `result.current` */
export async function renderHook(useHook, initialProps) {
  const storage = new Map();
  globalThis.window = Object.assign(new EventTarget(), {
    HTMLIFrameElement: class {},
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  const ownerDocument = { nodeType: 9, addEventListener() {}, defaultView: globalThis.window };
  const root = createRoot({ nodeType: 1, tagName: "DIV", addEventListener() {}, ownerDocument });
  const result = { current: null };
  const Probe = (props) => {
    result.current = useHook(props);
    return null;
  };
  const rerender = (props) => act(async () => root.render(createElement(Probe, props)));
  await rerender(initialProps);
  return { result, storage, rerender, unmount: () => act(async () => root.unmount()) };
}
