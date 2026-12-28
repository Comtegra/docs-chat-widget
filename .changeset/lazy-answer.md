---
"@comtegra/docusaurus-theme-docs-chat": patch
---

Kod, który pokazuje odpowiedzi (markdown, bloki kodu, źródła), pobiera się dopiero po otwarciu panelu, więc strona dokumentacji, na której nikt nie otworzył czatu, jest lżejsza. Gdy tego kodu nie da się pobrać (brak sieci albo karta otwarta sprzed nowego wydania strony), panel działa dalej: odpowiedź widać zwykłym tekstem, a pod rozmową jest komunikat z przyciskiem „Spróbuj ponownie”. Nowe klucze tłumaczeń: `docsChat.error.notLoaded` i `docsChat.error.notLoadedRetry` (polskie są w paczce; inne języki uzupełnij w swoim `code.json`).
