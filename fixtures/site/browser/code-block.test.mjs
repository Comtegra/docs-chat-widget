// Test w przeglądarce na zbudowanej stronie-fixture (najpierw `npm run build`): odpowiedź z blokami
// kodu nie może zabrać panelu. Bez serwerów: pliki z build/ podaje przechwytywanie żądań,
// a API czatu to podmieniony `fetch`, którego strumieniem steruje test.
// Przeglądarka: zainstalowany Google Chrome albo CHROME_PATH.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const BUILD = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "build");
const SITE = "https://fixture.invalid";
const PANEL = "#docs-chat-panel";

const LONG_LINE = `curl -sS https://example.com/api ${"--header 'X-Example: value' ".repeat(12)}`.trim();
const BLOCKS = [`echo start\n${LONG_LINE}`, "zwykły tekst bez języka", "cgc compute list", "const a = 1;\nconst b = 2;"];
const FIRST = `Przykłady:\n\n\`\`\`bash\n${BLOCKS[0]}\n\`\`\`\n\n\`\`\`\n${BLOCKS[1]}\n\`\`\`\n\n\`\`\`\n${BLOCKS[2]}\n\`\`\`\n\n\`\`\`js\nconst a = 1;\n`;
const REST = "const b = 2;\n```\n\nKoniec odpowiedzi.";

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

function fromBuild(route) {
  const url = new URL(route.request().url());
  let file = path.join(BUILD, decodeURIComponent(url.pathname));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  return fs.existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
}

// kontrast tekstu bloku do najbliższego nieprzezroczystego tła (WCAG)
function contrast(code) {
  const rgb = (value) => value.match(/[\d.]+/g).map(Number);
  const luminance = (color) =>
    color.slice(0, 3).reduce((sum, c, i) => {
      const v = c / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
  let background = [255, 255, 255];
  for (let element = code; element; element = element.parentElement) {
    const color = rgb(getComputedStyle(element).backgroundColor);
    if ((color[3] ?? 1) === 1) {
      background = color;
      break;
    }
  }
  const text = code.querySelector(".token") ?? code;
  const [light, dark] = [luminance(rgb(getComputedStyle(text).color)), luminance(background)].sort((a, b) => b - a);
  return { ratio: (light + 0.05) / (dark + 0.05), background: background.join(",") };
}

test("odpowiedź z blokami kodu zostaje w panelu, w jasnym i ciemnym motywie", async (t) => {
  assert.ok(fs.existsSync(path.join(BUILD, "index.html")), "brak fixtures/site/build — najpierw npm run build");
  const executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  context.setDefaultTimeout(15_000);
  await context.route(`${SITE}/**`, fromBuild);
  await context.addInitScript(fakeApi);
  const page = await context.newPage();
  const errors = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(String(error)));

  await page.goto(`${SITE}/`);
  await page.locator(".docs-chat-navbar-item button").click();
  await page.locator(`${PANEL} textarea`).fill("Jak to uruchomić?");
  await page.locator(`${PANEL} textarea`).press("Enter");
  await page.waitForFunction(() => window.__send);

  const blocks = page.locator(`${PANEL} pre`);
  const shown = async (expected, stage) => {
    // czekamy, aż treść dojdzie do DOM-u albo panel zniknie
    await page.waitForFunction(
      ([count, tail]) => {
        const pre = document.querySelectorAll("#docs-chat-panel pre");
        return !document.querySelector("#docs-chat-panel") || (pre.length === count && pre[count - 1].textContent.includes(tail));
      },
      [expected.length, expected.at(-1).split("\n").at(-1)]
    );
    assert.equal(await page.locator(PANEL).isVisible(), true, `${stage}: panel zniknął; konsola:\n${errors.join("\n").slice(0, 600)}`);
    for (const [i, code] of expected.entries()) {
      assert.equal((await blocks.nth(i).locator("code").innerText()).replace(/\n+$/, ""), code, `${stage}: blok ${i + 1}`);
    }
  };

  await page.evaluate((content) => window.__send({ type: "content", content }), FIRST);
  await shown([...BLOCKS.slice(0, 3), "const a = 1;"], "blok ucięty w połowie strumienia");
  await page.evaluate((content) => {
    window.__send({ type: "content", content });
    window.__send({ type: "done", traceId: "atrapa" });
    window.__end();
  }, REST);
  await page.locator(PANEL).getByText("Koniec odpowiedzi.").waitFor();
  await shown(BLOCKS, "koniec odpowiedzi");
  assert.equal(await page.locator(PANEL).getByText("propozycja startowa").count(), 2, "etykiety nad poleceniami bash i cgc");

  const layout = async () => {
    const panel = await page.locator(PANEL).evaluate((e) => ({ overflow: e.scrollWidth - e.clientWidth, right: e.getBoundingClientRect().right }));
    const pre = await blocks.first().evaluate((e) => {
      let scroller = e;
      for (const element of [e, ...e.querySelectorAll("*")]) if (element.scrollWidth > element.clientWidth) scroller = element;
      return { right: e.getBoundingClientRect().right, scrolls: scroller.scrollWidth > scroller.clientWidth };
    });
    assert.ok(panel.overflow <= 0, `panel przewija się w bok o ${panel.overflow}px`);
    assert.ok(pre.right <= panel.right, "blok wystaje poza panel");
  };

  const theme = () => page.locator("html").getAttribute("data-theme");
  const backgrounds = [];
  for (const expected of ["light", "dark"]) {
    if ((await theme()) !== expected) await page.locator("nav [class*='colorModeToggle'] button").click();
    await page.waitForFunction((mode) => document.documentElement.getAttribute("data-theme") === mode, expected);
    await layout();
    for (let i = 0; i < BLOCKS.length; i++) {
      const { ratio, background } = await blocks.nth(i).locator("code").evaluate(contrast);
      assert.ok(ratio >= 4.5, `${expected}, blok ${i + 1}: kontrast ${ratio.toFixed(2)}`);
      if (i === 0) backgrounds.push(background);
    }
  }
  assert.notEqual(backgrounds[0], backgrounds[1], "tło bloku nie zmieniło się po przełączeniu motywu");

  await page.locator(PANEL).getByRole("button", { name: /^(Kopiuj|Skopiuj)( kod.*)?$/ }).first().click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), BLOCKS[0]);

  assert.deepEqual(errors, [], "błędy w konsoli");
});
