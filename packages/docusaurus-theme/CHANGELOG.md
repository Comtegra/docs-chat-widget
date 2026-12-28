# @comtegra/docusaurus-theme-docs-chat

## 0.4.0

### Minor Changes

- c4761b8: `tenant` is optional: without it the widget talks to docs-chat-api v2 (`/api/v1/chat|feedback|status`, one instance = one documentation site). With `tenant` the v1 multi-tenant routes stay unchanged.

### Patch Changes

- 05d53f3: Odpowiedź z blokiem kodu nie ukrywa już panelu czatu. Gdy panel stoi poza układem strony (domyślny montaż w Root), kod pokazuje się jako prosty blok z przyciskiem kopiowania; wewnątrz układu bez zmian — blok motywu.
- 8bd2423: Kod, który pokazuje odpowiedzi (markdown, bloki kodu, źródła), pobiera się dopiero po otwarciu panelu, więc strona dokumentacji, na której nikt nie otworzył czatu, jest lżejsza. Gdy tego kodu nie da się pobrać (brak sieci albo karta otwarta sprzed nowego wydania strony), panel działa dalej: odpowiedź widać zwykłym tekstem, a pod rozmową jest komunikat z przyciskiem „Spróbuj ponownie”. Nowe klucze tłumaczeń: `docsChat.error.notLoaded` i `docsChat.error.notLoadedRetry` (polskie są w paczce; inne języki uzupełnij w swoim `code.json`).
- 4ea7690: Odpowiedź w trakcie pisania nie zajmuje już całego rdzenia procesora: tekst odświeża się co 80 ms zamiast przy każdej ramce, od nowa parsowany jest tylko ostatni blok odpowiedzi, a starsze tury nie renderują się ponownie. Wygląd odpowiedzi się nie zmienia. Panel idzie za odpowiedzią do końca także na wolnym komputerze, a każdy ruch w górę go zatrzymuje. Ponownie otwarty panel pokazuje koniec rozmowy, chyba że czytelnik wcześniej przewinął w górę albo kliknął coś w gotowej odpowiedzi. Przycisk zawijania wierszy pojawia się przy gotowym bloku kodu od razu, nie dopiero po końcu odpowiedzi.

## 0.3.1

### Patch Changes

- 8617109: Przycisk w navbarze nie znika już przy nawigacji między typami stron (np. strona główna → dokumentacja → strona własna): Docusaurus montuje wtedy navbar od nowa, a portal przycisku przepina się do nowego slotu (obserwator mutacji) zamiast zostawać w odłączonym węźle aż do odświeżenia. Podpowiedź skrótu na macOS w przeglądarkach Chromium (Chrome, Edge, Brave) pokazuje ⌘+/ zamiast Ctrl+/ — `navigator.userAgentData.platform` zwraca „macOS", a dopasowanie było czułe na wielkość liter. Oba problemy zgłosił i zdiagnozował zespół e-Instytucji.

## 0.3.0

### Minor Changes

- 3b59674: Token strony dla dokumentacji niepublicznej: `streamDocsChat` przyjmuje `headers`, paczka eksportuje `SITE_TOKEN_HEADER` i `DocsChatRequestError` (ze statusem HTTP), reducer zna notice `unauthorized`; theme dostaje opcję `siteToken` (nagłówek `X-Site-Token` w czacie i feedbacku, osobny komunikat przy 401/403). Schemat statusu: pole `auth.siteToken`.

### Patch Changes

- Updated dependencies [3b59674]
  - @comtegra/docs-chat-client@0.3.0

## 0.2.0

### Minor Changes

- 1bd7e3a: Opcja `externalLinks` (`"allow"` | `"text"`), `apiBaseUrl` po `http:` tylko dla localhost, węższy charset `?r=`, twardy limit czasu tury (5 min), etykieta „propozycja startowa" dla każdej komendy shellowej, sekcja „Bezpieczeństwo i prywatność" w README.

### Patch Changes

- Updated dependencies [76f2dc5]
  - @comtegra/docs-chat-client@0.2.0
