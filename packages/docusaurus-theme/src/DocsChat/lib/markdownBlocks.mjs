// @ts-check
// Podział odpowiedzi (markdown) na bloki, żeby w trakcie strumienia parsować od nowa tylko ostatni.
// Bloki wyrenderowane osobno i złączone "\n" dają ten sam HTML, co cały tekst — dla każdego prefiksu.
//
// Tniemy tylko tam, gdzie to pewne: po pustej linii, przed linią bez wcięcia, która nie jest punktem listy.
// Taka linia zamyka każdą listę i każdy cytat razem z zawartością, a przetrwać ją może tylko blok kodu
// z ogrodzeniem i surowy HTML. Ogrodzenia śledzimy; od HTML-a i od każdego miejsca, w którym nie wiadomo, czy
// blok kodu jest otwarty, reszta idzie w jednym bloku. Definicje linków i przypisów działają na cały tekst,
// więc tekst z definicją nie jest dzielony wcale.

const BLANK = /^[ \t]*$/;
// także w cytacie; goła liczba na końcu linii to w strumieniu często początek „2."
const LIST_ITEM = /^(?:>[ \t>]*)?(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|\d{1,9}$)/;
// pusta linia w cytacie; po niej nie tniemy, bo od dalszego ciągu zależy, czy lista w cytacie jest luźna
const EMPTY_QUOTE = /^[ \t]*>[ \t>]*$/;
// niżej: początek linii razem z wcięciem i punktami listy (HTML i definicje — też ze znakami cytatu)
const FENCE = /^((?:[ \t]|[-*+][ \t]|\d{1,9}[.)][ \t])*)(`{3,}|~{3,})([^]*)$/;
const HTML = /^(?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t])*</;
const DEFINITION = /(?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t])*\[(?:[^[\]\\]|\\[^]){1,999}\]:/y; // `[nazwa]:`

/**
 * @param {string} text
 * @returns {string[]} kolejne bloki, bez pustych linii między nimi
 */
export function splitBlocks(text) {
  if (text.includes("\r")) return [text]; // parser liczy też samo \r jako koniec linii
  const blocks = [];
  let start = 0; // początek bieżącego bloku
  let end = 0; // koniec ostatniej niepustej linii
  let pos = 0; // początek bieżącej linii
  let started = false; // była już jakaś treść
  let afterEmptyQuote = false; // ostatnia niepusta linia to EMPTY_QUOTE
  let certain = true; // false → od bieżącego bloku nie tniemy, szukamy już tylko definicji
  /** @type {{ indent: number, mark: string }|null} */
  let fence = null; // otwarty blok kodu

  for (const line of text.split("\n")) {
    if (fence?.indent !== 0) {
      DEFINITION.lastIndex = pos;
      if (DEFINITION.test(text)) return [text];
    }
    if (certain && !BLANK.test(line)) {
      const indent = line.search(/[^ ]/);
      const [, prefix = "", mark = "", rest = ""] = FENCE.exec(line) ?? [];
      if (fence) {
        const closes = mark.startsWith(fence.mark) && prefix.length === indent && BLANK.test(rest);
        if (fence.indent === 0) {
          if (closes && indent <= 3) fence = null;
        } else if (closes || indent < fence.indent) {
          // wcięty blok kodu może stać w punkcie listy: pewne jest tylko zamknięcie z tym samym wcięciem,
          // a linia wcięta mniej mogła zamknąć sam punkt
          if (indent !== fence.indent) certain = false;
          fence = null;
        }
      } else {
        if (started && !afterEmptyQuote && pos > end + 1 && /^\S/.test(line) && !LIST_ITEM.test(line)) {
          blocks.push(text.slice(start, end));
          start = pos;
        }
        const opens = mark && !(mark[0] === "`" && rest.includes("`"));
        if (HTML.test(line) || (opens && prefix.length !== indent)) certain = false;
        else if (opens) fence = { indent, mark };
      }
      started = true;
      afterEmptyQuote = EMPTY_QUOTE.test(line);
    }
    if (line) end = pos + line.length;
    pos += line.length + 1;
  }
  blocks.push(text.slice(start));
  return blocks;
}
