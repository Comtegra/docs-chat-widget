import { test } from "node:test";
import assert from "node:assert/strict";

import { PANEL, SITE, openSite } from "./site.mjs";

test("przeładowanie strony podczas odpowiedzi zostawia pytanie i odebrany tekst", async (t) => {
  const page = await openSite(t);
  await page.goto(`${SITE}/`);
  await page.locator(".docs-chat-navbar-item button").click();
  const panel = page.locator(PANEL);
  const question = "Jak zacząć?";
  const answer = "Początek odpowiedzi";
  await panel.locator("textarea").fill(question);
  await panel.locator("textarea").press("Enter");
  await page.waitForFunction(() => window.__send);
  await page.evaluate((content) => {
    window.__send({ type: "reasoning", content: "private-marker" });
    window.__send({ type: "content", content });
  }, answer);
  await panel.getByText(answer).waitFor();

  await page.reload();
  await panel.getByText(answer).waitFor();
  await panel.getByText("Zatrzymano", { exact: true }).waitFor();
  assert.ok((await panel.innerText()).includes(question));
  assert.equal(await page.evaluate(() => JSON.stringify(sessionStorage).includes("private-marker")), false);
  assert.equal(await panel.locator("textarea").isEnabled(), true);
});
