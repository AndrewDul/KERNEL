# Rozdział 2: Pierwszy oddech

Stan na 23 grudnia 2026. Wieś działa w grze, ale fabuła jeszcze do niej nie prowadzi.

## Uruchomienie

`npm.cmd run dev`, potem <http://localhost:5173/KERNEL/?start=pierwszy-oddech>. Adres działa tylko na
komputerze dewelopera (localhost). Bez parametru gra otwiera rozdział 1 i nie pobiera plików wsi.
Zapis rozdziału 2 ma osobny klucz `kernel-3d-chapter2`, a zapis rozdziału 1 się nie zmienia.

## Jak to jest zbudowane

- Świat 192 × 192 m to 9 sektorów po 64 m. Wokół leży pas 16 sektorów krajobrazu.
- Sektor ma własny teren, obiekty, rośliny i mapę ruchu w `public/assets/village/sektory`.
- `swiat.json` opisuje budynki, furtki, przewody, łódkę, punkty przyszłej fabuły (`miejsca`) i strefy
  dźwięku (`dzwieki`). Każdy obiekt ma stały identyfikator.
- Kod: `src/game/village`. Wybór rozdziału: `src/game/worlds.ts`.
- Punkty na meble są w danych budynków: `room`, `counter`, `kitchen`, `oven`, `sign`, `wall`.
- Łódka ma punkty `Boat_*` do przyszłego wsiadania i odpływania.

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
- Woda odbija niebo i słońce, ale nie odbija domów ani drzew.
- Kamera ma stały kąt, więc horyzontu z panoramy w grze nie widać.

## Pomiary z 23 grudnia 2026

Laptop z RTX 3050 Ti i Iris Xe, Chrome bez limitu klatek, 1920 × 1080, Pix stoi w miejscu.

| Karta i jakość | Start | Centrum, oddalenie | Most | Las | Las, oddalenie |
| --- | --- | --- | --- | --- | --- |
| RTX, Wysoka | 124 | 130 | 133 | 96 | 93 |
| RTX, Średnia | 149 | 161 | 154 | 91 | 104 |
| RTX, Niska | 207 | 150 | 179 | 121 | 146 |
| Iris, Niska | – | 57 | – | 45 | 53 |

Iris na Niskiej w rozmiarze telefonu (844 × 390, gęstość 2) daje 81–103 klatki. Na prawdziwym
telefonie nikt jeszcze nie mierzył. Pierwsze wejście pobiera około 52 MB na Wysokiej i 38 MB na Niskiej.

## Co zostało

- pomiar na telefonie i dłuższy spacer z ciągłym doczytywaniem sektorów,
- dźwięki otoczenia (są tylko strefy),
- minimapa wsi (w rozdziale 2 jest ukryta),
- meble, postacie, zadania i przejście z rozdziału 1, po decyzji Andrzeja.

## Modele

Tekstury brył i terenu mają oryginały 2048 px w `rozdzial2\tekstury`. Gra używa 1024 px na Wysokiej i
Średniej oraz 512 px na Niskiej. Kafel ma 2 m, więc 1024 px daje 512 px na metr, a ekran 1080p przy
największym zbliżeniu pokazuje 270. Atlas liści ma 4096 px, na Niskiej 2048 px.
Rozmiary to pliki `.glb.gz` w kB.

