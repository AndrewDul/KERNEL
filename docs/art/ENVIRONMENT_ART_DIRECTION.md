# Standard artystyczny otoczenia KERNEL 3D

Przeczytaj przed zmianą roślin, łąki, wody, światła albo barw wsi. Wzorcem ostrości i czytelności jest
Pix. Postacie opisuje [CHARACTER_ART_DIRECTION.md](CHARACTER_ART_DIRECTION.md), a kod
[RENDERING_ARCHITECTURE.md](../engineering/RENDERING_ARCHITECTURE.md).

## Nastrój

Lipcowe popołudnie na polskiej wsi, która jest wnętrzem systemu. Ciepłe słońce, chłodne i miękkie
cienie, soczysta, ale naturalna zieleń, niebieskozielona woda. Świat jest stylizowany, lecz materiały
zachowują się jak prawdziwe.

Unikamy: zieleni fluorescencyjnej i żółtozielonej, szarej mgiełki na całym obrazie, czerni bez
szczegółów, silnej poświaty, kropek kwiatów rozsianych równo po całej łące.

## Drzewa i krzewy

- Korona to kilka **kłębów** różnej wielkości na końcach konarów, z prześwitami między nimi. Nigdy
  jedna kula. Widać fragmenty gałęzi.
- Sylwetka jest asymetryczna i ma pojedyncze pędy wystające poza obrys.
- Wierzch kłębu jest jasny i cieplejszy, spód i środek korony wyraźnie ciemniejsze (`ao` w `trees.py`).
- Liście to kępy zwrócone do nieruchomej kamery. Pojedynczej karty nie wolno zobaczyć z boku.
- Świerk jest wyjątkiem: ma płaskie, ułożone piętrami karty i ostry stożek, bo tak rośnie.
- Każdy uproszczony wariant powstaje z tych samych losów co dokładny. Ubywa kęp, a pozostałe rosną, więc
  sylwetka się nie zmienia.
- Krzewy mają trzy albo cztery odmiany. Sąsiednie krzewy różnią się odmianą, obrotem i skalą.

## Łąka

- Warstwy: ziemia, źdźbła, płaty jednego gatunku kwiatów, pojedyncze sztuki na skraju płatu.
- Między płatami jest **spokojna trawa**. To ona sprawia, że kwiaty i Pix są czytelne.
- Odcień zmienia się szerokimi plamami (`vMeadow`), wspólnie dla ziemi i źdźbeł. Dzięki temu z daleka
  źdźbła mogą zniknąć, a łąka wygląda tak samo.
- Z daleka drobny kontrast gaśnie (`climate.calm`). Szum w oddali jest błędem.

## Światło i barwy

- Pory doby stroi się wyłącznie w tabeli `KEYS` (`src/game/daytime/skyState.ts`).
- Wieś używa neutralnego mapowania tonów, bo zachowuje odcień zieleni w pełnym słońcu. The Bin zostaje
  przy filmowym ACES, które pasuje do nocy.
- Najpierw poprawia się materiał, a dopiero potem barwę całego obrazu.
- Liście prześwitują w słońcu (`tuning.foliage`), ale nie świecą w cieniu.

## Czytelność Pixa

- Nic nie zasłania Pixa, Patcha ani pobliskiego mieszkańca: kępy przed nimi zwijają się do zera.
- Dom, który się odsłania, rozbiera się na sześciany od kalenicy w dół. Nie wolno wracać do kropek
  rozsianych po pikselach.
- Za dachem i pniem widać jasną, niebieską sylwetkę Pixa.
