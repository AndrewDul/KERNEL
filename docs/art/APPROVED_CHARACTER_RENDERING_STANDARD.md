# Zatwierdzony standard wykonania i renderowania postaci

> **Imiona.** Od 25 grudnia 2026 oficjalne imiona to Patch (nazwa robocza: Mól, pliki `Mol*`) i Hex (nazwa robocza:
> Szóstka albo Handlarka, pliki `Merchant*`). Starsze rendery, źródła i zlecenia używają nazw roboczych.

Echo, Hex (Merchant) i Host (Innkeeper) osiągnęły jakość zatwierdzoną przez reżysera artystycznego
23 grudnia 2026. Pix pozostaje pierwotnym wzorem. Ten dokument zapisuje, **jak te postacie naprawdę powstały**:
wartości pochodzą ze skryptów, plików i odczytu działającej sceny.

- Zasady wyglądu: [CHARACTER_ART_DIRECTION.md](CHARACTER_ART_DIRECTION.md).
- Pliki, szkielet, kod gry: [CHARACTER_PIPELINE.md](CHARACTER_PIPELINE.md).
- Przy sprzeczności liczb rozstrzyga kod w `tools/characters/`, a dokument trzeba poprawić.

Nowa postać może mieć inną sylwetkę, charakter, kolory i funkcję. Jakość konstrukcji, materiałów, wykończenia
i renderu musi być taka sama. **Standardu nie wolno upraszczać bez wyraźnej zgody reżysera artystycznego.**

## 1. Zatwierdzone wzory

Pełny spis 62 plików z sumami SHA-256 jest w [approved-characters.json](approved-characters.json).
Sprawdza go `node tools/characters/approved.ts`. Folder `KERNEL_3D_zrodla` leży obok repozytorium i nie
obejmuje go Git, więc wymaga osobnej kopii zapasowej.

| Postać | Model w grze | Źródło | Obraz wzorcowy | Zatwierdzone rendery |
| --- | --- | --- | --- | --- |
| Pix | `public/assets/models/Pix.glb` | brak pliku .blend w projekcie | brak, wzorem jest model | `wspolne_studio.png` |
| Echo | `…/characters/Echo*.glb`, `.json` | `Echo.blend` | `references/echo.png` | `kontrola_echo.png` |
| Hex | `…/characters/Merchant*.glb`, `.json` | `Merchant.blend` | `references/merchant.png` | `kontrola_merchant.png` |
| Host | `…/characters/Innkeeper*.glb`, `.json` | `Innkeeper.blend` | `references/innkeeper.png` | `kontrola_innkeeper.png` |

Pliki .blend i tekstury 4096 są w `KERNEL_3D_zrodla/postacie/`, a rendery w `KERNEL_3D_zrodla/postacie/rendery/`.
Plansze wspólne: `wspolne_studio`, `wspolne_gra`, `pozy`, `wies`, `lod`, `emo`.

**Nie są wzorem** i nie wolno z nich brać jakości ani kształtu:

| Miejsce | Co to jest |
| --- | --- |
| `KERNEL_3D_zrodla/echo`, `handlarka`, `karczmarz` | wcześniejsze modele, zastąpione (także drewniany Host) |
| `KERNEL_3D_zrodla/postacie/podglad` | robocze podglądy z Blendera z różnych etapów |
| `KERNEL_3D_zrodla/postacie/kontrola` | robocze plansze, część ze starymi pozami |
| `KERNEL_3D_zrodla/postacie/tekstury/<Nazwa>_szkic`, `robocze` | tekstury próbne i pamięć podręczna |
| `docs/art/references/*.png` | ilustracje koncepcyjne: cel, a nie dowód wykonania modelu |

## 2. Modelowanie

### Zasada

Nie ma ręcznego rzeźbienia, podziału siatki ani modyfikatora Bevel. Każda część to gładka powierzchnia
matematyczna P(u, v) w `shapes.py`: przekroje (`Ring`) rozpięte na osi albo ścieżce (`Loft`) lub gruba płyta
(`Slab`). Z tej samej powierzchni powstają trzy siatki LOD i tekstury, a normalne liczy się z powierzchni, a nie
z trójkątów. Dlatego krawędzie i odbicia są czyste w każdym wariancie.

