# Pomiary i testy obrazu

## Studio graficzne

Otwiera je **F8** w `npm.cmd run dev` i w wersji pomiarowej. Na ekranie dotykowym jest przycisk **GFX**.
Kod leży w `src/dev/studio`. Wersja dla graczy (`npm.cmd run build`) go nie zawiera.

- Na żywo: klatki na sekundę, P95 i P99, czas CPU i GPU, polecenia rysowania, trójkąty, tekstury,
  rozdzielczość świata i płótna, profil i stopień strażnika płynności.
- Przełączniki: rozdzielczość, MSAA, FXAA, okluzja, cienie, odbicia, światło, barwy, liście, trawa,
  kwiaty, wiatr, wariant modeli, siatka drutowa.
- Miejsca A–G z benchmarku i trzy zoomy, godzina, tempo zegara, pierwszy wschód od nowa.
- Zapis i powrót ustawień, raport do pliku, zrzut ekranu, porównanie dwóch ostatnich pomiarów.

Gdy studio przestawi Pixa, gra przestaje zapisywać postęp do odświeżenia strony. Z konsoli:
`kernelStudio.read()`, `kernelStudio.set({ … })`, `await kernelStudio.benchmark('szybki')`.

## Historia jakości

Studio (F8) zapisuje od początku gry jeden wpis na 5 s: płynność, medianę, P95 i P99 klatki, czas
procesora i karty, stopień strażnika, rozmiary obrazu, efekty, cienie, siatki, tekstury, pamięć, sektory
i rośliny. Osobno zapisuje każdą automatyczną zmianę jakości z powodem i płynnością przed i po, zmiany
rozmiaru obrazu oraz ukrycie karty. Mieści dwie godziny.

- „Historia jakości” pokazuje podsumowanie i ostatnie zmiany.
- „Zapisz historię” zapisuje plik JSON. Gdy obraz się popsuje, wystarczy ten plik.

W konsoli to samo daje `kernelStudio.recorder.read()`.

Przeglądarka pozwala na jeden pomiar czasu karty naraz. Własny skrypt nie może więc zaczynać
`TIME_ELAPSED_EXT`, tylko powinien czytać `kernelStudio.meter.live().gpu`.

## Testy strażnika

`tests/governor.test.ts` odtwarza bez przeglądarki równą grę, zacięcia, wolny procesor, wolną kartę,
obniżkę bez zysku, powrót, wahania na granicy, ukrytą kartę, stałą rozdzielczość, wyłączony automat
i ponowne uruchomienie. `tests/input.test.ts` pilnuje zasad telefonu.

## Pomiar na telefonie

1. Komputer i telefon muszą być w tej samej sieci Wi-Fi.
2. Na komputerze: `npm.cmd run bench`. Terminal pokaże adres „Network”. Zapora Windows może zapytać
   o zgodę dla sieci prywatnej.
3. W telefonie: adres „Network” z końcówką `/KERNEL/?start=pierwszy-oddech`. Telefon naładowany, bez
   trybu oszczędnego.
4. Przycisk **GFX**, potem **Pomiar szybki** (około 1,5 minuty) i nie dotykać ekranu.
5. Raport zapisuje się na komputerze w `incoming/Graphics_Overhaul/08_Mobile_Benchmarks`. Gdy się nie uda,
   działa przycisk „Zapisz raport”.

Zmierz osobno profil, który gra wybrała sama, i „Oszczędny”. Safari zwykle nie podaje czasu GPU, więc
raport ma wtedy tylko czasy klatek.

## Zasady rzetelnego pomiaru

- Najmniej trzy przebiegi, liczy się środkowy. Wersję starą i nową mierzy się **na przemian**, bo laptop
  po minucie obciążenia ma 88°C i niższe zegary.
- Zimny przejazd (pierwsze wczytanie okolicy) i ciepły podaje się osobno. Średnia ukrywa przycięcia,
  dlatego ważne są P99 i najdłuższa klatka.
- Automat płynności musi być wyłączony, gdy porównuje się koszt obrazu.
- Emulacja telefonu na komputerze sprawdza układ, dotyk i rozdzielczość. **Nie mówi nic o wydajności
  telefonu.**
- Gdy wynik skacze między przebiegami, najpierw trzeba sprawdzić liczbę aktywnych siatek i trójkątów.
  Tak wyszedł na jaw błąd, w którym domy wczytywały się po kilkadziesiąt razy.

## Przed oddaniem zmiany

`npm.cmd run check`, zrzuty tych samych miejsc przed i po w trzech zoomach (5, 12,5 i 34 m), świt, południe,
zmierzch i noc, a po zmianie wspólnego kodu także The Bin.
