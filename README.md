# Pytania i odpowiedzi na obronę inżynierską

Interaktywna strona do powtarzania materiału z obrony inżynierskiej. Zawiera
wszystkie **411 pytań i odpowiedzi** z pliku
`Pytania na obrone inzynierska.docx`, podzielone na 34 przedmioty w trzech
częściach. Cała treść i interfejs są po polsku.

## Otwieranie strony

Strona jest statyczna i nie wymaga instalowania zależności ani uruchamiania
serwera. Wystarczy otworzyć `index.html` w przeglądarce (dwukrotnym kliknięciem).

Opcjonalnie można uruchomić prosty serwer lokalny:

```bash
python3 -m http.server 8000
```

i wejść na `http://localhost:8000`.

## Tryby nauki

- **Fiszki** — pytanie jest ukryte, odpowiedź odsłania się po naciśnięciu
  „Pokaż odpowiedź”. Po przeczytaniu odpowiedzi wybierasz „Do powtórki” albo
  „Umiem”. Można filtrować po części, przedmiocie, priorytecie i zakresie
  (wszystkie pytania, jeszcze nieuczone, do powtórki).
- **Quiz** — pytanie ma cztery odpowiedzi zbudowane z prawdziwych fragmentów
  odpowiedzi. Poprawna odpowiedź jest zawsze jedną z opcji; dystraktory są
  dobierane najpierw z tego samego przedmiotu, potem z tej samej części, a na
  końcu z całego zbioru. Błędna odpowiedź oznacza pytanie jako „Do powtórki”.
  W quizie można wybrać zakres: wszystkie pytania, jeszcze nieuczone albo
  „Do powtórki”.
- **Przegląd** — wyszukiwarka obejmuje pytania, odpowiedzi i kod. Wyszukiwanie
  nie zależy od wielkości liter ani polskich znaków diakrytycznych. Wyniki można
  filtrować i rozwijać. Zakres „Do powtórki” pokazuje wyłącznie pytania
  oznaczone jako błędy lub wymagające utrwalenia.

Pole **Zakres** jest dostępne we wszystkich trzech sekcjach. Obejmuje wszystkie
pytania, pytania jeszcze nieuczone oraz „Do powtórki”.

Postęp jest zapisywany w `localStorage` przeglądarki pod kluczem
`obrona-inzynierska-progress-v1`. Nie jest nigdzie wysyłany. Przycisk
„Wyczyść postęp” w stopce usuwa te dane.

## Pliki

| Plik | Przeznaczenie |
| --- | --- |
| `index.html` | szkielet strony i polskie teksty interfejsu |
| `style.css` | wygląd, układ responsywny, style odpowiedzi i kodu |
| `js/core.js` | filtrowanie, sesje, quiz, wyszukiwanie i postęp |
| `js/app.js` | renderowanie, zdarzenia, dialogi i zapis postępu |
| `data/questions.js` | wygenerowane dane z dokumentu |
| `tools/extract_docx.py` | ekstrakcja i walidacja danych z pliku DOCX |
| `tests/core.test.cjs` | testy logiki |

## Ponowne wygenerowanie danych

Po zmianie pliku źródłowego uruchom:

```bash
python3 tools/extract_docx.py
```

Skrypt używa wyłącznie biblioteki standardowej Pythona (wersja 3.10 lub nowsza),
czyta `word/document.xml` i zapisuje `data/questions.js`. Nie modyfikuje pliku
DOCX. Przy generowaniu sprawdza m.in. liczbę pytań (411), podział na części
(276/118/17), liczbę przedmiotów (34) oraz gwiazdki (140/198/73). Jeśli
źródło się zmieni, trzeba zaktualizować stałe `EXPECTED` w skrypcie.

Zachowywane są akapity, listy punktowane, pogrubienia, kursywa, kod w tekście
i bloki kodu. Kod jest rozpoznawany po czcionce `Courier New` użytej w
dokumencie.

## Testy

Testy logiki nie wymagają instalowania pakietów:

```bash
node --test tests/core.test.cjs
```

Sprawdzają m.in. kompletność danych, filtry, wyszukiwanie bez polskich znaków,
sesje, cztery unikalne opcje quizu dla każdego pytania, fallback dla małych
przedmiotów, liczniki postępu oraz odporność na uszkodzone dane w
`localStorage`.

## Uwagi

- Strona nie korzysta z internetu ani z zewnętrznych fontów.
- Quiz jest trybem rozpoznawczym: odpowiedzi pochodzą z materiału źródłowego,
  nie są wymyślane. Pełna odpowiedź jest dostępna po odpowiedzeniu na pytanie.
- Części D i E są w dokumencie wymienione tylko w spisie treści, bez treści, więc
  nie mają osobnych działów na stronie.
