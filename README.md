# KERNEL 3D

> The system log says you’ve been deleted. So why are you still running?

KERNEL is a single-player 3D adventure game built with Babylon.js and TypeScript. You can play it in a browser on a computer, phone or tablet.

You play as Pix, a program that wakes up in Patch’s home deep inside the Recycle Bin. In **Chapter 1: The Bin**, talk to Patch, check the computer on the desk by the left wall and look for a way out.

Six MEDUSA scanners patrol the Bin. If one spots Pix while scanning, it aims and fires a laser that takes 5 of Pix’s 100 life points. Run out of the red circle to escape. If Pix runs out of life, you can resume the game: Patch puts Pix back together at home, with full life, all items and all progress. Each battery restores 40 points, and you can find five of them in the caves.

Keep an eye out for Patch’s six mechanical cats, too. You’ll know them by the way they meow in binary.

The first chapter has a main quest and side quests. Your browser saves your progress. Open **Settings** to switch between English and Polish or change the graphics quality.

## Controls

| Action | Keyboard and mouse | Touchscreen |
| --- | --- | --- |
| Move | Use WASD or the arrow keys. You can also click or hold the left mouse button. | Tap to move or hold your finger down to keep moving |
| Run | Press Shift or Ctrl, or click **Run** | Tap **Run** |
| Dash | Press Space or click **Dash** | Tap **Dash** |
| Heal | Press H, click **Heal**, or use a battery from the inventory | Tap **Heal** |
| Interact | Walk up to something, choose its name tile, then choose an action. Press E or the number shown on a tile, or click it. | Tap the name tile, then tap an action |
| Walk up to a character | Click the character | Tap the character |
| Open the inventory | Press I | Tap **Menu**, then **Inventory** |
| Open the Quest Log | Press J | Tap **Menu**, then **Quest Log**, or tap the current objective |
| Open the full map | Click the minimap or open the **Map** tab | Tap the minimap or open the **Map** tab |
| Show or hide the minimap | Press M | Tap **Map** next to the minimap |
| Move the minimap to another corner | Click the button next to the minimap | Tap the button next to the minimap |
| Open the main menu | Press Esc | Tap **Menu**, then **Main Menu** |
| Return to the game | Press Esc or click **Return** | Tap **Return** |
| Zoom | Scroll the mouse wheel | Pinch with two fingers |
| Return to the default zoom | Press K | Tap **Menu**, then **Camera** |

Hold **Shift** or **Ctrl** to run until you release the key. Tap either key to switch running on or off. If you use WASD, choose **Shift** because **Ctrl+W** can close the browser tab.

The three-line **Menu** hologram in the top right corner shows and hides the inventory, Quest Log, camera and main menu buttons.

A dash is a short leap forward. You can dash again after two seconds.

Objects have light blue tiles and characters have greenish ones. The bottom row shows everything nearby, and the row above it shows the actions of the object you chose. On a touch screen, swipe either row. On a computer, a “…” tile appears only when the tiles don’t fit. When you choose a character’s name, the character stops and waits for you to pick an action.

## Run the game locally

You’ll need **Node.js 24** and a copy of this repository. Open a terminal in the folder that contains `package.json` and run the following commands.

```sh
npm ci
npm run dev
```

On Windows, PowerShell may block the `npm` script. If that happens, use `npm.cmd` instead.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open <http://localhost:5173/KERNEL/> in your browser. Press **Ctrl+C** in the terminal to stop the server.

### If the game runs slowly

The game lowers the resolution and turns off its most demanding effects when your graphics card can’t keep up. If it still runs slowly, try a lower graphics quality in **Settings**. The game saves your progress before it reloads.

If your Windows laptop has two graphics cards, your browser may be using the integrated one. Go to **Settings → System → Display → Graphics**, select or add your browser, choose **High performance** and restart the browser.

## Development commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server on port 5173. |
| `npm run typecheck` | Checks the TypeScript code for type errors. |
| `npm run lint` | Checks the code with ESLint. |
| `npm run test` | Runs the tests with Vitest. |
| `npm run build` | Checks the types and builds the game in `dist/`. |
| `npm run preview` | Serves the latest build at <http://localhost:4173/KERNEL/>. |
| `npm run check` | Runs the linter and tests, then builds the game. |

