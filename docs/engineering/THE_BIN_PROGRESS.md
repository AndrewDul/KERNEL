# The Bin: rejestr postępu zlecenia ośmiu etapów

> **Imiona.** Od 25 grudnia 2026 oficjalne imiona to Patch (nazwa robocza: Mól, pliki `Mol*`) i Hex (nazwa robocza:
> Szóstka albo Handlarka, pliki `Merchant*`). Starsze rendery, źródła i zlecenia używają nazw roboczych.

Zlecenie: `C:\Users\andrz\Documents\ChatGPT\KERNEL\scratchlib\binbrief\KERNEL_The_Bin_Opus_5_6.txt`
(plansze `KERNEL_OWL.png` i `KERNEL_EMP.png` obejrzane 2026-12-24). Bez commitów, pushowania i publikacji.

## Stan bazowy (2026-12-24)

- Gałąź `main`, commit `a6b0d37`, drzewo robocze czyste. Ten commit jest kopią bezpieczeństwa plików z Git.
- Lint, testy i kompilacja przechodzą. `node tools/characters/approved.ts`: 62 z 62 bez zmian.
- Sprawdzanie szybciej, równolegle: `npm.cmd run lint`, `npm.cmd run test`, `npm.cmd run build`.

## Etapy

| Etap | Stan |
| --- | --- |
| 1 Przedmioty i zapis | gotowy, `src/game/items/*` |
| 2 Komputer i telewizor | gotowy; odświeżenie w połowie ruchu i śmierć z ładunkiem sprawdzone w grze |
| 3 Modele i animacje | gotowy; 15 urządzeń rozebranych i złożonych w grze bez zgubionej części, diagnostyka i wgrywanie w `bin/station.ts` |
| 4 Zrzuty i Medusy | gotowy, `bin/drops.ts`, `bin/dropRules.ts`, `bin/danger.ts`, `npc/medusaBrain.ts` |
| 5 Konstrukcje i powerbank | gotowy; trzy przepisy zbudowane w grze, handel `village/villageBag.ts`, powrót `chapter.ts` |
| 6 Sowa | gotowy, `owl/*`, model `tools/hero/owl.py` |
| 7 EMP | gotowy, `emp/*`, model `tools/hero/emp.py` |
| 8 Arcade | gotowy, `arcade/*`, `ui/arcadePanel.ts`, model `tools/hero/arcade.py` |

Zaszyfrowany dysk nie ma klucza (decyzja Andrzeja): podpina się go do komputera Patcha (`items/disk.ts`, `bin/station.ts`) i zostaje zwykłym `openDisk`, na który kiedyś trafi oprogramowanie robota.
Skrzynie z elektroniką są tylko w zrzutach (`CRATE` w `salvage/spots.ts`), otwiera się je na miejscu.

Nie sprawdzono: prawdziwy telefon, całe przejście gry od nowego zapisu jednym ciągiem, wygrana w minigrach w przeglądarce.
Zdjęcia: `incoming/The_Bin_osiem_etapow` (poza Git). Znana uwaga: klapa sowy odkłada się obok, a nie wisi na zawiasie.

## Jak to jest zbudowane

- Modele: `py -3.11 tools/salvage/build.py [nazwa]` pisze do `public/assets/models/salvage` i `src/game/salvage/files.json`.
  Potrzebuje paczki `incoming/KERNEL_The_Bin_Quality_Lab` i g++.
- Sowa i EMP: `cd tools/hero; ./r.sh owl bake` (tekstury), `./r.sh owl glb` (modele), `./r.sh owl podglad`; źródła i podgląd w `KERNEL_3D_zrodla/odzysk`.
- Podgląd i ikony: `npm.cmd run dev`, adres `?odzysk`, konsola `kernelSalvage.icon('ram')`, `kernelSalvage.sheet(...)`.
- Rzeczy: `items/defs.ts` (katalog), `store.ts` (jedno pole `at` = jedno miejsce), `bag.ts` (czynności), `binState.ts` (zapis `bin`).
- Zależności części: `salvage/graphs.ts`, reguły `work.ts`, wygląd `looks.ts`, stół `bench.ts` + `workshop.ts`, sterty `scavenger.ts` + `spots.ts`.
- Kamera zbliżeń: `CameraRig.orbit` i `framing.ts`. Głowa Pixa jest zawsze prawdziwa.
- Całość spina `src/game/bin/binLife.ts`. Zdarzenia dźwięku: `audioEvents.ts`.
- Teksty PL i EN obok siebie: `src/i18n/binItems.ts`, `binWork.ts`, `binPlay.ts`.

## Następny krok

Ocena Andrzeja: ceny, czasy, promienie i położenia to wartości robocze w `EMP`, `OWL`, `DROPS`, `NOISE`, `PURSUIT`, `HEALTH`.

## Zlecenie z 24 grudnia 2026 (drukarka, gabinet, VAULT-07, nogi Patcha, radio)

Stan roboczy. „Działa” znaczy: obejrzane w grze, a nie tylko napisane.

