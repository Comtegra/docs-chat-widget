// @ts-check
// Sklejanie ramek tekstu jednej tury: model wysyła ich 50–150 na sekundę, a osobne odświeżenie na każdą
// zajmowało cały rdzeń. Pierwsza ramka `content`/`reasoning` idzie od razu, następne zbierają się i idą jednym
// zdarzeniem co `windowMs`. Każde inne zdarzenie najpierw wypycha zebrany tekst, więc kolejność zostaje taka,
// jak w strumieniu.
/**
 * @typedef {{ type: string, content?: string, [key: string]: unknown }} FrameEvent
 * @param {{
 *   windowMs: number,
 *   onEvent: (event: FrameEvent) => void,
 *   setTimeoutImpl?: typeof setTimeout,
 *   clearTimeoutImpl?: typeof clearTimeout,
 * }} options
 */
export function createFrameBuffer({ windowMs, onEvent, setTimeoutImpl = setTimeout, clearTimeoutImpl = clearTimeout }) {
  /** @type {FrameEvent|null} */
  let pending = null;
  /** @type {ReturnType<typeof setTimeout>|null} */
  let timer = null; // okno po ostatnim wysłaniu tekstu
  /** oddaje zebrany tekst bez wysyłania i gasi timer (odmontowanie) */
  const take = () => {
    if (timer) clearTimeoutImpl(timer);
    timer = null;
    const event = pending;
    pending = null;
    return event;
  };
  /** wysyła zebrany tekst od razu i gasi timer */
  const flush = () => {
    const event = take();
    if (event) onEvent(event);
  };
  /** @param {FrameEvent} event */
  const send = (event) => {
    timer = setTimeoutImpl(() => {
      const next = take();
      if (next) send(next);
    }, windowMs);
    onEvent(event);
  };
  /** @param {FrameEvent} event */
  const push = (event) => {
    const isText = event.type === "content" || event.type === "reasoning";
    if (isText && !event.content) return; // pusta delta nic nie zmienia (jak w reducerze)
    if (pending && pending.type !== event.type) flush();
    if (!isText) onEvent(event);
    else if (timer) pending = { type: event.type, content: (pending?.content ?? "") + event.content };
    else send(event);
  };
  return { push, flush, take };
}