Wymiary niżej są w **jednostkach pliku**. W grze postać jest dwa razy większa (`GAME_SCALE.characters` = 2).

### Rozdzielczość krzywizn

| | LOD0 | LOD1 | LOD2 |
| --- | --- | --- | --- |
| Największe odchylenie od powierzchni | 0,00068 | 0,0012 | 0,0036 |
| Największy kąt między normalnymi | 44° | 42° | 62° |
| Najmniej odcinków na obwodzie | 8 | 6 | 5 |

Mnożnik `finer` zagęszcza siatkę (dzieli odchylenie, a kąt przez pierwiastek): 1,2–1,6 dla skorup głowy, tułowia
i butów, 2,2–2,6 dla tęczówki, 0,62 dla tkanin, 0,5 dla powiek. `density` zmienia tylko udział w atlasie (0,4–1,6).

### Zaokrąglenia krawędzi

Fazowanie to promień `f` narożnika profilu, rysowany krzywą kwadratową. Liczba odcinków wynika z tolerancji
powyżej, nie jest stałą. `AUTO` oznacza połowę krótszego sąsiedniego odcinka i daje miękką, ciągłą krzywiznę.

| Element | Echo | Hex | Host |
| --- | --- | --- | --- |
| Duże skorupy (głowa, pancerz) | 0,012 / 0,007 / 0,0045 / 0,003 | 0,012 / 0,008 / 0,005 / 0,003 | 0,020 / 0,006 / 0,004 |
| Płytki i pancerz kończyn | 0,003–0,012 | 0,004–0,007 | 0,004–0,008 |
| Okucia, obręcze, drobny metal | 0,001–0,003 | 0,001–0,003 | 0,0015 |

Widoczne krawędzie skorup i okuć są zaokrąglone. Obrzeże skorupy ma kilka kolejnych promieni (zewnętrzny, warga,
wewnętrzny), dzięki czemu łapie dwa odblaski i widać grubość blachy.

### Kształt skorup

Przekrój to superelipsa o wykładniku `p` (2 to elipsa, więcej to bardziej kanciasto): głowy Echo 2,6–3,4,
Hex 4–6,6, Hosta 3–4,2, tułowie 2,5–2,8, buty 2,2–2,7.

### Podział na panele

Linie podziału są rowkami w mapie normalnej z ciemnym brudem i okluzją, a nie dziurami w siatce. Domyślnie
szerokość 0,0024 i głębokość 0,0016, nigdy poniżej 1,7 piksela atlasu. Zakres: Echo 0,0016–0,0026,
Hex 0,0018–0,0028, Host 0,0016–0,003 (klepki beczki 0,0030 i 0,0024). Granica dwóch kolorów zawsze
biegnie w rowku. Elementy wystające (płytki, listwy, kołnierze) są prawdziwą geometrią.

### Stawy

`robot.drum`: bęben z dwoma stopniowanymi kołnierzami, zagłębieniem i śrubą osi po obu stronach. Zaokrąglenie to
9% promienia, śruba 26–30% promienia.

| Staw (promień × szerokość) | Echo | Hex | Host |
| --- | --- | --- | --- |
| Łokieć | 0,0225 × 0,036 | 0,0265 × 0,046 | 0,0455 × 0,096 |
| Biodro | 0,0275 × 0,038 | — | — |
| Kolano | 0,0265 × 0,044 | oś 0,0185 × 0,078 | oksydowana kula 0,056, bez bębna |
| Kostka | 0,0245 × 0,046 | oś 0,0205 × 0,086 | oksydowana kula 0,060, bez bębna |

Części sztywne należą do jednej kości i nie uginają się. Szyje, harmonijki i tkaniny mają do 4 wag.

### Dłonie