| Etap | Stan |
| --- | --- |
| Prawdziwa głowa, kadry, warsztat, automat | działa |
| Dziennik i misje: zwarty układ | działa |
| Reguły wątków (`story/arc.ts`), migracja, teksty (`i18n/binStory.ts`) | działa, `tests/arc.test.ts` |
| Praca poza stołem (`Bench.workAt`, `story/sitePlace.ts`), miernik, składanie z planu | działa |
| Drukarka: 3 kartki, 3 wydruki, tusz (`story/printerQuest.ts`, `devices/printer*.ts`) | działa |
| EMP i moduł z planu, program z komputera Patcha (`bin/station.ts`) | działa |
| Korytarz i gabinet (`office/*`, `story/officeQuest.ts`, `tools/salvage/office.py`) | działa; korytarz x 44,5–46,9 / z 16,2–45, gabinet x 44,5–57 / z 45–57 |
| Skan i misja pamięci (`ui/scanPanel.ts`, `story/scan.ts`, `story/molQuest.ts`) | działa |
| VAULT-07 (`story/vaultQuest.ts`), ładowarka (`story/chargeStation.ts`), chód Strażnika (`npc/wardenWalk.ts`) | działa; mocny pakiet sprawdzony tylko na kontrolowanym zapisie, bo wieś go jeszcze nie daje |
| Nogi Patcha (`story/legsScene.ts`, `home/legScripts.ts`, `npc/molLegs.ts`, `tools/salvage/mol_legs.py`) | działa, także we wsi |
| Kontener (`story/frameQuest.ts`, `tools/salvage/stations.py`) | działa |
| Sześć poleceń (`npc/molCompanion.ts`, `story/molOrders.ts`) | działa |
| Radio (`bin/radio.ts`) | działa: pierwsza scena, stawianie, zniszczenie; ulepszenia w panelu stołu |
| Kalkulator (`devices/calculatorPuzzle.ts`) | napisane, testy przechodzą |

Klucz do zapisu: pole `arc` w stanie gry i miejsca `site` w magazynie (terminal, wnęka, biodra).
Dowody: `incoming/The_Bin_kontrola/po`.

### Kontrola końcowa (2026-12-24, po południu)

- Przejście od nowej gry do wsi i powrót: skrypt używał prawdziwych interakcji, flag stanu nie zmieniał, a chodził po prawdziwych trasach.
- 552 testy, lint i wersja produkcyjna bez błędów. Zatwierdzone postacie: 62 z 62 bez zmian.
- Czas klatki w jaskini Patcha: 15,8 ms przed i po (mediana, 1366×768, ten sam laptop). Po drodze było 17,5 ms: HUD co klatkę zapisywał atrybut `hidden`, co liczyło style od nowa. Służy do tego teraz `setHidden` w `ui/dom.ts`.
- Dalekie rzeczy nie trafiają już do mapy cieni (`lighting.ts`, `#isNear`), a modele z `salvage/library.ts` podlegają odrzucaniu poza kadrem.
- Korytarz: klik trafiał w wyciętą hałdę (`world.visibleHeight` pomija teraz `isCut`), a Patch blokował przejście (`population.ts`, `molCompanion.ts`, `#sideStep`).
- Obrazki mapy zostają bez zmian. Nowy wypiek ma identyczne wysokości, a `kernelBakeMap()` rysuje teraz przepalone odbicia, więc przed następną zmianą terenu trzeba naprawić `dev/mapBaker.ts`.
- Nie sprawdzono: fizyczny telefon, Strażnik w wąskim przejściu, mocny pakiet poza kontrolowanym zapisem.

### Uwagi Andrew z 24 grudnia, wieczór

- **Gabinet był niedostępny.** Ścianka jaskini C03 na z = 16,3 zamykała próg, a skrypt przejścia wchodził przez przypadkową dziurę w zachodniej ścianie korytarza przy z = 42. Próg otwiera pierwszy wpis `CUTS`, dziurę zamyka `hallStructure`, a `intoHall` przyciąga kliknięcia na środek korytarza. Pilnują tego dwa testy w `tests/theBin.test.ts`.
- Dojście fizycznym krokiem z domu Patcha sprawdzone do 154 miejsc (interakcje, sterty, bity, miejsca misji), przed otwarciem kontenera i po nim.
- **Stół warsztatowy: widok oczami Pixa** (wybór Andrew: wersja A). `animation/ownEyes.ts` zostawia same ręce, `ui/blink.ts` zasłania zmianę kadru, `EYE_VIEW` i `isGrounded` w `framing.ts` ustawiają kadr. Pix stoi na taborecie (`BenchSet.stands`), żeby nogi nie wchodziły na blat. Terminal, Strażnik i nogi Patcha mają nadal kadr z boku, bo to scenki.
- **Dziennik:** każdy wpis ma obrazek z `public/assets/icons/journal` (zdjęcia z gry). Optyma i K-7 mają sylwetki, bo ich wygląd nie jest ustalony.
- **Ekwipunek:** ta sama zwarta skala co dziennik, siatki przewijają się osobno.
