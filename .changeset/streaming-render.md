---
"@comtegra/docusaurus-theme-docs-chat": patch
---

Odpowiedź w trakcie pisania nie zajmuje już całego rdzenia procesora: tekst odświeża się co 80 ms zamiast przy każdej ramce, od nowa parsowany jest tylko ostatni blok odpowiedzi, a starsze tury nie renderują się ponownie. Wygląd odpowiedzi się nie zmienia. Panel idzie za odpowiedzią do końca także na wolnym komputerze, a każdy ruch w górę go zatrzymuje. Ponownie otwarty panel pokazuje koniec rozmowy, chyba że czytelnik wcześniej przewinął w górę albo kliknął coś w gotowej odpowiedzi. Przycisk zawijania wierszy pojawia się przy gotowym bloku kodu od razu, nie dopiero po końcu odpowiedzi.
