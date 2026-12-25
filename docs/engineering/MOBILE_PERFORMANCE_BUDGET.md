# Granice wydajności na telefonach

**Stan: brak pomiaru na prawdziwym telefonie.** Wartości poniżej to cele i szacunki. Sposób pomiaru opisuje
[GRAPHICS_TESTING.md](GRAPHICS_TESTING.md). Emulacja w przeglądarce na komputerze ich nie potwierdza.

## Profile

| Profil | Dla kogo | Cel | Piksele świata | MSAA | Rośliny łąki | Cienie | Odbicia |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Oszczędny | starsze telefony | stałe 30 (limit) | 0,95 mln | 2 | 35% | 1024 | brak |
| Zrównoważony | większość telefonów | co najmniej 30 | 1,4 mln | 4 | 50% | 1536 | brak |
| Wysoki mobilny | mocne telefony, laptopy bez karty | 60 | 2,1 mln | 4 | 75% | 2048 | 35% co 3 klatki |
| Komputer | osobna karta | 60 | 3,7 mln | 4 | 100% | 3072 | 50% co 2 klatki |
| Ultra | najmocniejsze karty | jakość | 8,3 mln | 4 | 100% | 4096 | 75% co klatkę |

Profil wybiera `chooseQuality` według nazwy karty i dotyku, a nie według nazwy przeglądarki. iPhone podaje
zawsze „Apple GPU”, więc dostaje profil wysoki, a słabszy model obniża dopiero strażnik płynności.
Wybór w menu ma pierwszeństwo.

## Budżet jednej klatki na telefonie

| Element | Granica |
| --- | --- |
| Polecenia rysowania | 250 przy zwykłym zoomie, 350 przy największym oddaleniu |
| Trójkąty | 1,5 mln |
| Praca na głównym wątku z kolejki (`frameQueue`) | 3 ms |
| Tekstury (szacunek z wymiarów) | 300 MB w profilu zrównoważonym |
| Pojedyncza klatka po wczytaniu gry | bez klatek powyżej 100 ms |

## Zasady

- Na telefonie najdroższe są piksele: warstwy przezroczystości, MSAA z teksturami HDR i pełnoekranowe
  przebiegi. Nowy efekt pełnoekranowy wymaga pomiaru.
- MSAA zostaje co najmniej 2. Bez niego kępy liści i trawa wracają do ziarna, a zysk jest mały.
- Nowe postacie i modele na telefon mają tekstury najwyżej 1024. Pixa i Patcha zmniejsza
  `tools/liteCharacters.py`; trzeba go uruchomić po każdej zmianie `Pix.glb` albo `Mol.glb`.
- Modele i shadery wczytują się za ekranem startowym. W trakcie gry wolno tylko dokładać małe porcje
  przez `frameQueue`.
- Utrata karty graficznej zapisuje grę i wczytuje ją od nowa, najwyżej raz na minutę (`src/launch.ts`).

## Świadomie odłożone

Tekstury KTX2 zmniejszyłyby pamięć karty cztery do sześciu razy, ale wymagają kodera, dekodera WASM
w plikach gry i nowego wczytywania tablic tekstur, a kompresja psuje normalne na gładkich obudowach. Warto
do nich wrócić, gdy pomiar na telefonie pokaże braki pamięci.
