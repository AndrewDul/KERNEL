# Rozdział 2: Pierwszy oddech

> **Imiona.** Od 25 grudnia 2026 oficjalne imiona to Patch (nazwa robocza: Mól, pliki `Mol*`) i Hex (nazwa robocza:
> Szóstka albo Handlarka, pliki `Merchant*`). Starsze rendery, źródła i zlecenia używają nazw roboczych.

Stan na 24 grudnia 2026. Do wsi prowadzi szafa połączeniowa w domu Patcha.

Rozbudowa z 24 grudnia (gospoda, sklep, pracownia, łódka, zwierzęta, animacje) ma osobny opis:
[PIERWSZY_ODDECH_PROGRESS.md](engineering/PIERWSZY_ODDECH_PROGRESS.md).

## Uruchomienie

`npm.cmd run dev`, potem <http://localhost:5173/KERNEL/?start=pierwszy-oddech>. Adres działa tylko na
komputerze dewelopera (localhost). Bez parametru gra otwiera rozdział zapisany w `kernel-3d-chapter`.

## Przejście z The Bin

Gdy Patch ma już moduł Przywróć, Pix podłącza się do szafy, Patch wkłada moduł i pociąga za dźwignię.
Obraz drży, ekran gaśnie i gra wczytuje wieś (`homeLife.ts`, `panelScripts.ts`, `chapter.ts`).
Pix zabiera ekwipunek, bity i dziennik z zapisu rozdziału 1. Położenie we wsi i furtki mają osobny
klucz `kernel-3d-chapter2`. Wraca się tą samą szafą, a nowa gra zaczyna się od The Bin.
Patch chodzi za Pixem (`companion.ts`) i na razie nic nie mówi.

## Mapa i minimapa

Obrazy leżą w `public/assets/map/pierwszy-oddech`. Po zmianie układu wsi trzeba je zapisać od nowa:
otwórz wieś z wysoką jakością, wpisz w konsoli `await kernelBakeMap()` i zapisz zwrócone pliki.
Wymiary i lista miejsc są w `MAP_SHEETS` (`src/ui/map/projection.ts`).

## Jak to jest zbudowane

- Świat 192 × 192 m to 9 sektorów po 64 m. Wokół leży pas 16 sektorów krajobrazu.
- Sektor ma własny teren, obiekty, rośliny i mapę ruchu w `public/assets/village/sektory`.
- `swiat.json` opisuje budynki, furtki, przewody, łódkę, punkty przyszłej fabuły (`miejsca`) i strefy
  dźwięku (`dzwieki`). Każdy obiekt ma stały identyfikator.
- Kod: `src/game/village`. Wybór rozdziału: `src/game/worlds.ts`.
- Punkty na meble są w danych budynków: `room`, `counter`, `kitchen`, `oven`, `sign`, `wall`.
- Łódka ma punkty `Boat_*` do przyszłego wsiadania i odpływania.

## Wygląd: wieś wewnątrz systemu

Ściany są zbudowane z zer i jedynek albo z płyt drukowanych, dachówki to klawisze, układy, pamięci RAM
i procesory, kominy to radiatory. Drzewa i płoty są ze splecionych kabli, a ścieżki są z ubitej ziemi,
a w rzece i studni płyną zera i jedynki. Kształty są w `digital.py` i `circuits.py`.

## Jakość obrazu

- Wszystko, co drobne, zależy od wielkości piksela w metrach (`climate.calm`), a nie od progów zoomu.
  Z daleka gasną pojedyncze źdźbła, napisy na chipach i kontrast dachówek, a zostają większe plamy.
- `instances.ts` wybiera wariant modelu z metrów na piksel. `lodFade.ts` przenika warianty przez
  0,4 s. Z daleka cień drzew rysuje najprostszy wariant.
- Liście mają alpha to coverage przy MSAA. Wysoka jakość: MSAA 4, FXAA i SSAO. MSAA 8 zapełnia całe
  4 GB pamięci RTX i prawie nic nie poprawia. TAA odpadło bez próby w grze: rośliny ciągle się
  ruszają, a silnik nie ma tu wektorów ruchu, więc zostawiałoby smugi.
