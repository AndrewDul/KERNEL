# KERNEL 3D

- Przed **każdą** pracą nad postaciami (model, tekstury, ruch, render, wygląd w grze) przeczytaj wszystkie trzy:
  [CHARACTER_ART_DIRECTION.md](docs/art/CHARACTER_ART_DIRECTION.md),
  [CHARACTER_PIPELINE.md](docs/art/CHARACTER_PIPELINE.md) i
  [APPROVED_CHARACTER_RENDERING_STANDARD.md](docs/art/APPROVED_CHARACTER_RENDERING_STANDARD.md).
  - Pix, Echo, Szóstka (Merchant) i Host (Innkeeper) oraz metody, którymi powstali, to zatwierdzony poziom jakości.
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
