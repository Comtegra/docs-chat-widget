// Zbudowana strona-fixture w przeglądarce (najpierw `npm run build`). Bez serwerów: pliki z build/ podaje
// przechwytywanie żądań, a API czatu to podmieniony `fetch`, którego strumieniem steruje test.
// Przeglądarka: zainstalowany Google Chrome albo CHROME_PATH.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const BUILD = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "build");
export const SITE = "https://fixture.invalid";
export const PANEL = "#docs-chat-panel";

function fakeApi() {
  const realFetch = window.fetch;
  window.fetch = (input, init) => {
    const url = String(input?.url ?? input);
    if (!url.startsWith("https://ask.example.com/")) return realFetch(input, init);
    if (url.endsWith("/status")) return Promise.resolve(new Response('{"ok":true}'));
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        window.__send = (frame) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
        window.__end = () => controller.close();
      },
    });
    return Promise.resolve(new Response(body, { headers: { "content-type": "text/event-stream" } }));
  };
}

/** plik strony z build/ (domyślna odpowiedź na każde żądanie strony) */
export function fromBuild(route) {
  const url = new URL(route.request().url());
  let file = path.join(BUILD, decodeURIComponent(url.pathname));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
}

/** Karta przeglądarki ze stroną z build/ i atrapą API; `serve` może podmienić odpowiedź na żądanie strony. */
export async function openSite(t, { serve = fromBuild, ...contextOptions } = {}) {
  assert.ok(fs.existsSync(path.join(BUILD, "index.html")), "brak fixtures/site/build — najpierw npm run build");
  const executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...contextOptions });
  context.setDefaultTimeout(15_000);
  await context.route(`${SITE}/**`, serve);
  await context.addInitScript(fakeApi);
  return context.newPage();
}