- `ResolutionGovernor` (`quality.ts`) najpierw wyłącza SSAO, a dopiero potem zmniejsza obraz. Gracz
  może go wyłączyć w ustawieniach: „Adaptacyjna grafika”.
- F8 w wersji deweloperskiej otwiera studio graficzne (`src/dev/studio`): pomiary, przełączniki efektów,
  benchmark i raport. Opis: [GRAPHICS_TESTING.md](engineering/GRAPHICS_TESTING.md), a budowa obrazu:
  [RENDERING_ARCHITECTURE.md](engineering/RENDERING_ARCHITECTURE.md).
- Porównania przed i po leżą w `KERNEL_3D_zrodla\rozdzial2\jakosc`.

## Dzień i noc

Zegar świata pokazuje godzinę urządzenia, sekunda w sekundę i bez sieci. Zawsze jest polskie lato:
wschód o 4:45, zachód o 20:45. Północ mapy leży po stronie −Z.

- `src/game/daytime` nie zależy od wsi, więc działa też na innych mapach: `worldClock.ts` (godzina,
  pierwszy wschód, czas testowy), `celestial.ts` (tor słońca i księżyca), `skyState.ts` (wspólny stan
  pory dnia i tabela `KEYS` z charakterem godzin), `curve.ts` (gładka, zapętlona krzywa),
  `skyShader.ts` z bliźniaczym `skyColour.ts` (barwa nieba), `skyEnvironment.ts` (odbicia i światło
  otoczenia dla PBR, jedna ściana sześcianu na klatkę).
- Wszystko czyta jeden stan `climate.sky`: światło i cienie (`dayLight.ts`), materiały, woda, efekty,
  lampy i obróbka obrazu. Barwy stroi się w `KEYS`, a nie w materiałach.
- Lampy (`lamps.ts`): do 255 świateł bez świateł silnika. Mapa pól po 2 m podaje shaderowi najwyżej
  osiem najbliższych. Każda lampa i każde okno ma stałą, własną chwilę zapalenia. Losy okien zapisuje
  model domu (`tools/village/kit.py`, `pane`). Gospoda świeci do rana, w domach światła gasną nocą.
- W odsłoniętym domu świeci lampa pokoju, a w dzień rozproszony blask z okien. Dach i ściany rzucają
  cień także wtedy, gdy ich nie widać, więc słońce wpada tylko oknami.
- Odbicia w wodzie (`waterMirror.ts`) rysują się z uproszczonych modeli i tylko wtedy, gdy woda jest
  w kadrze. Wysoka: połowa rozdzielczości co 2 klatki, Średnia: 35% co 3, Niska: bez nich.
- Mgła, rosa, świetliki i smugi światła zależą od pory i wilgotności miejsca (`groundMap.ts`).

Pierwszy wschód trwa 120 s sterowania Pixem i zaczyna się tylko przy pierwszym wejściu z The Bin.
Zapis `kernel-3d-chapter2` ma `version: 2`, `introDawnStarted`, `introDawnCompleted`
i `introDawnElapsed`. Przerwany wschód wraca do zapisanej sekundy. Potem czas płynie z osiągniętego
poranka do końca sesji, a od następnego uruchomienia według zegara urządzenia. Starsze zapisy wsi mają
od razu zwykły czas. Uśpienie albo zmiana zegara o ponad 45 s to łagodne dojście w 9 s.

Godzinę, tempo i pierwszy wschód od nowa ustawia się w studiu graficznym (F8). Czas testowy nie zmienia
zapisu. Z konsoli:
`village.clock.hold(21)`, `village.clock.setSpeed(600)`, `village.clock.replayDawn()`,
`village.clock.release()`. Mapa do menu zapisuje się zawsze w świetle godziny 15.

## Źródła i przebudowa

Źródła leżą poza grą, w `D:\Code\Games\KERNEL_3D_zrodla\rozdzial2`: paczka z grafikami, modele GLB,
pliki `.blend` i zrzuty z gry. Skrypty są w `tools/village` (Python 3.11):

