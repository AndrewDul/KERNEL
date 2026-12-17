# KERNEL 3D

Jednoosobowa gra 3D w przeglądarce, tworzona od zera w Babylon.js i TypeScript.
Pix chodzi po mapie The Bin, na której żyją Mól, biały kot i sześć patrolujących MEDUS.
Kontener RESTORE otwiera się po kliknięciu. Nie ma jeszcze misji, dialogów ani zapisu gry.

## Sterowanie

- Komputer: kliknięcie podłogi wysyła tam Pixa, a przytrzymanie prowadzi go za kursorem.
  Działają też WASD i strzałki. Kółko myszy zmienia zoom.
- Telefon: dotknięcie lub przytrzymanie palca prowadzi Pixa, dwa palce zmieniają zoom.
- Kliknięcie kontenera RESTORE otwiera jego drzwi.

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
- `src/game/population.config.ts` – liczba i trasy MEDUS, wysokość lotu, prędkości, obszary
  spacerów kota i Móla oraz położenie strażnika i kontenera
- `src/game/npc/` – zachowanie postaci, `src/game/props/` – kontener,
  `src/game/animation/` – odtwarzanie i mieszanie klipów
- `incoming/` – paczki ZIP do sprawdzenia, pomijane przez Git

## GitHub Actions

- `ci.yml` sprawdza projekt po każdym pushu na `main`. Niczego nie publikuje.
- `pages-manual.yml` publikuje na GitHub Pages wyłącznie po ręcznym uruchomieniu i wpisaniu
  `PUBLIKUJ`. Zastępuje wtedy stronę dostępną pod `/KERNEL/`.
