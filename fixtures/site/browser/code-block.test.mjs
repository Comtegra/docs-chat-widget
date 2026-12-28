// Odpowiedź z blokami kodu nie może zabrać panelu (test w przeglądarce, patrz site.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";

import { PANEL, SITE, openSite } from "./site.mjs";

const LONG_LINE = `curl -sS https://example.com/api ${"--header 'X-Example: value' ".repeat(12)}`.trim();
const BLOCKS = [`echo start\n${LONG_LINE}`, "zwykły tekst bez języka", "cgc compute list", "const a = 1;\nconst b = 2;"];
const FIRST = `Przykłady:\n\n\`\`\`bash\n${BLOCKS[0]}\n\`\`\`\n\n\`\`\`\n${BLOCKS[1]}\n\`\`\`\n\n\`\`\`\n${BLOCKS[2]}\n\`\`\`\n\n\`\`\`js\nconst a = 1;\n`;
const REST = "const b = 2;\n```\n\nKoniec odpowiedzi.";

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
  const page = await openSite(t, { permissions: ["clipboard-read", "clipboard-write"] });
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
