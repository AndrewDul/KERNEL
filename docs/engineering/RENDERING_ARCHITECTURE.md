# Budowa obrazu KERNEL 3D

Babylon.js 9 na WebGL 2. Kamera jest ortogonalna, izometryczna i patrzy stale wzdłuż (−1, −1, −1), a zoom
to wysokość kadru od 4 do 34 m. Wiele rozwiązań wprost korzysta z tego, że kierunek się nie zmienia.

## Droga piksela

1. **Płótno** ma gęstość `min(DPR, profil.pixelRatio)` i nie zmienia się w trakcie gry (`src/engine.ts`).
   Napisy i interfejs są zawsze ostre.
2. **Świat** rysuje się na osobnym obrazie z MSAA. Jego wielkość to najwyżej `pixelBudget` profilu razy
   stopień strażnika płynności (`src/game/postprocess.ts`, `baseScale`).
3. Okluzja otoczenia (tylko z profilem, który ją ma) czyta głębię zapisaną w kanale alfa. Materiał może
   się z niej wypisać wartością `NO_OCCLUSION`, robią tak liście.
4. Poświata, naświetlenie, mapowanie tonów i korekcja barw w jednym przebiegu.
5. FXAA i wyostrzanie w ostatnim kroku, który powiększa obraz do płótna. Z daleka wyostrzanie słabnie, bo wzmacniałoby migotanie (`calm`).

Nie ma podwójnego skalowania: `hardwareScalingLevel` odpowiada tylko za gęstość płótna.

## Strażnik płynności

`ResolutionGovernor` (`src/game/quality.ts`) mierzy okna po 1,5 s i zmienia stopień dopiero po dwóch
wolnych z rzędu. Przerwy dłuższe niż 0,25 s (ukryta karta, wczytywanie) i sekunda po nich się nie liczą.
Są dwa zestawy zasad, a wybiera je urządzenie (`guard`), nie profil:

| Zasada | `sharp`, komputer | `smooth`, ekran dotykowy |
| --- | --- | --- |
| Kolejność | okluzja, potem 92% i 85% | okluzja, 2 próbki MSAA i rzadsze odbicia, potem 90% do 62% |
| Najniżej | 85% i 4 próbki MSAA | 62% i 2 próbki MSAA |
| Kiedy zmniejsza obraz | poniżej 75% celu | poniżej 87% celu |
| Skok | zawsze o jeden stopień | do trzech naraz poniżej 60% celu |
| Ocena zysku | po każdym zmniejszeniu, 4% | po czterech stopniach, 4% |
| Procesor zajęty ponad 80% klatki | nie zmniejsza obrazu | nie sprawdza |
| Następne uruchomienie | pełny obraz | zapamiętany stopień, o jeden lepszy |

Gdy obniżka nic nie dała, wraca poprzedni obraz, a kolejna próba czeka minutę, potem dwie i cztery.
Powrót do lepszego obrazu wymaga 8 s z płynnością co najmniej 95% celu. Jeśli po powrocie gra zaraz znów
zwolni, następne czekanie jest dwa razy dłuższe, najwyżej dwie minuty, więc obraz nie pulsuje.

Zasady `smooth` działają tak jak przed zmianą, bo obraz na iPhonie jest zatwierdzony.

Gracz ma w ustawieniach trzy wybory: adaptacyjną grafikę, rozdzielczość świata (100, 90, 85, 80% albo
automatyczną) i limit klatek. Stałej rozdzielczości strażnik nie rusza i ogranicza tylko efekty.
Wyłączona adaptacyjna grafika zostawia profil i wybraną rozdzielczość bez zmian.

### Dlaczego obraz na komputerze się psuł

Poprzedni strażnik przeskakiwał po trzy stopnie, oceniał zysk dopiero na dole i schodził do 62%
z dwiema próbkami MSAA. Na Intel Iris Xe przy 2560 × 1271 pełny obraz zajmuje karcie ponad 30 ms, więc
schodził na sam dół i wracał najwyżej częściowo. Chrome na laptopie z dwiema kartami bierze zintegrowaną,
gdy Windows ma dla niego „Oszczędzanie energii”. Nazwę karty podaje Studio.

## Roślinność

| Element | Plik | Zasada |
| --- | --- | --- |
| Kępy liści | `villageShader.ts` (`LEAF_VERTEX`) | 5 wierzchołków ustawianych przodem do kamery w shaderze |
| Głębia liści | `instances.ts`, `materials.ts` | bliźniacze siatki zapisują samą głębię, potem kolor liczy się raz na piksel |
| Brzegi liści | `LEAF_COVER` | krycie próbek MSAA z alfy przeliczonej na szerokość piksela |
| Udział kęp | `climate.leafShare` | maleje płynnie z zoomem, a pozostałe kępy rosną |
| Łąka | `flora.ts`, `plantBeds.ts` | każdy gatunek to jedno polecenie rysowania, kwadraty po 8 m |
| Ruch wokół Pixa | `villageShader.ts`, `flora` | cała kępa przechyla się od korzeni i nie zmienia długości |
| Sylwetka zza przeszkód | `withoutSilhouette` | rośliny oznaczają swoje piksele w szablonie, więc zarys Pixa je omija |

Cienie chmur i odcienie łąki ziemia, trawa i liście liczą w wierzchołkach, bo plamy mają ponad trzy metry.
Shader trawy nie używa `discard`: kępy w otwartym domu znikają w shaderze wierzchołków.

Liście rysują się po terenie i domach, dzięki czemu zasłonięte kępy nie liczą światła. Shader głębi
i shader koloru liczą położenie tą samą funkcją, a kolor ma 8 mm przesunięcia do kamery, bo dwa różne
programy nie dają identycznych bitów.

## Wczytywanie bez przycięć

- `villageWorker.ts` rozpakowuje i liczy modele, teren i rośliny w osobnym wątku. Gdy wątek nie działa,
  `JobRunner` liczy to samo na głównym.
- `frameQueue` tworzy bufory karty graficznej po najwyżej 3 ms na klatkę.
- Brakujące warianty modeli dobierają się w wolnych chwilach, więc zoom nie czeka na plik.
- Postacie wczytują się i rysują próbnie za ekranem startowym (`preload` i `rehearse` w `villagers.ts`),
  bo sterownik kończy kompilację shadera dopiero przy pierwszym rysowaniu.

## Odbicia w wodzie

`waterMirror.ts` ucina świat pod wodą własną macierzą rzutu. Nie wolno wracać do `scene.clipPlane`:
zmienia definicje wszystkich materiałów, więc pierwszy widok wody kompilował je od nowa i zatrzymywał
grę na 0,7 s. Z tego samego powodu obraz odbicia jest odwrócony w poziomie.

## Pułapki

- Dodatki shaderów (`ShadersInclude`) trzeba importować jawnie. Brak importu wiesza kompilację bez błędu.
- Zamiana przez `'!wyrażenie'` w dodatku materiału musi zawierać końcowy średnik.
- Fragment GLSL w stałej musi być zdefiniowany przed użyciem, bo po spakowaniu staje się `undefined`.
- `Mesh.setVerticesBuffer` trafia do wspólnej geometrii, także przy macierzach egzemplarzy.