## Project structure

| Path | What you’ll find there |
| --- | --- |
| [`src/`](src/) | Game source code. |
| [`src/game/npc/`](src/game/npc/) | How characters move and behave. |
| [`src/game/home/`](src/game/home/) | Patch’s desk, monitor, drawers, lamp and mug, plus the code for sitting down and typing. |
| [`src/game/props/`](src/game/props/) | The Old Container. |
| [`src/game/animation/`](src/game/animation/) | Code that plays and blends animations. |
| [`src/game/story/`](src/game/story/) | Quests, story items, game state and saved progress. [`places.ts`](src/game/story/places.ts) sets the item locations. |
| [`src/game/rebirth/`](src/game/rebirth/) | Scenes in which Pix falls, Patch puts Pix back together and Pix gets up. |
| [`src/game/health.ts`](src/game/health.ts) | Rules for Pix’s life, laser damage and healing. The laser’s range and timing are under `MEDUSA` in [`population.config.ts`](src/game/population.config.ts). |
| [`src/i18n/`](src/i18n/) | English and Polish text. Keep the same keys in `en.ts` and `pl.ts`. |
| [`src/ui/`](src/ui/) | Main menu, inventory, Quest Log, settings, dialogue and on-screen buttons. |
| [`src/ui/stage/`](src/ui/stage/) | The 3D scene behind the menus: Pix, projectors, beams and background. |
| [`public/assets/`](public/assets/) | Game assets, including the [3D models](public/assets/models/). |
| [`tools/`](tools/) | Scripts that build and import models. [`questModels`](tools/questModels/) makes the printer quest items and [`homePlants`](tools/homePlants/) makes the plants in Patch’s home. |
| [`tests/`](tests/) | Automated tests. |
| [`incoming/`](incoming/) | ZIP files awaiting review. Git ignores these files. |

## Game settings for developers

### Characters and objects

In [`population.config.ts`](src/game/population.config.ts), each patrol route adds one MEDUSA scanner. You can change the routes, flight height and speed. This file also sets Patch’s roaming area and the positions of the Warden and the Old Container. The `CATS` list gives each cat, from `CAT_01` to `CAT_06`, a starting point, a roaming radius and a personality.

Use [`gameScale.ts`](src/game/gameScale.ts) to change the size of Pix, Patch, the cats, the scanners and the Warden. You can also resize the desk and its accessories as a group, adjust the size of items you can pick up and change the size of the Restore module. The map and the container keep their original size.

When you resize a model, the game adjusts collision distances, step length, seating position, flight height and interaction range as needed. Movement speeds stay the same.

The full map and the minimap use pictures of the Bin from `public/assets/map`. After you change the terrain or move large objects, start the development server, open the game, run `await kernelBakeMap()` in the browser console and replace the files in that folder with the downloaded ones.

The small moving hologram of Pix in the corner is a set of picture strips in `public/assets/ui/avatar`. After you change Pix’s model, run `await kernelBakeAvatar()` in the same console and replace the strips with the downloaded ones.

### Camera and graphics

- In [`cameraRig.ts`](src/game/cameraRig.ts), `LOOK_AHEAD` controls how far the camera looks ahead of Pix. The view shifts by 10% of the screen when Pix walks and 15% when Pix runs. `ZOOM` sets the starting zoom level and its limits.
- In [`surfaceMaterial.ts`](src/game/surfaceMaterial.ts), `INDOOR_FLOOR` makes the cave floors look drier than the ground outside.
- High graphics quality uses `The_Bin.glb`. Medium and Low use `The_Bin_Lite.glb`. Computers default to High, while phones and tablets default to Low. The game uses `The_Bin_Collision.glb` only to check where characters can move.

## GitHub Actions

- [`ci.yml`](.github/workflows/ci.yml) runs the linter, tests and build on every push to `main`. It does not publish the game.
- To publish the game, run [`pages-manual.yml`](.github/workflows/pages-manual.yml) manually on `main` and enter `PUBLIKUJ` when prompted. This replaces the live version at `/KERNEL/` on GitHub Pages.
