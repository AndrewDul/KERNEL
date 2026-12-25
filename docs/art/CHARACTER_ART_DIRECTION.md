# Standard artystyczny postaci KERNEL 3D

> **Imiona.** Od 25 grudnia 2026 oficjalne imiona to Patch (nazwa robocza: Mól, pliki `Mol*`) i Hex (nazwa robocza:
> Szóstka albo Handlarka, pliki `Merchant*`). Starsze rendery, źródła i zlecenia używają nazw roboczych.

Przeczytaj ten dokument przed pracą nad każdą kolejną postacią. Wzorcem jakości jest Pix. Zatwierdzone
obrazy referencyjne leżą w `docs/art/references/` (`echo.png`, `merchant.png`, `innkeeper.png`). Obrazka
Pixa nie dołączono, więc wzorcem jest sam model `public/assets/models/Pix.glb`. Budowę plików, szkieletu
i kodu opisuje [CHARACTER_PIPELINE.md](CHARACTER_PIPELINE.md).

Echo, Hex i Host są od 23 grudnia 2026 **zatwierdzonym poziomem jakości**. Dokładne wartości modelowania,
materiałów i renderu, spis zatwierdzonych plików i gotowe studio opisuje
[APPROVED_CHARACTER_RENDERING_STANDARD.md](APPROVED_CHARACTER_RENDERING_STANDARD.md). Tego standardu nie wolno
upraszczać bez wyraźnej zgody reżysera artystycznego.

## 1. Pix jako punkt odniesienia

| Cecha | Pix | Wniosek dla nowych postaci |
| --- | --- | --- |
| Wysokość | 0,864 jednostki (0,907 z antenką), w grze ×2, czyli 1,73 m | Wzrost podaje się jako krotność 0,864 |
| Proporcje | głowa to około 45% wysokości, duże buty, cienkie kończyny | Duża głowa i buty niosą sylwetkę z daleka |
| Trójkąty | 86 856, bez wariantów LOD | Nowe postacie mają trzy warianty |
| Materiały | 14, tekstury 2048 WebP (kolor, normalna, ORM) i emisja 256 | Jeden atlas i najwyżej 6 materiałów |
| Szkielet | 78 kości | 55–95 kości |
| Ruchy | Idle 3 s i Walk 1 s, resztę liczy kod | Pełny zestaw nagranych klipów |

Pix ma mniej technicznych ograniczeń, niż dziś potrzeba, i nie jest górną granicą jakości.

## 2. Język formy

- Każda postać ma **jedną dominującą bryłę** rozpoznawalną jako czarny kształt: Echo pionowa kreska z laską,
  Hex uszy i ogon, Host beczka. Sprawdza się to w kadrze 34 m, gdzie postać ma około 60 pikseli.
- Bryły są zaokrąglone i pełne. Ostre są tylko krawędzie paneli, śruby i okucia.
- Postać jest **maszyną**. Bez futra, włosów, ludzkiej skóry, nosa i ust modelowanych w 3D. Tkanina tylko
  wtedy, gdy ma zadanie (fartuch, ścierka).
- Kamera patrzy z góry pod kątem 35°. Czubek głowy, barki, tył i podeszwy muszą być równie dopracowane jak przód.

| Postać | Wzrost względem Pixa | Charakter |
| --- | --- | --- |
| Echo | 1,40–1,55 | spokojny, mądry, melancholijny; najwyższy i smukły |
| Hex, handlarka | 1,10–1,20 bez uszu | bystra, pewna siebie, zadziorna, szybka |
| Karczmarz (Host) | 1,15–1,30 | serdeczny, gościnny, ciężki |

## 3. Modelowanie twardych powierzchni

- Każdy ruchomy staw pokazuje mechanizm: przegub, tuleję, pierścień, uszczelkę i oś. Panele nie wchodzą w siebie.
- Pancerz składa się z paneli. Podział robią rowki (2–3 mm w jednostkach ×1000), a w miejscach łączeń są śruby.
- Fazy mają **różną szerokość**: duże na obudowach, małe na okuciach. Normalne ważone polem, bez widocznych ścianek.
- Dłoń ma pięć palców na osobnych kościach. But ma cholewkę, panel, uszczelkę i bieżnik.
- Zakazane: przypadkowe prymitywy, powtórzony ornament bez funkcji, detale mniejsze niż piksel w kadrze 4 m.

## 4. Materiały PBR

| Materiał | Metaliczność | Szorstkość |
| --- | --- | --- |
| Emalia | 0 | 0,25–0,45 |
| Odsłonięty metal, mosiądz, miedź, cyna | 0,85–1 | 0,22–0,5 |
| Guma i uszczelki | 0 | 0,55–0,85 |
| Wyświetlacz i szkło | 0 | 0,05–0,22 |
| Drewno | 0 | 0,45–0,7 |
| Tkanina | 0 | 0,85–0,95 |