`robot.hand`: długość `size` od nadgarstka to 0,166 (Echo), 0,128 (Hex), 0,158 (Host). Śródręcze 40% długości.
Palec ma 60% długości z poprawką 0,80–1,05, trzy człony 40/32/28% i osobny sworzeń w każdym zawiasie. Kciuk ma dwa
człony (24% i 22%). Promień palca to 4,6% długości × `fat` (1,0 / 1,10 / 2,30). Echo i Hex mają cztery palce
i kciuk, Host trzy grube palce i kciuk.

### Stopy

But to jedna skorupa z grubym kołnierzem cholewki, rowkiem noska, szwem z tyłu i trzema śrubami. Podeszwa jest osobną
bryłą (`tread`): 22 wycięcia bieżnika o głębokości 0,0055 w LOD0, gładki pas w LOD1 i LOD2.

### Twarze

- **Wyświetlacz** (Hex, Host): wypukła szyba cofnięta w ramie, podstawa niemal czarna, roughness 0,10. Oczy, rzęsy
  i usta to wzory odległości w shaderze (`faceMaterial.ts`, odpowiednik `faces.py`), więc są ostre w każdym
  zbliżeniu. Poświata wokół kresek wynosi 0,045.
- **Obiektywy** (Echo): prawdziwa optyka w kolejnych warstwach. Obudowa z pierścieniami do promienia 0,0665,
  pierścień ostrości z 40 żebrami o wysokości 0,0011, skala, tarcza tęczówki 0,0475, przysłona z 8 listków, powieki jako
  ćwiartki sfery 0,0494–0,0506 i wypukła soczewka o promieniu 0,0522. Odblask w kształcie okna jest osobną siatką.

### Drobiazgi

Śruby z krzyżowym nacięciem (`screw`, nacięcie 0,0012): Echo 0,0022–0,0042, Hex 0,0028–0,0042. Nity Hosta
(`rivet`): 0,0046–0,0060. Drobne śruby są tylko w LOD0, a największe także w LOD1. Miejsce i kierunek wyznacza promień rzucony na skorupę (`hit`),
więc leżą na powierzchni, a nie w powietrzu. Lampka (`lamp`) ma ramkę ze stopniem 0,0045 i wypukłą szybkę.

### Co zależy od wielkości postaci

- **Stałe** dla postaci wzrostu 0,86–1,27: rowki, śruby, drobne zaokrąglenia, uszkodzenia farby, tolerancje siatki.
  Dzięki temu wszyscy wyglądają na zrobionych w jednym świecie.
- **Rosną z postacią lub częścią**: promienie skorup, stawy, dłonie, podeszwa. Host jest masywniejszy, więc ma większe
  promienie i nity.
- Postać dużo większa albo mniejsza wymaga sprawdzenia rowków (co najmniej 1,7 piksela atlasu) i budżetu trójkątów.

## 3. Materiały

Wszystkie wartości są w `tools/characters/paint.py`. Materiał powstaje w układzie samej części, w jej prawdziwych
wymiarach, więc rysy i odpryski mają tę samą skalę na każdej części.

### Baza

