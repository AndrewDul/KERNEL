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
wolnych z rzędu. Najpierw znika okluzja, potem rzadsze odbicia i dwie próbki MSAA, a dopiero na końcu
rozdzielczość, nie niżej niż 62%. Do lepszego stopnia wraca po coraz dłuższym czekaniu, więc obraz nie
pulsuje. Gdy mniejszy obraz nic nie daje, wraca pełny, bo hamuje procesor. Gracz może go wyłączyć i wtedy
nic nie zmienia obrazu po cichu.

## Roślinność

| Element | Plik | Zasada |
| --- | --- | --- |
| Kępy liści | `villageShader.ts` (`LEAF_VERTEX`) | 5 wierzchołków ustawianych przodem do kamery w shaderze |
| Głębia liści | `instances.ts`, `materials.ts` | bliźniacze siatki zapisują samą głębię, potem kolor liczy się raz na piksel |
| Brzegi liści | `LEAF_COVER` | krycie próbek MSAA z alfy przeliczonej na szerokość piksela |
| Udział kęp | `climate.leafShare` | maleje płynnie z zoomem, a pozostałe kępy rosną |
| Łąka | `flora.ts`, `plantBeds.ts` | każdy gatunek to jedno polecenie rysowania, kwadraty po 8 m |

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
