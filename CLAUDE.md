# KERNEL 3D

- **Oficjalne imiona zatwierdzone przez Andrzeja (25 grudnia 2026): Patch i Hex.** Patch to dawny Mól, a Hex to dawna
  Szóstka (Handlarka). Mól i Szóstka to już tylko nazwy robocze: nie mogą wrócić do tekstów gry ani dokumentacji.
  - Odmiana: Patch, Patcha, Patchowi, Patchem, Patchu. Hex jest kobietą i się nie odmienia („Sklep Hex”, „z Hex”).
  - „Handlarka” to zawód Hex, a nie imię. Pix, Echo, Host i VAULT-07 zostają bez zmian.
  - Identyfikatory w kodzie, pliki i zapisy zachowują stare nazwy (`mol`, `Mol.glb`, `merchant`, `Merchant.glb`). Nie
    zmienia się ich, bo korzystają z nich zapisy gry i zatwierdzone modele. Pilnuje tego `tests/names.test.ts`.
- Przed **każdą** pracą nad postaciami (model, tekstury, ruch, render, wygląd w grze) przeczytaj wszystkie trzy:
  [CHARACTER_ART_DIRECTION.md](docs/art/CHARACTER_ART_DIRECTION.md),
  [CHARACTER_PIPELINE.md](docs/art/CHARACTER_PIPELINE.md) i
  [APPROVED_CHARACTER_RENDERING_STANDARD.md](docs/art/APPROVED_CHARACTER_RENDERING_STANDARD.md).
  - Pix, Echo, Hex (Merchant, dawniej robocza Szóstka) i Host (Innkeeper) oraz metody, którymi powstali, to zatwierdzony poziom jakości.
  - Nowe postacie mogą mieć inne sylwetki, charaktery, kolory i funkcje. Jakość konstrukcji, realizm materiałów,
    wykończenie powierzchni i render muszą być takie same.
  - Nie upraszczaj zatwierdzonego standardu artystycznego bez wyraźnej zgody reżysera artystycznego (Andrzeja).
  - Nie nadpisuj zatwierdzonych modeli, tekstur ani renderów. Sprawdza to `node tools/characters/approved.ts`.
- Zmiany sprawdza `npm run check` (lint, testy i kompilacja).
- Przed zmianą obrazu, roślin, światła albo wydajności przeczytaj
  [docs/art/ENVIRONMENT_ART_DIRECTION.md](docs/art/ENVIRONMENT_ART_DIRECTION.md) i
  [docs/engineering/RENDERING_ARCHITECTURE.md](docs/engineering/RENDERING_ARCHITECTURE.md). Granice dla
  telefonów są w [MOBILE_PERFORMANCE_BUDGET.md](docs/engineering/MOBILE_PERFORMANCE_BUDGET.md), a sposób
  pomiaru w [GRAPHICS_TESTING.md](docs/engineering/GRAPHICS_TESTING.md). Stan prac: [GRAPHICS_OVERHAUL_PROGRESS.md](docs/engineering/GRAPHICS_OVERHAUL_PROGRESS.md).