- Zużycie wynika z miejsca: odpryski na krawędziach i wypukłościach, brud w rowkach. Pod odpryskiem widać
  podkład, a na krawędzi metal. Bez jednolitego szumu na całym modelu.
- Kolor bazowy nie zawiera światła ani cieni. Okluzja jest osobno w kanale R tekstury ORM.
- Elementy świecące mają siłę emisji 1,2–5. Świecą kolorem, a nie bielą, i nie wywołują dużej poświaty.

Palety: **Echo** postarzana kość słoniowa, petrol, przygaszony turkus, ciemna stal, stary mosiądz, bursztyn.
**Hex** pomarańcz, krem, grafit, mięta. **Host** butelkowa zieleń, dąb, miedź, żelazo, len, bursztyn.

## 5. Tekstury

- Źródła 4096 × 4096 (kolor, ORM, normalna) w `KERNEL_3D_zrodla/postacie/tekstury/`. W grze WebP 2048,
  a w LOD1 1024. LOD2 korzysta z tekstur wczytanego dokładniejszego wariantu.
- Wszystkie LOD mają **ten sam układ UV**, więc jeden atlas wystarcza.
- Projekt nie ma transkodera KTX2, dlatego format to WebP, tak jak u Pixa. Mipmapy i filtrowanie
  anizotropowe włącza silnik.

## 6. Twarze

- **Wyświetlacz** (Hex, Host) rysuje shader wzorem, a nie obrazkiem. Jest ostry w każdym zbliżeniu i płynnie
  zmienia minę. Usta pokazuje tylko Hex.
- **Obiektywy** (Echo) grają powiekami, wielkością pierścienia, obrotem pierścienia ostrości, jasnością
  i pochyleniem głowy.
- Wspólny zestaw emocji: Neutral, Happy, Sad, Curious, Surprised, Thinking, Suspicious, Annoyed, Excited,
  Talking, Listening, Sleeping. Każda musi być czytelna przy głowie wysokiej na 120 pikseli.
- Mruganie jest nieregularne, czasem podwójne. Wzrok ma ograniczony zakres i regularnie wraca do ruchu z klipu.

## 7. Rig i animacja

- Sztywne części należą do jednej kości i się nie odkształcają. Gną się tylko tkanina, harmonijki i ciecz.
- Ruch ma przygotowanie, łagodny start i koniec, przeniesienie ciężaru, ruch wtórny (latarnia, ogon, uszy,
  ścierka) i asymetrię. Echo jest wolny i oszczędny, Hex szybka, Host ciężki.
- Stopa stojąca na ziemi nie przesuwa się i ma wysokość 0. Dłoń trzymająca rekwizyt ma stały chwyt.
- Rekwizyty i efekty są sterowane znacznikami w klipie, a nie osobnym zegarem.

## 8. Budżety

| | Trójkąty LOD0 | LOD1 | LOD2 | Kości |
| --- | --- | --- | --- | --- |
| Echo | 50–90 tys. | 25–45 tys. | 8–15 tys. | 55–80 |
| Hex | 65–110 tys. | 30–55 tys. | 10–20 tys. | 65–95 |
| Host | 70–120 tys. | 35–60 tys. | 12–22 tys. | 60–90 |

Wariant wybiera **wysokość postaci na ekranie w pikselach**, bo kamera jest ortogonalna i odległość nic nie znaczy:
LOD0 od 430 px, LOD1 od 150 px, niżej LOD2. Powrót do prostszego wariantu ma 15% zapasu.

## 9. Pora dnia

Postać musi być czytelna o świcie, rano, w południe, po południu, o zachodzie, o zmierzchu, głęboką nocą
i we wnętrzu. Nie wolno wypiekać barwnego światła. W nocy pomagają: emisja, światło księżyca, najbliższe lampy
i latarnia Echo.

## 10. Kontrola jakości

Dowodem wykonania są tylko rendery prawdziwego modelu, nigdy grafika koncepcyjna. Dla każdej postaci:

1. widoki: przód, tył, lewa, prawa, 3/4, góra, twarz i stawy z bliska;
2. światło: studio, dzień i noc w grze; kadr startowy, największe przybliżenie i oddalenie;
3. wspólne zdjęcie z Pixem na jednym podłożu;
4. wszystkie ruchy na planszach klatek i `sprawdz.py` (poślizg stóp, sięganie, skoki, szew pętli);
5. wszystkie emocje na jednej planszy;
6. `npm run check` oraz pomiar czasu klatki w podglądzie postaci `?postacie`;
7. porównanie z obrazem referencyjnym i lista różnic.