| Skrypt | Co robi |
| --- | --- |
| `plan.py`, `plan.json` | układ wsi z Plan_wsi.json |
| `textures.py`, `leaves.py` | tekstury PBR i atlas liści |
| `terrain.py`, `ground.py` | rzeźba terenu, ścieżki, pliki terenu |
| `houses.py`, `mill.py`, `structures.py`, `trees.py`, `props.py`, `flora.py` | modele |
| `world.py`, potem `nav.py` | rozmieszczenie obiektów i mapa ruchu |
| `blend.py` | edytowalne pliki Blendera |

Po zmianie położenia obiektów trzeba uruchomić `world.py` i `nav.py`, a potem testy.
Pliki `.blend` służą do oglądania i edycji. Gra czyta GLB zapisane przez skrypty, dlatego trwałe
zmiany kształtu robi się w skryptach.

## Odstępstwa od planu

- Koło młyna stoi na południe od budynku, bo za ścianą kamera by go nie widziała.
- Na jakości Niskiej woda odbija niebo, słońce, księżyc i lampy, ale nie domy i drzewa.
- Kamera ma stały kąt, więc horyzontu z panoramy w grze nie widać.

## Pomiary z 23 grudnia 2026

Laptop z RTX 3050 Ti i Iris Xe, Chrome bez limitu klatek, 1920 × 1080, Pix stoi w miejscu.

| Karta i jakość | Start | Centrum | Centrum, oddalenie | Most | Las | Las, oddalenie | Pomost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| RTX, Wysoka | 111 | 143 | 99 | 110 | 67 | 81 | 152 |
| Iris, Niska | 79 | 93 | 66 | 37 | 50 | 52 | 60 |

Po poprawkach jakości obrazu, na przemian ze starą wersją i na rozgrzanym laptopie (karta zwolniła do
1,2 GHz): las z daleka stary 57 i 59, nowy 64 i 41. Różnica mieści się w rozrzucie pomiaru.

Z dniem i nocą, automatyczne dopasowanie rozdzielczości włączone, Pix stoi w miejscu, południe / 22:00:

| Karta i jakość | Łąka przy szafie | Gospoda | Most | Młyn | Las, oddalenie |
| --- | --- | --- | --- | --- | --- |
| RTX, Wysoka | 144 / 144 | 122 / 72 | 137 / 113 | 82 / 66 | 76 / 62 |
| Iris, Niska, pierwsze sekundy | 46 / 40 | 35 / 28 | 50 / 42 | 39 / 33 | 26 / 21 |

Las i łąka na RTX miały w tym pomiarze szerokość 1632 px, bo rozdzielczość właśnie się dopasowywała.
Na Iris nocą po kilku sekundach dopasowania: las 27–32 przy 1632–1382 px, gospoda 27–33 przy 1632 px.
Na przemian ze stroną z ostatniego commita, Iris w południe: las stary 30–31, nowy 25–26, gospoda 37
i 37–38. Bez limitu klatek rozgrzany RTX ma przestoje po 200–400 ms, bo przeglądarka zapycha kartę.
Z limitem odświeżania ekranu ich nie było.

The Bin z odbiciami postaci rysowanymi w każdej klatce: RTX na Wysokiej 95–106, Iris na Niskiej 31–42.
Na prawdziwym telefonie nikt jeszcze nie mierzył.

## Co zostało

- pomiar na telefonie,
- dźwięki otoczenia (są tylko strefy),
- meble, postacie, rozmowy i zadania, po decyzji Andrzeja.

## Modele

Tekstury brył i terenu mają oryginały 2048 px w `rozdzial2\tekstury`. Gra używa 1024 px na Wysokiej i
Średniej oraz 512 px na Niskiej. Kafel ma 2 m, więc 1024 px daje 512 px na metr, a ekran 1080p przy
największym zbliżeniu pokazuje 270. Atlas liści ma 4096 px, na Niskiej 2048 px.
Rozmiary to pliki `.glb.gz` w kB.

