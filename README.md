# KERNEL: Restore

<p align="center">
  <a href="https://andrewdul.github.io/KERNEL/">
    <img src="https://img.shields.io/badge/%E2%96%B6%20PLAY%20NOW-in%20your%20browser-00f0ff?style=for-the-badge&labelColor=0b0716" alt="Play now" height="44">
  </a>
</p>

<p align="center">
  A small neon isometric adventure that runs in the browser, on PC and on phones.<br>
  No download, no account. Just open the link and play.
</p>

---

## About the game

You are Pix, a little robot program that was deleted and thrown into the Bin, the place where
the system dumps everything it doesn't need anymore. Somehow you wake up again. Your memory is
gone, you don't know who you were or why someone wanted you erased.

An old program called Mól pulls you out of the junk and patches you up. He knows a way out of the
Bin, but he can't do it alone. So you explore, talk to the weird stuff that lives here, solve a few
puzzles, avoid the Scanners that patrol the dump, and slowly start to figure out what happened to you.

That's all I'm going to say about the story. The rest you find out by playing.

## What you do in the game

- Walk around a big isometric map full of junk, caves, an old office building and some hidden places
- Talk to characters, pick dialog answers and get quests from them
- Sneak past the Scanners. They have a vision cone and they shoot if they see you. Junk heaps block
  their view, and Mól's corner of the Bin is safe
- Solve logic puzzles (binary lock, maths tasks from a slightly crazy calculator robot, and more)
- Collect bits (the money of this world), batteries, energy drinks and random junk you can sell later
- Do side quests if you want, like helping a grumpy printer or finding Mól's lost cats
- Read old logs and files that tell you more about the world

The game is split into levels. Right now chapter 1 (The Bin) is playable from start to end.

## Controls

**PC**

| Action | Keys |
| --- | --- |
| Move | WASD or arrow keys, or click on the floor |
| Dash | Space / Shift, or double click on the floor |
| Use / talk | E or Enter, or click an object and press the action button |
| Missions | J |
| Inventory | I |
| Minimap | M |
| On-screen controller | C |
| Menu | Esc |
| Dialog | Space / E to go on, 1 to 7 or arrows to pick an answer |

**Phone**

- Tap the floor to walk there, double tap to dash
- Tap an object to select it, then use the button at the bottom
- There is also an on-screen joystick if you prefer that (you can hide it)

## Settings

- Language: English or Polish (all dialogs are in both)
- Sound effects on or off
- Voice volume for the spoken dialogs (100%, 50%, off)
- Background music volume, from off up to 10. By default it's really quiet on purpose
- Fullscreen, minimap, on-screen controller

The game saves by itself in your browser, so you can close it and come back later.

## Other stuff worth mentioning

- The weather changes on its own. Sometimes it rains in the Bin (you can hear it, a bit muffled when
  you're inside a cave or a building)
- Every dialog line is voiced, in English and in Polish
- Your progress on side quests stays even if the Scanners get you and the level restarts

## Status

The game is still in development. Chapter 1 is done and I keep adding things to it. More levels
are planned, together with a shop, upgrades for Pix and new enemies.

If you find a bug or something feels off, feel free to open an issue.

---

## Tech

I wanted the whole thing to load fast and work everywhere, so it's a plain web game.

- **Phaser 4** as the game engine
- **TypeScript** for all of the code
- **Vite** for the dev server and the build
- **Canvas 2D** for almost all of the art. The map, walls, junk, props and most characters are drawn
  in code when the game starts, so there are very few image files
- **Pix** is the exception, he uses sprite sheets (idle, walk and dash in 4 directions)
- **Microsoft Edge neural voices** through the `edge-tts` Python package for the spoken dialogs.
  The mp3 files are made once by a script and shipped with the game
- **Web Audio API** for the sound effects and the rain, they are synthesized, not recorded
- **localStorage** for saves and settings
- **GitHub Actions + GitHub Pages** for hosting. Every push to main builds the game and puts it online

Some things that are done by hand instead of using a plugin:

- isometric rendering and depth sorting (so you can walk behind things and get an outline when hidden)
- A* pathfinding for click / tap to move
- the dialog system with choices, the quest list and the inventory
- the Scanner AI (patrol, chase, search, shoot)

## Running it locally

You need Node.js (LTS) installed.

```bash
git clone https://github.com/AndrewDul/KERNEL.git
cd KERNEL
npm install
npm run dev
```

On Windows you can also just double click `start-game.bat`.

To make a production build:

```bash
npm run build
```

The output goes to `dist/`.

### Voices

If you change any dialog text in `src/i18n/`, run this to generate the new voice files:

```bash
pip install edge-tts
python tools/make_voices.py           # only new or changed lines
python tools/make_voices.py --force   # everything again
```

## Project structure

```
src/
  art/        everything drawn in code (floor, walls, props, characters)
  scenes/     Boot, Menu, Game, UI (HUD, dialogs, windows) and End
  systems/    save state, quests, dialogs, settings, sound, music, voices
  world/      the map of the Bin and the Scanner enemy
  i18n/       English and Polish texts
public/
  assets/     Pix sprite sheets
  music/      background music
  voice/      generated voice lines
tools/        voice generator script
```

## Credits

- Game design, story and code: [AndrewDul](https://github.com/AndrewDul)
- Pix sprite sheets: KERNEL Pix Animation Pack
- Background music: "Soft Ambient" by Sub Clair, from Pixabay (Pixabay Content License)
- Voices: Microsoft Edge text to speech
