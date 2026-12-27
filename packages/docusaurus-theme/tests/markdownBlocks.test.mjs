// Podział odpowiedzi na bloki nie może zmienić wyglądu: bloki wyrenderowane osobno i złączone "\n" muszą dać
// dokładnie ten HTML, co cały tekst — dla każdego prefiksu, bo tak rośnie odpowiedź w strumieniu.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { annotateCitations } from "@comtegra/docs-chat-client";
import { splitBlocks } from "../src/DocsChat/lib/markdownBlocks.mjs";

const render = (text) =>
  renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm], remarkRehypeOptions: { clobberPrefix: "t-" } }, text));

const CASES = {
  "akapity i nagłówki": "Wstęp\nw dwóch liniach.\n\n# Tytuł\n\nTekst **gruby**\n## Podtytuł\n\n\n\nKoniec.",
  "nagłówki setext": "Tytuł\n===\n\nPodtytuł\n---\n\ntekst\n\n---\n\n* * *\n\n===\n\nb",
  "lista luźna": "Kroki:\n\n1. raz\n\n2. dwa\n\n   akapit w punkcie\n\n3. trzy\n\nKoniec.\n\n- a\n\n- b\n",
  "lista po akapicie bez pustej linii": "Kroki:\n- raz\n\n- dwa\n\nKoniec",
  "lista zagnieżdżona": "- a\n  - b\n\n    akapit\n\n  - c\n\n    1. d\n- e\n\nKoniec",
  "lista od innej liczby": "Dalej:\n\n5. pięć\n6. sześć\n\n7) inna lista\n\n2026 rok\n\n10. dziesięć",
  "różne listy obok siebie": "- a\n- b\n\n1. c\n\n* d\n\n+ e\n\n- [ ] zadanie\n- [x] zrobione\n\nz",
  tabela: "Tabela:\n\n| a | b |\n| - | :-: |\n| 1 | `x|y` |\n\n| c |\n| - |\n\npo tabeli",
  "blok kodu z pustymi liniami": "x\n\n```python\na = 1\n\n\n- b\n\n# c\n```\n\ny\n\n~~~\n```\n\n~~~\n\nz\n\n````\n```\n\na\n````\n\nk",
  "blok kodu w liście": "1. raz\n   ```bash\n   cgc x\n\n   cgc y\n   ```\n2. dwa\n\n    ```js\n    a\n    ```\n\nKoniec\n\n- ```js\n  a\n  ```\n\nb",
  "niedomknięty blok kodu w liście": "- a\n\n  ```\n  kod\n\ntekst\n\n```\nx\n\ny\n```\n\nz",
  "wcięte ogrodzenie po liście otwiera nowy blok kodu": "- a\n\n  ```\n  x\n\ntekst\n\n  ```\n\nb\n\nc",
  "blok kodu z wcięciem poza listą": "a\n\n  ```\n  x\n\nbez wcięcia\n\n  y\n  ```\n\nb",
  "lista w cytacie w cytacie": "> > - x\n> >\n>\n\nb",
  "blok kodu w cytacie": "> ```js\n> a\n>\n> b\n> ```\n\ntekst\n\n> ```\n> niedomknięty\n\ntekst\n\n```\nc\n\nd\n```\n\ne",
  "blok kodu w tabulatorach": "1. a\n\n\t```\n\tx\n\nb\n\nc",
  "trzy znaki, które nie otwierają kodu": "``` a`b\n\nc\n\nd ```\n\ne",
  "kod wcięty": "a\n\n    kod\n\n    kod2\n\nb\n\n\tkod3\n\n> -",
  cytaty: "> a\n\n> b\nleniwa linia\n\n> - c\n\n> 2. d\n\ne",
  przypisy: "Tekst[^1] i dalej[^2].\n\nDrugi akapit.\n\n[^1]: przypis\n\n    ciąg dalszy\n\n[^2]: drugi\n\nKoniec",
  "przypis bez definicji": "Tekst[^1].\n\nDalej.",
  "definicje linków": "Zobacz [link][a] i [b].\n\nDalej.\n\n[a]: /x\n\n> [b]: /y\n\nKoniec",
  "definicja w liście i w dwóch liniach": "Zobacz [a b].\n\nDalej.\n\n- [a\n  b]: /x\n\nKoniec",
  "definicja zaraz za niedomkniętym kodem w liście": "Zobacz [b].\n\nDalej.\n\n- a\n\n  ```\n  x\n\n[b]: /y",
  "definicja za kodem i HTML-em": "Zobacz [a].\n\n```\n[b]: /b\n\n```\n\n[b]\n\n<div>\n\n[a]: /x",
  "surowy HTML": "a\n\n<div>\n\n**x**\n\n</div>\n\ny\n\n<!-- komentarz\n\n# nie nagłówek\n\n-->\n\nz",
  "surowy HTML w liście": "- <!--\n  \n\nb\n\nc",
  "cytowania na granicy bloku": "Zdanie [1]\n\n[2] początek akapitu [1][2].\n\n- punkt [1]\n\n[1](/x)\n\n```\n[1]\n\n[2]\n```\n\n[2]\n\nkoniec [1]",
  "puste linie na początku i ze spacjami": "\n\n  \na\n  \nb\n \n\nc\n\n\n",
  "końce linii CRLF": "a\r\n\r\n```\r\nx\r\n\r\ny\r\n```\r\n\r\nb",
};

for (const [name, source] of Object.entries(CASES)) {
  test(`bloki dają ten sam HTML co cały tekst: ${name}`, () => {
    for (let length = 1; length <= source.length; length += 1) {
      const text = annotateCitations(source.slice(0, length), 2);
      assert.equal(splitBlocks(text).map(render).join("\n"), render(text), JSON.stringify(text));
    }
  });
}

test("gotowe bloki nie zmieniają się, gdy odpowiedź rośnie", () => {
  const answer = "Wstęp.\n\n1. raz\n\n   ```bash\n   cgc x\n   ```\n\n2. dwa\n\n## Dalej\n\n```js\na\n\nb\n```\n\n| a |\n| - |\n\nKoniec.";
  let previous = [];
  for (let length = 1; length <= answer.length; length += 1) {
    const blocks = splitBlocks(answer.slice(0, length));
    assert.ok(blocks.length >= previous.length, "blok nie wraca do poprzedniego");
    assert.deepEqual(blocks.slice(0, previous.length - 1), previous.slice(0, -1));
    previous = blocks;
  }
  assert.deepEqual(previous, [
    "Wstęp.\n\n1. raz\n\n   ```bash\n   cgc x\n   ```\n\n2. dwa",
    "## Dalej",
    "```js\na\n\nb\n```",
    "| a |\n| - |",
    "Koniec.",
  ]);
});

test("niepewny podział: definicja → cały tekst, HTML → od tego miejsca jeden blok", () => {
  const withDefinition = "Zobacz [a].\n\nDalej.\n\n[a]: /x";
  assert.deepEqual(splitBlocks(withDefinition), [withDefinition]);
  assert.deepEqual(splitBlocks("a\n\nb\n\n<div>\n\nc\n\nd"), ["a", "b", "<div>\n\nc\n\nd"]);
});
