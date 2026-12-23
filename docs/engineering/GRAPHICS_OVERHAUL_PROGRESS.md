# Przebudowa grafiki: dziennik

Stan na 23 grudnia 2026. Obrazy i surowe wyniki: `incoming/Graphics_Overhaul` (poza repozytorium).
Sprzęt: i5-12500H, RTX 3050 Ti Laptop 4 GB, Iris Xe, Chrome 159, 1920×1080, godzina 15:00.

## Potwierdzone przyczyny

| Objaw | Przyczyna |
| --- | --- |
| Ziarno i ząbki | Dawny automat na słabszej karcie obniżał obraz do 1152×648 i wyłączał MSAA. Do tego ziarno w obróbce, wzór kropek w przezroczystości i ostre krawędzie liści bez wygładzania. |
| Kanciaste krzewy | Karty liści ustawione bokiem do nieruchomej kamery, widoczne przecięcia. |
| Przycięcie 674–688 ms | Pierwszy wjazd nad rzekę kompilował shadery wszystkich materiałów. |
| Przycięcia przy bieganiu | Rozpakowanie modeli i budowa sektorów w głównym wątku. |
| Migotanie zboża z daleka | Źdźbła węższe od piksela, jasne na ciemnej ziemi, dodatkowo wyostrzane. |

## Zrobione i zmierzone

Klatki na sekundę na RTX, przed (profil wysoki) i po (profil Komputer). Trzy przebiegi każdej wersji.

| Miejsce | Przed | Po |
| --- | --- | --- |
| Start 12,5 m | 113–126 | 144 |
| Start 34 m | 68–71 | 97–100 |
| Las 12,5 m | 59–61 | 128–129 |
| Las 34 m | 50 | 106–109 |
| Młyn 12,5 m | 95–98 | 136–137 |
| Młyn 34 m | 70–74 | 105 |

Ostatni przebieg kontrolny po poprawce zboża (jeden): 144, 98, 133, 105, 138, 105.

- Trasa biegu, najdłuższa klatka na odcinku centrum–most: 674–688 ms przed, 21–35 ms po (trzy i cztery przebiegi).
- Iris, profil Mobile Balanced, 1920×1080, jeden przebieg: 35–77 klatek na sekundę. Przed, profil niski: 24–54.
- Iris, profil Mobile High: 23–45. Cel 60 nie jest na tej karcie osiągnięty.
- Wywołania rysowania (RTX, Komputer): start 131 → 155, start z daleka 245 → 301, las 181 → 235,
  las z daleka 265 → 332. Jest ich więcej, bo sektory dzielą się na mniejsze grupy. Trójkątów jest
  mniej o 5–14%.
- Migotanie przy przesuwaniu o ćwierć piksela (odsetek pikseli ze skokiem jasności): start z daleka
  4,9% → 3,4%, las z daleka 1,8% → 1,2%, las 1,3% → 1,1%.
- Pięć okrążeń przez cztery miejsca: stała liczba siatek, tekstur i shaderów, pamięć JS 290–292 MB.
- The Bin: obraz bez widocznych zmian, mediana klatki taka sama, GPU 0,6–1,3 ms więcej.

## Oszacowane

Pamięć tekstur: 892 MB na komputerze, 280 MB w profilu Mobile Balanced. Liczona z wymiarów i formatów.

## Trzy przebiegi wyglądu

1. Czystość obrazu: jeden łańcuch obróbki, MSAA i FXAA, bez ziarna, sylwetka Pixa zamiast kropek.
2. Rośliny: kępy zwrócone do kamery, nowe krzewy i świerki, płaty kwiatów, spokojniejsza łąka z daleka.
3. Światło i barwy: zieleń, woda, poranek i noc. Pierwsza noc wyszła turkusowa i została poprawiona.
   Na końcu uspokojone zboże i słabsze wyostrzanie z daleka.

## Decyzje

- Bez tekstur KTX2: wymagają osobnego dekodera i przeróbki wszystkich plików. Pamięć zbijają mniejsze
  tekstury w profilach mobilnych (`Pix_Lite.glb`, `Mol_Lite.glb`).
- Postacie wczytują się za ekranem startowym. Gra startuje przez to trochę dłużej (7,6–8,6 s wobec około
  7 s lokalnie), ale nie przycina przy pierwszym spotkaniu.
- Utrata karty graficznej wczytuje grę od nowa z ostatniego miejsca, najwyżej raz na minutę.
- Błąd znaleziony po drodze: domy budowały się w wielu kopiach. Wyniki sprzed naprawy leżą w
  `02_Performance/niewazne_przed_naprawa`.

## Kryteria odbioru

Spełnione w testach na tym laptopie: ostry Pix, brak ziarna i kropek, krzewy bez ścian, brak długich
przycięć, brak błędów w konsoli, Studio poza wersją dla graczy, powtarzalny pomiar.

Niesprawdzone: prawdziwy iPhone i Samsung (emulacja nie mierzy ich wydajności), Safari, Firefox, Samsung
Internet, długie nagrzewanie telefonu, powrót z tła na telefonie.

## Zostało

1. Pomiar na telefonie: `npm run bench`, adres z terminala, przycisk GFX.
2. Dobranie budżetu pikseli profili mobilnych do wyników.