| Nazwa | Kolor | Metal | Roughness | Odpryski | Zużycie |
| --- | --- | --- | --- | --- | --- |
| `ivory` kość słoniowa | `d8cab0` | 0 | 0,33 | 0,92 | 0,7 |
| `teal` petrol | `3b727e` | 0 | 0,33 | 0,8 | 1,0 |
| `cream` krem | `ead9be` | 0 | 0,32 | 0,7 | 0,6 |
| `orange` pomarańcz | `d9540f` | 0 | 0,29 | 0,75 | 0,7 |
| `green` zieleń | `184334` | 0 | 0,33 | 1,35 | 1,25 |
| `soot` sadza | `2c292d` | 0 | 0,38 | 0,5 | 0,8 |
| `red` czerwień | `a30f12` | 0 | 0,24 | 0,25 | 0,5 |
| `steel` stal | `5d595a` | 1 | 0,36 | | 0,5 |
| `gunmetal` oksyda | `3b383c` | 0,92 | 0,38 | | 0,7 |
| `bright` jasna stal | `a9a6a4` | 1 | 0,27 | | 0,3 |
| `brass` mosiądz | `a07c4c` | 1 | 0,34 | | 0,7 |
| `gold` złoty mosiądz | `c89a45` | 1 | 0,24 | | 0,5 |
| `copper` miedź | `b8693f` | 1 | 0,31 | | 0,6 |
| `iron` żelazo | `5a4a42` | 0,9 | 0,46 | | 0,8 |
| `pewter` cyna | `b0b0b2` | 1 | 0,30 | | 0,4 |
| `rubber` guma | `1f1c1d` | 0 | 0,68 | | 0,5 |
| `gasket` uszczelka | `121012` | 0 | 0,5 | | |
| `black` czerń szczelin | `08080a` | 0 | 0,42 | | |
| `oak` dąb | `9c6230` | 0 | 0,55 | | 0,5 |
| `linen` len | `cfc0a2` | 0 | 0,9 | | |

Pod farbą leży podkład `5a3b28` i goła stal `6d6661`. Brud ma kolor `2a1d14`.

### Emalia i malowany metal

1. Kolor zmienia się powoli o ±8% (szum 0,055, 3 oktawy), a roughness o ±0,08 (szum 0,02) i ±0,05.
2. Skórka pomarańczy: szum 0,0075, wysokość 0,00006.
3. **Odpryski** zbierają się w skupiska (szum 0,06, próg 0,46–0,74). Drobny kształt to suma szumów 0,0046 × 0,56
   i 0,0021 × 0,44. Próg zaczyna się od 0,8 i spada w skupisku o 0,115, przy miękkiej krawędzi o 0,1 × zużycie,
   a na ostrej o 0,16 × zużycie.
4. Odprysk ma głębokość 0,00035, brzeg podkładu i roughness 0,52, a w głębszym środku metal 0,85.

Krawędzie wykrywa krzywizna powierzchni: ostre od 60 do 420, miękkie od 14 do 120.

### Rysy, brud i roughness

- Rysy: do 60 na część, zależnie od jej pola (900 na jednostkę kwadratową), długość 0,004–0,02,
  szerokość co najmniej 0,00035, głębokość 0,0001.
- Brud gromadzi się w rowkach (× 0,85) i w miejscach z okluzją.
- Roughness nigdy nie jest jednolita: różnicują ją szum, rysy, brud i odpryski. Zakres 0,06–0,98.

### Metale

Szczotkowanie to smugi 0,0011 w poprzek i 0,06 wzdłuż. Patyna przyciemnia kolor do × 0,72 w zagłębieniach, a
wytarte krawędzie są jaśniejsze (+0,55) i gładsze. Mosiądz, miedź i cyna różnią się tylko bazą z tabeli. Kufel ma
dodatkowo kute wgłębienia (szum 0,013, wysokość 0,0011) i krople rosy.

### Guma, drewno, tkanina

- **Guma**: ziarno o wysokości 0,00016 i jasny kurz `6b5f55`.
- **Drewno**: słoje 0,0085, włókna 0,0011 × 0,085, pory 0,0008 × 0,026. Kolory: jasny `b56a2e`, podstawowy `7d401a`,
  ciemny `381a0b`. Każda klepka ma własne przesunięcie wzoru. Roughness około 0,52.
- **Tkanina**: prawdziwa grubość bryły i splot 0,0034 (fartuch 0,0036, ręcznik 0,0040, troki 0,0032), wysokość 0,0005,
  plamy `6f4f2c`.

### Szkło, ekrany i światła

Te części mają osobne materiały bez atlasu. Kolory są w liniowym RGB.