| Model | LOD0 trójkąty | LOD1 | LOD2 | Materiały | Rozmiar LOD0 / 1 / 2 |
| --- | --- | --- | --- | --- | --- |
| beczka | 580 | 390 | 306 | Solid | 7 / 5 / 4 |
| bez_0 | 2088 | 912 | 480 | Leaf, Solid | 33 / 16 / 8 |
| bez_1 | 2088 | 912 | 480 | Leaf, Solid | 33 / 16 / 8 |
| brzoza_0 | 15732 | 4634 | 1720 | Leaf, Solid | 186 / 64 / 25 |
| brzoza_1 | 15732 | 4634 | 1720 | Leaf, Solid | 187 / 65 / 25 |
| brzoza_2 | 15732 | 4634 | 1720 | Leaf, Solid | 186 / 64 / 25 |
| brzoza_3 | 15732 | 4634 | 1720 | Leaf, Solid | 187 / 64 / 25 |
| dab_0 | 14652 | 5268 | 2208 | Leaf, Solid | 193 / 79 / 35 |
| dab_1 | 14652 | 5268 | 2208 | Leaf, Solid | 194 / 79 / 35 |
| dab_2 | 14652 | 5268 | 2208 | Leaf, Solid | 193 / 79 / 35 |
| deski | 352 | 96 | 96 | Solid | 3 / 2 / 2 |
| dom_01 | 72680 | 32276 | 7170 | Glass, Solid | 690 / 428 / 117 |
| dom_02 | 66766 | 30370 | 6430 | Glass, Solid | 647 / 399 / 108 |
| dom_03 | 84566 | 37392 | 8380 | Glass, Solid | 804 / 497 / 137 |
| dom_04 | 65642 | 27884 | 8322 | Glass, Solid | 621 / 385 / 134 |
| dom_05 | 84894 | 37128 | 9376 | Glass, Solid | 797 / 493 / 151 |
| dom_06 | 77356 | 34774 | 6620 | Glass, Solid | 743 / 461 / 113 |
| dom_07 | 85410 | 38256 | 8968 | Glass, Solid | 814 / 503 / 144 |
| dom_08 | 64172 | 27970 | 6314 | Glass, Solid | 614 / 381 / 106 |
| dom_09 | 76120 | 33978 | 7022 | Glass, Solid | 734 / 453 / 117 |
| dom_10 | 50472 | 23296 | 4108 | Glass, Solid | 504 / 314 / 72 |
| dom_A | 74072 | 32648 | 9572 | Glass, Solid | 693 / 425 / 147 |
| dom_B | 67330 | 30024 | 5018 | Glass, Solid | 637 / 408 / 89 |
| dom_C | 70416 | 31434 | 5442 | Glass, Solid | 663 / 428 / 94 |
| dom_E | 76308 | 34882 | 6608 | Glass, Solid | 768 / 479 / 113 |
| dom_G | 167066 | 76458 | 17248 | Glass, Solid | 1605 / 981 / 270 |
| dom_M | 129804 | 56948 | 21316 | Glass, Solid | 1306 / 756 / 321 |
| dom_S | 80944 | 37722 | 9638 | Glass, Solid | 784 / 483 / 144 |
| donica | 322 | 220 | 161 | Solid | 4 / 3 / 2 |
| drewno | 2232 | 828 | 420 | Solid | 26 / 12 / 7 |
| furtka | 1416 | 472 | 276 | Solid | 11 / 7 / 5 |
| glaz_0 | 3120 | 1068 | 540 | Solid | 39 / 15 / 8 |
| glaz_1 | 2352 | 768 | 432 | Solid | 29 / 10 / 6 |
| glaz_2 | 972 | 300 | 192 | Solid | 13 / 5 / 3 |
| glaz_3 | 3120 | 1068 | 540 | Solid | 39 / 15 / 8 |
| gniazdo | 2498 | 1146 | 681 | Solid | 37 / 18 / 11 |
| grusza_0 | 14840 | 5022 | 1428 | Leaf, Solid | 177 / 68 / 22 |
| grzyby_0 | 436 | 320 | 264 | Solid | 6 / 5 / 4 |
| jablon_0 | 14900 | 5058 | 1288 | Leaf, Solid | 173 / 67 / 20 |
| jablon_1 | 14900 | 5058 | 1288 | Leaf, Solid | 173 / 67 / 20 |
| jablon_2 | 14900 | 5058 | 1288 | Leaf, Solid | 173 / 67 / 20 |
| kamyki_0 | 1728 | 972 | 972 | Solid | 24 / 15 / 15 |
| klody_0 | 885 | 512 | 350 | Solid | 11 / 7 / 5 |
| kosz | 670 | 470 | 344 | Solid | 7 / 5 / 4 |
| latarnia | 1696 | 860 | 752 | Solid | 21 / 13 / 12 |
| lawka | 176 | 48 | 48 | Solid | 2 / 1 / 1 |
| leszczyna_0 | 2276 | 984 | 528 | Leaf, Solid | 36 / 17 / 9 |
| leszczyna_1 | 2276 | 984 | 528 | Leaf, Solid | 36 / 17 / 9 |
| lipa_0 | 12648 | 4478 | 1652 | Leaf, Solid | 168 / 68 / 26 |
| lipa_1 | 12648 | 4478 | 1652 | Leaf, Solid | 167 / 68 / 26 |
| lipa_wielka_0 | 22070 | 8752 | 3772 | Leaf, Solid | 311 / 136 / 60 |
| lodka | 8884 | 4522 | 2380 | Solid | 88 / 54 / 31 |
| malina_0 | 1624 | 632 | 408 | Leaf, Solid | 24 / 11 / 7 |
| most | 22244 | 4360 | 2392 | Solid | 174 / 60 / 37 |
| murek | 9000 | 3240 | 3240 | Solid | 116 / 47 / 47 |
| olcha_0 | 13444 | 4282 | 1576 | Leaf, Solid | 166 / 62 / 24 |
| olcha_1 | 13444 | 4282 | 1576 | Leaf, Solid | 166 / 62 / 24 |
| paproc_0 | 208 | 120 | 84 | Leaf | 3 / 2 / 2 |
| plot_niski | 826 | 282 | 198 | Solid | 7 / 5 / 4 |
| plot_sztachety | 826 | 282 | 198 | Solid | 8 / 5 / 4 |
| plot_zerdzie | 208 | 112 | 68 | Solid | 2 / 2 / 1 |
| pnacze_0 | 1068 | 672 | 456 | Leaf, Solid | 17 / 11 / 7 |
| pniak_0 | 971 | 520 | 362 | Solid | 13 / 8 / 6 |
| pokrzywa_0 | 192 | 128 | 96 | Leaf | 3 / 2 / 2 |
| pomost | 17788 | 4960 | 3556 | Solid | 141 / 62 / 43 |
| pompa | 758 | 414 | 243 | Solid | 8 / 5 / 3 |
| slup | 1088 | 610 | 452 | Solid | 10 / 7 / 5 |
| sosna_0 | 12954 | 4062 | 1512 | Leaf, Solid | 159 / 58 / 23 |
| sosna_1 | 12954 | 4062 | 1512 | Leaf, Solid | 159 / 58 / 23 |
| sosna_2 | 12954 | 4062 | 1512 | Leaf, Solid | 159 / 58 / 23 |
| studnia | 22380 | 8696 | 5426 | Solid | 269 / 123 / 79 |
| swierk_0 | 6774 | 3910 | 1024 | Leaf, Solid | 97 / 61 / 17 |
| swierk_1 | 5934 | 3398 | 1024 | Leaf, Solid | 85 / 53 / 17 |
| swierk_2 | 7194 | 4166 | 1024 | Leaf, Solid | 103 / 65 / 17 |
| szafa | 2240 | 1090 | 860 | Solid | 20 / 13 / 11 |
| tyczki | 988 | 756 | 748 | Solid | 10 / 7 / 7 |
| ul | 464 | 144 | 144 | Solid | 4 / 2 / 2 |
| wierzba_0 | 13796 | 4444 | 1880 | Leaf, Solid | 172 / 64 / 28 |
| wierzba_1 | 13796 | 4444 | 1880 | Leaf, Solid | 172 / 64 / 28 |
| ziemianka | 11908 | 4148 | 4076 | Solid | 148 / 62 / 61 |