# KERNEL: Restore

A neon isometric browser game. You are **Pix**, a deleted program who wakes up in the system's Recycle Bin
with no memory. Part 1, Chapter 1: **The Bin**.

Play on a phone (portrait) or a PC (full browser window). Tap or click where Pix should go, or use the keyboard / on-screen controller.

## Run locally

Requirements: [Node.js](https://nodejs.org) LTS (22 or newer).

```bash
npm install
npm run dev      # opens a local dev server, usually http://localhost:5173
npm run build    # production build into dist/
npm run preview  # serve the production build
```

## Controls

| Action | PC | Phone |
| --- | --- | --- |
| Move | WASD / arrow keys, or click on the ground | Tap on the ground, or the joystick |
| Use / talk | E or Enter, or click the object | Tap the object, the prompt, or USE |
| Dialog choices | 1-5, or W/S + E, or click | Tap a choice |
| Dash | Space or Shift | DASH button |
| Missions | J or tap the Missions tile | Missions tile |
| Inventory | I | Inventory tile |
| Menu | Esc | ☰ button |
| On-screen controller | C or the controller tile (hidden by default) | Controller tile (shown by default) |

## Tech

- [Phaser 4](https://phaser.io) + TypeScript, built with Vite.
- All graphics are drawn in code at startup (`src/art/`), there are no image files.
- Texts live in `src/i18n/en.ts` (default) and `src/i18n/pl.ts`. Language is switched in Settings.
- Progress is saved in the browser's `localStorage` (`src/systems/state.ts`).

## Project layout

```
src/
  main.ts            game config (540 x 960 portrait frame)
  config.ts          constants (tile size, map size, colors)
  iso.ts             isometric projection helpers
  art/               textures drawn with Canvas 2D
  world/map.ts       the Bin: walls, cave, junk heaps, places of interest
  world/Scanner.ts   the Scanner drone (enemy)
  scenes/            Boot, Menu, Game (world), UI (HUD, dialogs, menus), End
  systems/           save state, quests, dialogs, settings, sound, input
  i18n/              English and Polish texts
```

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`, which builds the game and publishes it to GitHub Pages.
In the repository settings, set **Pages → Source** to **GitHub Actions** once.

## Voices

Dialog lines are spoken with free Microsoft Edge neural voices (English and Polish).
The mp3 files live in `public/voice/` and are made by a script:

```bash
pip install edge-tts
python tools/make_voices.py          # only new or changed lines
python tools/make_voices.py --force  # regenerate everything
```

Run it again after editing dialog texts in `src/i18n/`. Voice volume is in Settings.

## Music

One quiet looping track plays in the background: `public/music/bg_lvl_bin/sub_clair-soft-ambient-634887.mp3`
(from Pixabay, free to use in games). Its volume is in Settings (Music, `−` / `+`, 0 = off; default 3 of 10, barely audible).
Rain is synthesized in code, no file needed.