| Model | LOD0 trójkąty | LOD1 | LOD2 | Materiały | Rozmiar LOD0 / 1 / 2 |
| --- | --- | --- | --- | --- | --- |
| beczka | 494 | 355 | 228 | Solid | 6 / 5 / 3 |
| bela | 9276 | 3832 | 968 | Solid | 65 / 30 / 9 |
| bez_0 | 3168 | 1548 | 480 | Leaf, Solid | 46 / 24 / 8 |
| bez_1 | 3168 | 1548 | 480 | Leaf, Solid | 46 / 24 / 8 |
| brzoza_0 | 12890 | 5456 | 1472 | Leaf, Solid | 162 / 74 / 22 |
| brzoza_1 | 12890 | 5456 | 1472 | Leaf, Solid | 162 / 74 / 22 |
| brzoza_2 | 12890 | 5456 | 1472 | Leaf, Solid | 162 / 74 / 22 |
| brzoza_3 | 12890 | 5456 | 1472 | Leaf, Solid | 162 / 74 / 22 |
| dab_0 | 21428 | 7632 | 1952 | Leaf, Solid | 271 / 109 / 31 |
| dab_1 | 20540 | 7456 | 1952 | Leaf, Solid | 261 / 107 / 31 |
| dab_2 | 21428 | 7632 | 1952 | Leaf, Solid | 270 / 109 / 31 |
| deski | 352 | 96 | 96 | Solid | 3 / 2 / 2 |
| dom_01 | 54704 | 14738 | 6796 | Glass, Solid | 480 / 205 / 98 |
| dom_02 | 87106 | 43509 | 8612 | Glass, Solid | 774 / 475 / 125 |
| dom_03 | 89472 | 42286 | 10236 | Glass, Solid | 782 / 486 / 149 |
| dom_04 | 82670 | 32378 | 11166 | Glass, Solid | 729 / 379 / 157 |
| dom_05 | 63892 | 26074 | 9752 | Glass, Solid | 550 / 331 / 142 |
| dom_06 | 54234 | 23156 | 7036 | Glass, Solid | 471 / 288 / 103 |
| dom_07 | 68783 | 28014 | 9376 | Glass, Solid | 620 / 350 / 135 |
| dom_08 | 68999 | 17262 | 7644 | Glass, Solid | 650 / 231 / 106 |
| dom_09 | 81188 | 36874 | 9516 | Glass, Solid | 714 / 428 / 133 |
| dom_10 | 38326 | 13130 | 5074 | Glass, Solid | 355 / 176 / 72 |
| dom_A | 90502 | 35873 | 10864 | Glass, Solid | 787 / 404 / 154 |
| dom_B | 42282 | 10896 | 4638 | Glass, Solid | 344 / 163 / 71 |
| dom_C | 42832 | 17998 | 5626 | Glass, Solid | 331 / 230 / 82 |
| dom_E | 81530 | 39645 | 8324 | Glass, Solid | 722 / 447 / 119 |
| dom_G | 179766 | 87957 | 20650 | Glass, Solid | 1583 / 969 / 284 |
| dom_M | 104602 | 36658 | 23354 | Glass, Solid | 995 / 485 / 322 |
| dom_S | 79178 | 36773 | 11942 | Glass, Solid | 697 / 417 / 155 |
| donica | 322 | 220 | 161 | Solid | 4 / 3 / 2 |
| drewno | 6674 | 3046 | 926 | Solid | 70 / 40 / 14 |
| furtka * | 1504 | 496 | 276 | Solid | 11 / 7 / 5 |
| glaz_0 | 3120 | 1068 | 540 | Solid | 39 / 15 / 8 |
| glaz_1 | 2352 | 768 | 432 | Solid | 29 / 10 / 6 |
| glaz_2 | 972 | 300 | 192 | Solid | 13 / 5 / 3 |
| glaz_3 | 3120 | 1068 | 540 | Solid | 39 / 15 / 8 |
| gniazdo | 2498 | 1146 | 681 | Solid | 37 / 18 / 11 |
| grusza_0 | 13806 | 5664 | 1264 | Leaf, Solid | 169 / 76 / 20 |
| grzyby_0 | 739 | 602 | 306 | Solid | 12 / 10 / 5 |
| jablon_0 | 13898 | 5592 | 1136 | Leaf, Solid | 166 / 73 / 18 |
| jablon_1 | 13898 | 5592 | 1136 | Leaf, Solid | 166 / 73 / 18 |
| jablon_2 | 13898 | 5592 | 1136 | Leaf, Solid | 165 / 73 / 18 |
| kamyki_0 | 1728 | 972 | 972 | Solid | 24 / 15 / 15 |
| klody_0 | 959 | 594 | 326 | Solid | 12 / 9 / 5 |
| kosz | 670 | 470 | 344 | Solid | 7 / 5 / 4 |
| kursor | 84 | 52 | 52 | Solid | 1 / 1 / 1 |
| latarnia | 2514 | 1344 | 740 | Solid | 30 / 19 / 12 |
| lawka | 1084 | 924 | 156 | Solid | 12 / 11 / 3 |
| leszczyna_0 | 1964 | 1092 | 528 | Leaf, Solid | 33 / 19 / 9 |
| leszczyna_1 | 1964 | 1092 | 528 | Leaf, Solid | 33 / 19 / 9 |
| lipa_0 | 14872 | 5864 | 1488 | Leaf, Solid | 195 / 85 / 24 |
| lipa_1 | 14872 | 5864 | 1488 | Leaf, Solid | 195 / 85 / 24 |
| lipa_wielka_0 | 31088 | 11584 | 3504 | Leaf, Solid | 411 / 169 / 56 |
| lodka | 8884 | 4522 | 2380 | Solid | 88 / 54 / 31 |
| malina_0 | 1204 | 692 | 408 | Leaf, Solid | 20 / 12 / 7 |
| most | 39740 | 11132 | 2020 | Solid | 434 / 117 / 30 |
| murek | 9000 | 3240 | 3240 | Solid | 116 / 47 / 47 |
| olcha_0 | 11720 | 5032 | 1376 | Leaf, Solid | 153 / 71 / 21 |
| olcha_1 | 11720 | 5032 | 1376 | Leaf, Solid | 153 / 71 / 21 |
| paproc_0 | 208 | 120 | 84 | Leaf | 3 / 2 / 2 |
| plot_niski | 644 | 100 | 76 | Solid | 8 / 2 / 1 |
| plot_sztachety | 2292 | 1010 | 162 | Solid | 18 / 10 / 3 |
| plot_zerdzie | 1028 | 468 | 188 | Solid | 11 / 6 / 3 |
| pnacze_0 | 1068 | 672 | 456 | Leaf, Solid | 17 / 11 / 7 |
| pniak_0 | 1045 | 602 | 338 | Solid | 14 / 9 / 5 |
| pokrzywa_0 | 192 | 128 | 96 | Leaf | 3 / 2 / 2 |
| pomost | 17788 | 4960 | 3556 | Solid | 141 / 62 / 43 |
| pompa | 758 | 414 | 243 | Solid | 8 / 5 / 3 |
| pranie | 1576 | 424 | 312 | Solid | 14 / 6 / 5 |
| slup | 1088 | 610 | 452 | Solid | 10 / 7 / 5 |
| sosna_0 | 11994 | 5088 | 1312 | Leaf, Solid | 154 / 71 / 20 |
| sosna_1 | 11994 | 5088 | 1312 | Leaf, Solid | 153 / 71 / 20 |
| sosna_2 | 11994 | 5088 | 1312 | Leaf, Solid | 154 / 71 / 20 |
| studnia | 23658 | 9780 | 5933 | Solid | 281 / 133 / 84 |
| swierk_0 | 8454 | 4432 | 968 | Leaf, Solid | 114 / 66 / 16 |
| swierk_1 | 7614 | 3920 | 968 | Leaf, Solid | 102 / 59 / 16 |
| swierk_2 | 8874 | 4688 | 968 | Leaf, Solid | 121 / 71 / 16 |
| szafa | 2240 | 1090 | 860 | Solid | 20 / 13 / 11 |
| tyczki | 988 | 756 | 748 | Solid | 10 / 7 / 7 |
| ul | 612 | 236 | 156 | Solid | 6 / 4 / 3 |
| wierzba_0 | 21000 | 7056 | 1600 | Leaf, Solid | 255 / 96 / 25 |
| wierzba_1 | 21000 | 7056 | 1600 | Leaf, Solid | 254 / 96 / 25 |
| ziemianka | 11908 | 4148 | 4076 | Solid | 148 / 62 / 61 |