| Materiał | Kolor | Siła emisji | Inne |
| --- | --- | --- | --- |
| Echo `Cyan` | 0,03 / 0,72 / 0,85 | 2,2 | roughness 0,22, baza to 35% koloru emisji |
| Echo `Lamp` | 1 / 0,50 / 0,13 | 5,0 | w grze zależy od pory dnia |
| Echo `Iris` | obraz 512 px: pierścień, promienie, jaśniejszy dół | 1,7 | baza 0,02 / 0,012 / 0,006, roughness 0,4 |
| Echo `Glint` | 1 / 0,97 / 0,9 | 1,5 | odblask okna |
| Echo `Glass` | 1 / 0,97 / 0,92 | | krycie 0,10, roughness 0,05 |
| Hex `Mint` | 0,035 / 0,90 / 0,40 | 1,35 | |
| Hex `Display` | twarz 0,035 / 0,9 / 0,36 | 1,6 | roughness 0,10 |
| Host `Amber` | 1 / 0,40 / 0,035 | 1,25 | |
| Host `Display` | twarz 1 / 0,40 / 0,035 | 1,25 | roughness 0,10 |
| Host `Beer` | 0,78 / 0,30 / 0,022 | 0,10 / 0,035 / 0,002 | roughness 0,10 |
| Host `Foam` | 0,90 / 0,84 / 0,70 | | roughness 0,72 |

### Wypalanie tekstur

| Ustawienie | Wartość |
| --- | --- |
| Rozmiar źródła | 4096 × 4096, jeden atlas na postać wspólny dla LOD0–2 |
| Wersje gry | LOD0 2048, LOD1 1024, LOD2 bez tekstur (bierze je z LOD0) |
| Zmniejszanie | średnia z pikseli, normalne znormalizowane ponownie |
| Odstęp między płatami | 10 pikseli przy 4096 (`max(5, rozmiar // 400)`) |
| Format | PNG w źródłach, WebP o jakości 90 w grze |
| Normalne | styl OpenGL (+Y), z gradientu wysokości, nachylenie do ±2,5 |
| ORM | R okluzja × (1 − 0,55 × zagłębienie), G roughness, B metal |
| Okluzja | Cycles, wypalana w 2048, 32 próbki, zasięg 0,07, margines 8 px, kończyny rozsunięte, rekwizyty osobno |
| Siła okluzji w grze | 0,85 |
| Ziarno losowości | 7 |

## 4. Render

### Najważniejsze: czym zrobiono zatwierdzone obrazy

**Zatwierdzone plansze w `rendery/` nie są renderami z Blendera.** To zdjęcia modeli GLB z silnika gry (Babylon.js 9.40),
z podglądu `?postacie`. Pokazują to, co naprawdę trafia do gry. Blender (Cycles) posłużył do wypalenia okluzji
i podglądów w trakcie pracy. Oba studia mają stałe ustawienia, a ocenia się zawsze zdjęcie z pierwszego.

### 4A. Studio silnika: wzór do akceptacji

Kod: `src/dev/characterViewer.ts`, ujęcia: `src/dev/characterShots.ts`, uruchamianie: `tools/characters/studio.ts`.

| Ustawienie | Wartość |
| --- | --- |
| Silnik | Babylon.js 9.40.0, WebGL2, materiały PBR z gry, profil `high` |
| Kamera | ortogonalna, 60 m od celu, cel (0, `aim`, 0), wysokość kadru `zoom` w metrach |
| Położenie kamery | cel + 60 · (sin yaw · cos tilt, sin tilt, cos yaw · cos tilt) |
| Światło główne | kierunkowe, wektor do światła (0,42; 0,72; 0,55), biel, siła 3,168 (4,4 × 0,72) |
| Wypełnienie | półsferyczne, siła 0,55, niebo 0,90 / 0,93 / 1, od ziemi 0,594 / 0,521 / 0,37, bez połysku |
| Odbicia | niebo gry z godziny 12 jako mapa sześcienna 64 px, siła 0,85 |
| Cienie | mapa 3072, PCF wysokiej jakości, obszar ±18 m, bias 0,0009, normalBias 0,018, pełna czerń |
| Podłoga | 160 × 160 m, albedo 0,2, roughness 0,85, metal 0 |
| Tło | 0,16 / 0,18 / 0,22 liniowo |
| Mapowanie tonów | **ACES**, ekspozycja 1,05, kontrast 1,05, nasycenie 0, winieta 0 |
| Poświata | próg 1,05, siła 0,1, jądro 56 × 0,5 |
| Wygładzanie | MSAA 4×, potem wygładzanie krawędzi i wyostrzanie 0,45 |
| Okluzja ekranowa | wyłączona w kamerze orbitalnej, włączona w kamerze gry |
| Rozstaw w rzędzie | 2,05 m |
| Zapis | PNG prosto z płótna, skala 1, bez dalszej obróbki |

