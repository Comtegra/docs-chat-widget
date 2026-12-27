// Kod odpowiedzi pobiera się dopiero po otwarciu panelu, a gdy go nie ma, odpowiedź i tak widać
// (test w przeglądarce, patrz site.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { BUILD, PANEL, SITE, fromBuild, openSite } from "./site.mjs";

const ANSWER = "**Ważne**: najpierw kopia.\n\n- pierwszy krok\n- drugi krok";
const MARKDOWN_MARKER = "unwrapDisallowed"; // nazwa opcji react-markdown, zostaje po minifikacji

// rspack na stronie z dwoma dokumentami wkłada kod odpowiedzi do pliku startowego, więc nie ma czego odciąć
const skip = process.env.FIXTURE_FASTER === "true" && "rspack na tak małej stronie nie wydziela tego kodu";

test("kod odpowiedzi: nie na starcie strony, a bez niego widać tekst i działa ponowienie", { skip }, async (t) => {
  const scripts = []; // pliki JS, o które poprosiła strona
  let offline = false;
  const page = await openSite(t, {
    serve(route) {
      const { pathname } = new URL(route.request().url());
      if (!pathname.endsWith(".js")) return fromBuild(route);
      scripts.push(pathname);
      return offline ? route.abort() : fromBuild(route);
    },
  });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));

  await page.goto(`${SITE}/`, { waitUntil: "networkidle" });
  const open = page.locator(".docs-chat-navbar-item button");
  await open.hover();
  const assets = path.join(BUILD, "assets/js");
  const withMarkdown = fs.readdirSync(assets).filter((file) => fs.readFileSync(path.join(assets, file), "utf8").includes(MARKDOWN_MARKER));
  assert.ok(withMarkdown.length > 0, "znacznika react-markdown nie ma w buildzie — popraw MARKDOWN_MARKER");
  assert.deepEqual(scripts.filter((file) => withMarkdown.includes(path.basename(file))), [], "markdown pobrany bez otwarcia panelu");

  offline = true;
  await open.click();
  await page.locator(`${PANEL} textarea`).fill("Od czego zacząć?");
  await page.locator(`${PANEL} textarea`).press("Enter");
  await page.waitForFunction(() => window.__send);
  await page.evaluate((content) => {
    window.__send({ type: "content", content });
    window.__send({ type: "done", traceId: "atrapa" });
    window.__end();
  }, ANSWER);

  const panel = page.locator(PANEL);
  const notice = panel.getByRole("alert").filter({ hasText: "Nie udało się pobrać części asystenta" });
  const retry = notice.getByRole("button", { name: "Spróbuj ponownie" });
  await notice.waitFor();
  assert.equal(await panel.locator("p", { hasText: "**Ważne**" }).innerText(), ANSWER);

  // bez kliknięcia nikt nie ponawia w kółko
  const requested = scripts.length;
  await page.waitForTimeout(500);
  assert.equal(scripts.length, requested, "pobieranie ponawia się samo");

  await retry.click();
  await page.waitForFunction(() => !document.querySelector("#docs-chat-panel [role=alert] button[aria-disabled]"));
  assert.ok(scripts.length > requested, "ponowienie niczego nie pobiera");
  assert.equal(await notice.isVisible(), true, "po nieudanym ponowieniu komunikat zostaje");

  offline = false;
  await retry.click();
  await panel.locator("strong", { hasText: "Ważne" }).waitFor();
  assert.equal(await panel.locator("li").count(), 2);
  assert.equal(await notice.count(), 0, "komunikat został po udanym ponowieniu");
  await page.waitForFunction(() => document.activeElement?.tagName === "TEXTAREA"); // fokus po zniknięciu przycisku
  assert.deepEqual(pageErrors, [], "nieobsłużone błędy");
});
