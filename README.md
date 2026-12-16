# KERNEL 3D

Jednoosobowa gra 3D w przeglądarce, tworzona od zera w Babylon.js i TypeScript.
Obecnie projekt zawiera tylko stronę kontrolną, która sprawdza start silnika i zmianę rozmiaru płótna.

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
- `incoming/` – paczki ZIP do sprawdzenia, pomijane przez Git

## GitHub Actions

- `ci.yml` sprawdza projekt po każdym pushu na `main`. Niczego nie publikuje.
- `pages-manual.yml` publikuje na GitHub Pages wyłącznie po ręcznym uruchomieniu i wpisaniu
  `PUBLIKUJ`. Zastępuje wtedy stronę dostępną pod `/KERNEL/`.