Zdjęcia nocne i z kamery gry używają światła wsi z podanej godziny (`skyState.ts`), a kamera gry patrzy pod kątem
azymutu 45° i wysokości 35,26°.

Ujęcia plansz kontrolnych (560 × 700 każde, pięć w rzędzie): przód, tył, lewa i prawa strona, 3/4, góra, twarz, dłoń
i staw, nogi, noc 0:30. Kadr całej postaci to wysokość × 1,18, nachylenie 5°. Pozostałe plansze i dokładne kąty
są w `characterShots.ts`.

### 4B. Studio Blendera: podgląd w trakcie pracy

Kod: `tools/characters/stage.py` (światła, obróbka), `views.py` (kadry), `studio.py` (render z pliku .blend).

| Ustawienie | Wartość |
| --- | --- |
| Program i silnik | Blender 5.3.1, Cycles na procesorze, 12 wątków |
| Próbki, odszumianie | 24 próbki, próg adaptacyjny 0,01, OpenImageDenoise, 12 odbić, filtr Blackman-Harris 1,5 px |
| Kamera | perspektywiczna, 108 mm, matryca 36 mm, odległość 3 × szerokość kadru |
| Kadr | wysokość postaci × 1,22, cel w połowie wysokości |
| Widoki (kąt od przodu, wysokość w rad) | przód 0°/0,12, 3/4 −28°/0,30, tył 180°/0,15, boki ±90°/0,10, gra 45°/0,615, góra 0°/1,5 |
| Światło główne | powierzchniowe 62 W, bok 1,2, (−1,5; −2; 2,2), kolor 1 / 0,95 / 0,88 |
| Wypełnienie | 26 W, bok 1, (2; −0,5; 1,2), kolor 0,7 / 0,8 / 1 |
| Kontra | 52 W, bok 1, (0,5; 2; 2), kolor 0,8 / 0,85 / 1 |
| Skala świateł | położenie i bok × H, moc × H², gdzie H to wysokość postaci; cel (0; 0; 0,5) × H |
| Tło i odbicia | jednolity kolor 0,35 / 0,4 / 0,5, siła 0,5, bez mapy HDRI |
| Podłoga | 60 × 60, kolor 0,12 / 0,13 / 0,17, roughness 0,3 |
| Barwy | sRGB, AgX, „AgX - Medium High Contrast”, ekspozycja 0, gamma 1 |
| Kompozycja, przezroczyste tło | brak |
| Zapis | PNG 900 × 900, RGBA 8 bitów |

Układ współrzędnych w tabeli jest blenderowy (Z w górę, przód postaci w −Y). Drugi zestaw świateł `referencja` naśladuje
ilustracje koncepcyjne (niebieska głębia, fiolet z lewej, ciepło z przodu). Służy tylko do porównań z obrazem wzorcowym.

Żadne studio nie używa kompozycji, HDRI, głębi ostrości ani retuszu.

## 5. Proces: od obrazu do gry

Polecenia uruchamia się w Git Bash w `tools/characters`, chyba że podano inaczej. Kolejność jest taka, w jakiej
powstały trzy zatwierdzone postacie.

