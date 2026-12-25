# Postacie fabularne: pliki, rig, ruchy i użycie w grze

> **Imiona.** Od 25 grudnia 2026 oficjalne imiona to Patch (nazwa robocza: Mól, pliki `Mol*`) i Hex (nazwa robocza:
> Szóstka albo Handlarka, pliki `Merchant*`). Starsze rendery, źródła i zlecenia używają nazw roboczych.

Standard wyglądu jest w [CHARACTER_ART_DIRECTION.md](CHARACTER_ART_DIRECTION.md), a zatwierdzone wartości, spis
plików i studio renderów w [APPROVED_CHARACTER_RENDERING_STANDARD.md](APPROVED_CHARACTER_RENDERING_STANDARD.md).

## Pliki

| Miejsce | Zawartość |
| --- | --- |
| `tools/characters/` | skrypty, z których powstaje wszystko poniżej |
| `KERNEL_3D_zrodla/postacie/<Nazwa>.blend` | edytowalny model: trzy LOD, szkielet z uchwytami IK, wszystkie akcje |
| `KERNEL_3D_zrodla/postacie/tekstury/` | atlasy 4096 oraz wersje 2048 i 1024 |
| `public/assets/models/characters/<Nazwa>.glb`, `_LOD1.glb`, `_LOD2.glb` | warianty do gry |
| `public/assets/models/characters/<Nazwa>_Clips.glb` | ruchy bez siatek, wspólne dla wszystkich wariantów |
| `public/assets/models/characters/<Nazwa>.json` | opis ruchów |
| `public/assets/models/characters/Bit.glb` | chip z gry w dłoni handlarki |

`<Nazwa>` to `Echo`, `Merchant` albo `Innkeeper`.

## Budowanie

Potrzebny jest Blender 5.3. W folderze `tools/characters`:

```
./r.sh echo bake            # atlas 4096 i wersje do gry
./r.sh echo glb             # modele, ruchy i opis
./r.sh echo glb klipy=1     # same ruchy
./r.sh echo blend           # plik .blend
./r.sh echo podglad         # podgląd roboczy na teksturach próbnych
./r.sh echo arkusz clips=Echo_Walk   # plansza klatek ruchu
```

`bake`, `glb` i `blend` nadpisują pliki. Echo, Hex i Host są zatwierdzeni, więc nie uruchamia się ich dla tych
postaci bez decyzji reżysera artystycznego. Czy nic się nie zmieniło, sprawdza `node tools/characters/approved.ts`.

Zmienna `KARTA=1` liczy na karcie graficznej, a `SZYBKO=1` rysuje podgląd w EEVEE. Kształt każdej postaci opisuje
jej plik (`echo.py`, `merchant.py`, `innkeeper.py`), a ruchy `clips_*.py`. Wspólne są `shapes.py` (bryły),
`body.py` (części i zapis GLB), `robot.py` (dłonie, stawy), `paint.py` (materiały), `motion.py` i `acting.py` (ruch).

## Układ i szkielet

Oś Y w górę, przód +Z, lewa strona postaci +X. Początek układu leży między stopami. Kości nie mają obrotu
spoczynkowego. Skala w grze to `GAME_SCALE.characters` = 2.

Punkty mocowania: `Socket_Hand_L`, `Socket_Hand_R`, `Socket_Overhead`, `Socket_Chest`, `Socket_Back`,
u Echo `Socket_Lantern`, u karczmarza `Socket_Tap`, `Socket_Lever`, `Socket_Mug_Handle`, `Socket_Mug_Top`.

W pliku .blend uchwyty `CTRL_Hand_*`, `CTRL_Foot_*` i `CTRL_Pole_*` działają po ustawieniu właściwości `IK_*` na 1.
Do gry trafia ruch zapisany klatka po klatce (30 na sekundę) na samych kościach.

## Opis ruchu w JSON

| Pole | Znaczenie |
| --- | --- |
| `loop`, `duration` | pętla i czas w sekundach |
| `emotion` | mina na czas ruchu |
| `face` | zmiany miny w trakcie: `[sekunda, mina]` |
| `speed` | prędkość marszu w jednostkach pliku, przy której stopy się nie ślizgają (w grze ×2) |
| `turn` | obrót w stopniach, który podczas ruchu wykonuje `StoryCharacter` |
| `markers` | zdarzenia `[sekunda, nazwa]`, na przykład `stream_start`, `serve`, `item_show` |
| `shows` | rekwizyty widoczne w ruchu: `Mug`, `Stream`, `Drop` |
| `hand` | dłoń, w której jest towar |
| `pinch` | towar jest między kciukiem a palcem wskazującym, a nie na dłoni |
| `counter` | ruch wymaga lady: 0,94 m wysokości, brzeg 0,69 m przed środkiem postaci |
| `layer` | ruch samych oczu, nakładany na inny |

## Użycie w kodzie

```ts
const bytesOf = downloadModels(characterFiles('innkeeper', quality.name), () => undefined);
const assets = await loadCharacter('innkeeper', quality.name, bytesOf, scene);
const host = new StoryCharacter(assets, scene, () => atmosphere, GAME_SCALE.characters);

host.play('Innkeeper_PourBeer');
host.onMarker = (marker) => { /* serve: kufel stoi na ladzie */ };
host.emotion = 'Happy';           // undefined przywraca minę z ruchu
host.gaze.isAttentive = true;     // patrzy bez przerw, na przykład w rozmowie
host.update(elapsed, heightInPixels, pixEyes);   // co klatkę; undefined poza kadrem
```

`Routine` prowadzi stojącą postać: spoczynek z przypadkowymi przerywnikami, powitanie Pixa i obracanie się do niego.
Nie zawiera rozmów ani zadań. We wsi postacie ustawia `src/game/village/villagers.ts`, który wczytuje
wszystkie za ekranem startowym (`preload`) i raz rysuje je na próbę (`rehearse`), żeby gra się potem nie zacinała.

Nową postać dodaje się w `cast.ts` (wymiary, osobowość), `expressions.ts` (miny) i `files.ts` (rozmiary plików).

## Podgląd postaci

Tylko w trybie deweloperskim: `npm.cmd run dev`, a potem `http://localhost:5173/KERNEL/?postacie`. Adres może wskazać
postać (`?postacie=echo`) i jakość (`&grafika=low`). Klawisz H chowa panel. Przeciąganie obraca kamerę, kółko
przybliża, a prawy przycisk przesuwa kadr w pionie.

W konsoli `kernelViewer.photo(1600, 1000, { who: 'echo', light: 'pora dnia', hour: 22 })` zwraca zdjęcie, a
`kernelViewer.sheet(...)` planszę kilku ujęć.

Plansze w tych samych warunkach co zatwierdzone robi z katalogu projektu `node tools/characters/studio.ts wszystkie`.
Podgląd otwarty ręcznie ma barwy dzisiejszej wsi, a `&barwy=zatwierdzone` w adresie włącza te ze zdjęć wzorcowych.
