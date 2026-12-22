# KERNEL 3D

Jednoosobowa gra 3D w przeglądarce, tworzona od zera w Babylon.js i TypeScript.
Pix chodzi po mapie The Bin, na której żyją Mól, sześć mechanicznych kotów i sześć patrolujących MEDUS.
Gra ma rozdział 1 z misją główną i pobocznymi, dialogi po polsku i angielsku, menu oraz zapis
postępu w przeglądarce. Pix budzi się w domu Móla, gdzie przy lewej ścianie stoi biurko z komputerem.

## Sterowanie

| Działanie | Komputer | Telefon |
| --- | --- | --- |
| ruch | kliknięcie lub przytrzymanie, WASD, strzałki | dotknięcie lub przytrzymanie |
| bieg | przycisk „Bieg” albo Ctrl lub Shift | przycisk „Bieg” |
| akcja | kliknięcie przedmiotu, E albo cyfra przy przycisku | dotknięcie przedmiotu lub przycisku |
| misje | J | przycisk celu u góry |
| menu | Esc | przycisk menu u góry |
| zoom | kółko myszy | dwa palce |

Przytrzymany Ctrl lub Shift działa do puszczenia, a krótkie naciśnięcie włącza bieg na stałe.
Ctrl+W zamyka kartę i strona nie może tego zablokować, dlatego do biegu z WASD wygodniejszy
jest Shift. Język i jakość grafiki zmienia się w ustawieniach.

## Skala i kamera

Wielkość postaci i przedmiotów ustawia się w `src/game/gameScale.ts`, osobno dla Pixa, Móla,
kotów, Medus, strażnika, biurka, przedmiotów i modułu Przywróć. Mapa i kontener zostają
w skali plików. Kod sam dopasowuje do tych liczb kolizje, kroki, siadanie, wysokość lotu
Medus i zasięgi akcji, a prędkości ruchu się nie zmieniają.

Kamera wyprzedza ruch Pixa o 10% ekranu w marszu i o 15% w biegu (`LOOK_AHEAD`
w `src/game/cameraRig.ts`). Tam też są granice zoomu (`ZOOM`). Podłoga w pomieszczeniach
jaskiń jest suchsza niż na zewnątrz (`INDOOR_FLOOR` w `src/game/surfaceMaterial.ts`).

## Karta graficzna

Na laptopie z dwiema kartami przeglądarka może używać słabszej, zintegrowanej. W Windows
zmienia się to w Ustawienia > System > Ekran > Grafika: trzeba dodać przeglądarkę, wybrać
wysoką wydajność i uruchomić ją ponownie.

## Uruchomienie w Windows

Wymagany jest Node.js 24 LTS. W Windows PowerShell używaj `npm.cmd`, ponieważ domyślna
polityka wykonywania skryptów może blokować `npm`.

```powershell
Set-Location -LiteralPath 'D:\Code\Games\KERNEL_3D'
npm.cmd ci
npm.cmd run dev
```

Adres: <http://localhost:5173/KERNEL/>. Serwer zatrzymuje Ctrl+C.

## Polecenia

| Polecenie | Działanie |
| --- | --- |
| `npm.cmd run dev` | serwer deweloperski, port 5173 |
| `npm.cmd run typecheck` | kontrola typów |
| `npm.cmd run lint` | ESLint |
| `npm.cmd run test` | testy Vitest |
| `npm.cmd run build` | kontrola typów i wersja produkcyjna w `dist/` |
| `npm.cmd run preview` | podgląd wersji produkcyjnej: <http://localhost:4173/KERNEL/> |
| `npm.cmd run check` | lint, testy i budowanie |

## Foldery

- `src/` – kod
- `tests/` – testy
- `public/assets/` – zasoby gry, w tym modele GLB w `public/assets/models/`
  Komputer używa mapy `The_Bin.glb`, a telefon i niższe jakości `The_Bin_Lite.glb`.
  Plik `The_Bin_Collision.glb` służy tylko do ruchu.
- `src/game/population.config.ts` – liczba i trasy MEDUS, wysokość lotu, prędkości, obszar
  spacerów Móla oraz położenie strażnika i kontenera, a także lista `CATS`: miejsce startu, promień
  spacerów i charakter każdego kota od `CAT_01` do `CAT_06`
- `src/game/npc/` – zachowanie postaci, `src/game/props/` – kontener,
  `src/game/animation/` – odtwarzanie i mieszanie klipów
- `src/game/home/` – biurko Móla: ekran monitora, pisanie, siadanie, szuflady, lampka i kubek
  oraz meble obu pokoi. Położenie każdego mebla jest w `homeLayout.ts`, ruch drzwi i szuflad
  w `furniture.ts`, światła w `homeRoom.ts`, a scenki Pixa i Móla w plikach `*Scripts.ts`.
  Szafa połączeniowa zgłasza zdarzenie `escape_ready`, a książka na regale `book_collected`.
- `tools/packMolHome.ts` – składa modele mebli z paczki źródłowej w `Mol_Home.glb`
  i `Mol_Home_Lite.glb`. Gra go nie używa.
- `src/game/scrap/` – sterty elektrośmieci w strefach Z01–Z17. Rozmieszczenie i kolizje są
  w `public/assets/models/the-bin/zones.json`. Modele leżą w dwóch katalogach obok, `assets/`
  i `quality-lab/`, bo atlasy obu paczek mają te same nazwy, ale inną zawartość.
- `src/game/devices/` – drukarka, kalkulator, trzy automaty i cztery ekrany. Stałe miejsca są
  w `devices.config.ts`. `ledger.ts` pilnuje, żeby chip i wydruk dało się odebrać tylko raz.
  Misja podłączy się przez `dispense`, `feed`, `onPayout` i `onPrint`. W trybie deweloperskim
  działa podgląd z konsoli: `kernelDevices.dispense('VENDING_01', 'test-1')` oraz
  `kernelDevices.feed('test-1')`.
- `tools/importTheBin.ts` – kopiuje modele obu paczek bez zmian i zapisuje `zones.json`:
  `node tools/importTheBin.ts <folder Assets> <folder Quality Lab>`. Gra go nie używa.
- `src/game/story/` – misje, stan i zapis gry, przedmioty fabularne (`places.ts` to ich miejsca)
- `src/i18n/` – teksty: `pl.ts` i `en.ts` mają te same klucze
- `src/ui/` – menu, ustawienia, dialogi, misje i przyciski na ekranie
- `incoming/` – paczki ZIP do sprawdzenia, pomijane przez Git

## GitHub Actions

- `ci.yml` sprawdza projekt po każdym pushu na `main`. Niczego nie publikuje.
- `pages-manual.yml` publikuje na GitHub Pages wyłącznie po ręcznym uruchomieniu i wpisaniu
  `PUBLIKUJ`. Zastępuje wtedy stronę dostępną pod `/KERNEL/`.