| Krok | Co się dzieje | Polecenie lub plik |
| --- | --- | --- |
| 1. Wzór | obraz trafia do `docs/art/references/`, wymiary mierzy się jako ułamki wysokości | ręcznie |
| 2. Bryły i stawy | nowy plik `<postać>.py`: `H`, `VIEW`, `CLOSE`, `build()`, `pictures()` | wzór: `echo.py` |
| 3. Kontrola siatki | liczba trójkątów w częściach | `blender -b -P stats.py -- <postać>` |
| 4. Podgląd | render roboczy na teksturach próbnych | `./r.sh <postać> podglad views=34,34:glowa,tyl size=1024 px=800` |
| 5. UV | atlas układa się sam, bez nakładania; powtarzalne części dzielą płat (`chart=`) | `body.py` |
| 6. Ruchy | nowy plik `clips_<postać>.py` | `./r.sh <postać> arkusz clips=Echo_Walk` |
| 7. Kontrola ruchu | ślizganie stóp, zasięg, skoki, domknięcie pętli | `blender -b -P sprawdz.py -- <postać>` |
| 8. Wypalanie | okluzja i tekstury 4096, 2048, 1024 | `./r.sh <postać> bake` |
| 9. LOD i GLB | trzy warianty, klipy i opis JSON | `./r.sh <postać> glb` (same ruchy: `klipy=1`) |
| 10. Źródło | plik .blend z siatkami, uchwytami IK i akcjami | `./r.sh <postać> blend` |
| 11. Kod gry | wpis w `cast.ts`, `expressions.ts`, `files.ts` i kadry w `characterShots.ts` | |
| 12. Render studyjny | plansze jak zatwierdzone | `node tools/characters/studio.ts kontrola_<postać> wspolne_studio` |
| 13. Kontrola w grze | dzień, świt, zmierzch, noc; kadry 6, 12,5 i 34 m; wieś na telefonie | `wspolne_gra` i sama gra |
| 14. Testy | lint, testy, kompilacja | `npm.cmd run check` |

> **Uwaga.** `bake`, `glb` i `blend` nadpisują pliki postaci, której dotyczą. Dla Echo, Hex i Hosta nie uruchamia
> się ich bez decyzji reżysera artystycznego. `podglad` i `arkusz` piszą tylko do folderów roboczych, ale odświeżają też
> mały obraz oka lub twarzy w `tekstury/<Nazwa>`. Do oglądania gotowych postaci służą skrypty z punktu 6.

Ręczne zmiany w pliku .blend nie wracają do gry: źródłem kształtu i ruchu jest kod Pythona.

## 6. Gotowe studio dla następnych postaci

Oba skrypty tylko czytają gotowe pliki i odmawiają zapisu do folderów z zatwierdzonymi obrazami. Domyślnie piszą do
`KERNEL_3D_zrodla/postacie/porownanie/`.

**Silnik gry** (Node 24, Chrome albo Edge; skrypt sam uruchamia serwer na porcie 5190):

```
node tools/characters/studio.ts wspolne_studio kontrola_echo
node tools/characters/studio.ts wszystkie do=D:/folder
node tools/characters/studio.ts wspolne_gra barwy=gra
```

Obok obrazów powstaje `ustawienia.json` z wartościami odczytanymi ze sceny. Nową postać dodaje się w `FRAMING`
i `BOARDS` w `characterShots.ts`: jej wysokość oraz kadr twarzy, dłoni i min. Reszta warunków jest wspólna.

**Blender**, prosto z pliku .blend, w `tools/characters`:

```
"D:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b -P studio.py -- echo widoki=34,34:glowa,tyl do=D:/folder
```

Opcje: `klip=Echo_Walk klatka=12`, `px`, `spp`, `lod`, `swiatlo=referencja`, `blend=inny plik`. Bez klipu postać stoi
w pozie spoczynkowej.

## 7. Barwy studia a barwy wsi

Zatwierdzone zdjęcia powstały z filmowym mapowaniem tonów **ACES**. Później wieś dostała mapowanie **neutralne**, żeby
zachować zieleń roślin, i w nocy słabsze nasycenie oraz inne światło otoczenia. Te same pliki postaci wyglądają więc
we wsi trochę cieplej i żywiej niż na zdjęciach wzorcowych: kość słoniowa jest bardziej żółta.

- `studio.ts` domyślnie używa ACES (`barwy=zatwierdzone`), bo tylko tak porównanie z wzorem jest uczciwe.
- `barwy=gra` pokazuje postacie w dzisiejszych barwach wsi.
- Różnicy barw nie poprawia się zmianą tekstur ani materiałów postaci.

## 8. Kontrola zgodności

Render kontrolny z 23 grudnia 2026 powstał w osobnym folderze `incoming/Graphics_Stability_Audit/06_Character_Standard`
i nie zmienił żadnego z 62 zatwierdzonych plików.

| Plansza | Mediana różnicy (skala 0–255) | Średnia różnica | Średnie barwy: wzór → kontrola |
| --- | --- | --- | --- |
| `wspolne_studio` | 0 | 4,9 | 137,9 / 145,2 / 148,2 → 137,9 / 145,2 / 148,2 |
| `kontrola_echo` | 0 | 4,9 | 137,8 / 143,2 / 149,4 → 138,8 / 143,1 / 148,2 |
| `kontrola_merchant` | 0 | 8,0 | 138,4 / 131,7 / 131,6 → 139,2 / 131,7 / 131,0 |
| `kontrola_innkeeper` | 0 | 6,6 | 117,3 / 122,0 / 122,9 → 118,9 / 122,4 / 122,4 |
| `wspolne_gra` | 0 | 2,6 | 134,1 / 128,8 / 140,6 → 135,7 / 128,8 / 139,9 |
| `pozy` | 1 | 7,4 | 132,7 / 131,5 / 129,8 → 132,2 / 131,6 / 130,7 |
| `lod` | 1 | 3,6 | 141,1 / 146,7 / 152,5 → 140,2 / 146,0 / 152,0 |
| `emo` | 2 | 12,6 | 122,7 / 118,3 / 112,3 → 122,4 / 118,2 / 112,3 |

Kształt, kadr, światło i barwy dzienne się zgadzają. Obraz nie jest identyczny co do piksela z tych powodów:

1. **Faza ruchu.** Postacie oddychają i poruszają głową, ogonem i uszami, a poprzednich zdjęć nie robiono od ustalonej
   klatki. To największa część różnicy. Tej fazy nikt nie zapisał, więc nie da się jej odtworzyć.
2. **Mruganie.** W zatwierdzonym zbliżeniu Echo ma przypadkiem zamknięte oczy. Skrypt wyłącza mruganie.
3. **Końcowa obróbka.** Po zatwierdzonych zdjęciach zmieniono w `postprocess.ts` wygładzanie i wyostrzanie, więc obraz
   jest odrobinę ostrzejszy.
4. **Noc.** Ujęcia nocne korzystają z nocy we wsi, która ma dziś słabsze nasycenie (−32 zamiast −4).

Planszy `wies` skrypt nie odtwarza, bo powstała w działającej grze (`?start=pierwszy-oddech`, trzy miejsca o 13:00
i 23:30, zdjęcia 960 × 640).

Podglądy z Blendera nie mają zatwierdzonego odpowiednika. Kontrola pokazała, że pliki .blend otwierają się poprawnie
i dają ten sam wygląd co podglądy robocze z czasu budowy.

### Odbiór nowej postaci

1. `studio.ts` z planszą kontrolną nowej postaci i `wspolne_studio`: obok wzorów nie może wyglądać na prostszą.
2. Zbliżenia twarzy, dłoni, stawów i nóg: zaokrąglone krawędzie, czyste odbicia, brud w rowkach, odpryski na krawędziach.
3. Sylwetka i twarz czytelne w kadrze 12,5 m i z największego oddalenia 34 m.
4. `node tools/characters/approved.ts` bez różnic, potem `npm.cmd run check`.
5. Akceptacja reżysera artystycznego i dopiero wtedy `node tools/characters/approved.ts zapisz` po dodaniu postaci do
   listy `MODELS`.
