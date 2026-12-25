# Pierwszy oddech: stan rozbudowy wsi

> **Imiona.** Od 25 grudnia 2026 oficjalne imiona to Patch (nazwa robocza: Mól, pliki `Mol*`) i Hex (nazwa robocza:
> Szóstka albo Handlarka, pliki `Merchant*`). Starsze rendery, źródła i zlecenia używają nazw roboczych.

Stan na 24 grudnia 2026. Zmiany nie są zatwierdzone w git. Kopia sprzed pracy leży w
`incoming/kopia_przed_pierwszym_oddechem_2026-12-24`, a obrazy kontrolne w `incoming/Pierwszy_Oddech_kontrola`.

| Funkcja | Źródło | Sprawdzone w grze | Testy | Dowód | Otwarte |
|---|---|---|---|---|---|
| Gospoda: Host, taca, posiłki, sprzątanie | `village/life/host.ts`, `inn.ts`, `orders.ts` | dwa stoliki, zmiana miejsca, Pix na drodze Hosta | `villageLife` | `gospoda_trasa_hosta.jpg`, `rzuty/` | najwęższe przejście 1,64 m przy stoliku dla dwojga |
| Bilard, rzutki, szachy | `village/games`, `poolTable.ts`, `dartLane.ts`, `chessTable.ts` | po jednej pełnej partii, przegrana stawka w szachach | `villageGames`, `villageLife` | `bilard_koniec.jpg`, `szachy_mat.jpg` | wygrana i remis w szachach tylko w testach |
| Sklep Hex | `merchant.ts`, `shopState.ts` | zakup, porównanie, podgląd 3D | `villageLife` | | sprzedaż, odkup, zamówienie i odbiór po 3 minutach przeklikane |
| Łódka, 7 ulepszeń, wciągarka | `sailing.ts`, `boatRules.ts`, `boat.ts` | rejs, ląd, cumowanie, wznowienie z zapisu, wydobycie silnika | `villageLife` | `lodka_i_wedkowanie.jpg` | wiosła przy pustym akumulatorze tylko w testach |
| Wędkowanie | `angling.ts`, `fishingRules.ts` | pomost, łódka i oba brzegi | `villageLife` | `wedkowanie_z_lodki_poprawione.jpg` | |
| Pracownia i ciało Pixa | `bodyShop.ts`, `pixBody.ts` | wszystkie strefy, cztery wymiany, powrót do Kosza | `villageLife` | `pracownia.jpg` | mocny pakiet w VAULT-07 zamontowany w grze, Strażnik wstaje i przechodzi przejście 1,7 m (`tests/wardenWalk.test.ts`) |
| 15 zwierząt | `village/animals`, `tools/village/animals.py`, `farm.py` | wszystkie gatunki | `villageAnimals` | `zwierzeta_w_grze_1.jpg`, `_2.jpg` | |
| Animacje Pixa | `moments.ts`, `villageOwl.ts`, `animation/reflexes.ts` | wszystkie scenki, także pukanie do trzech domów, sowa na dziobie i deszcz w Koszu | | `animacje_pixa.jpg`, `drabina_i_galaz.jpg`, `proby_koncowe/` | |
| Mapa | `dev/villageMapBaker.ts` | nowy obraz porównany ze starym | `map` | `mapa/` (poprzednie obrazy) | przepalenie dotyczy tylko `dev/mapBaker.ts` Kosza, tam bez zmian |

## Pomiar

RTX, 1366×768, godzina 13, mediana z trzech przebiegów, czas klatki w ms (w nawiasie P95) i polecenia rysowania.
Stara wersja była mierzona wcześniej niż końcowa, a nie na przemian z nią.

| Miejsce | Przed | Po | Polecenia przed / po |
|---|---|---|---|
| Centrum | 7,0 (7,9) | 7,2 (9,1) | 143 / 167 |
| Przed gospodą | 6,9 (8,1) | 8,1 (9,9) | 136 / 178 |
| W gospodzie | 7,1 (8,8) | 10,3 (12,3) | 188 / 250 |
| W sklepie | 7,2 (9,0) | 9,2 (11,5) | 181 / 195 |
| Pomost | 6,9 (8,1) | 8,1 (9,6) | 95 / 120 |
| Młyn i zagroda | 7,8 (9,6) | 8,6 (10,7) | 207 / 205 |
| Łąka krów | 6,9 (8,2) | 7,1 (8,4) | 157 / 172 |

Emulacja telefonu 390×844, jeden przebieg: najwyżej 140 poleceń i 0,86 mln trójkątów przy limitach 250 i 1,5 mln.
Największe oddalenie i prawdziwy telefon nie były mierzone.

## Odtworzenie modeli

`houses.py`, `props.py`, `world.py` (woła `expand.py`, `farm.py` i `island.py`), `nav.py`, `ground.py`, `interiors.py`, `animals.py`, `icons.py`.
Każdy ma polecenie w nagłówku. Meble domu, stado i bile rysuje jedna siatka z kośćmi: `village/boneMesh.ts`.

## Próby końcowe

Wieś przeszedłem klikaniem, z włączonymi kolizjami. Najmniejszy odstęp Pixa od przeszkody wyniósł 0,74 m.

Ciągła gra w czasie rzeczywistym, 1366×768, chodzenie między domami, wnętrzami, zagrodą i pomostem:

| Minuta | Mediana (ms) | P95 | P99 | Najdłuższa klatka |
|---|---|---|---|---|
| 1 | 7,1 | 14,0 | 14,7 | 42 |
| 2 | 7,0 | 14,0 | 14,3 | 84 |
| 3 | 7,1 | 14,0 | 14,2 | 35 |
| 4 | 7,2 | 14,0 | 14,3 | 49 |
| 5 | 7,0 | 14,0 | 14,2 | 76 |

Błędów w konsoli nie było. Pamięć od drugiej minuty trzyma się 460–500 MB.

Gdy Pix zawraca w najwęższym przejściu w Koszu, przechodzi przez Strażnika, zamiast się na nim zablokować.

## Poprawki po grze Andrzeja (25 grudnia)

- Gospoda: Host przerywa zajęcia dla zabicia czasu, gdy ktoś zamówi, i chodzi szybciej. Podanie do stołu trwa 32–42 s zamiast 56–117 s. Kadr pokazuje go przy pracy.
- Bilard: wskazanie to kierunek lotu białej, przytrzymanie to siła. Krótkie dotknięcie tylko celuje.
- Łódka: domknięte dno, sucho aż do pawęży, kręgi na wodzie omijają pokład. Łódka odbija od pomostu na otwartą wodę i zsuwa się z mielizny. Przy pustym akumulatorze wiosła pracują same.
- Jezioro: mapa ruchu ma 4 × 4 sektory (`WALK_SIZE` 256 m od −96), teren −1 do 4. Granica żeglugi to `LAKE`, a prąd zawraca łódkę. Ląd na południe od wsi nadal jest tylko krajobrazem.
- Wyspa: `tools/village/island.py` i `ISLAND` w `boatRules.ts` mają te same liczby. Test: `tests/villageLake.test.ts`.
- Mapa: nowy kadr z `middle` w `projection.ts`, obrazy zapisane od nowa, poprzednie w `incoming/Pierwszy_Oddech_kontrola/mapa/przed_jeziorem`.

Druga runda tego samego dnia:

- Wirująca głowa Hosta: `BodyPoser.apply` liczył obrót na nieświeżych macierzach kości, więc dokładał go do poprzedniej klatki. Test: `tests/bodyPose.test.ts`.
- Gospoda: przycisk „Zjedz”, nowa animacja jedzenia, Pix staje przy samej ladzie, a Host przenosi niedojedzone danie za gościem (`nextMove`).
- Sklep: koszyk (`addToCart`, `checkout`), „Kupione teraz” i plecak w panelu bocznym. Hex patrzy na Pixa (`Agent.isAttentive`), a kadr pokazuje oboje z boku.
- Łódka: `BoatState.drive` to silnik albo wiosła, zmiana przyciskiem lub R. Silnik 5 m/s, z mocniejszym 7, wiosła 2,8, z Patchem 3,4. Wiosłuje Patch, a gdy go nie ma, Pix ze środkowej ławki.

Trzecia runda i zmiana imion:

- Klikanie: kliknięcie w świat tylko prowadzi Pixa, w obu rozdziałach. Akcje wybiera się z kafelków.
- Znacznik: `ui/map/waypoint.ts`, osobny dla każdego świata. Znika, gdy Pix dojdzie na 2,5 m, i przy nowej grze.
- Sklep: rzeczy bez modelu nie leżą już na ladzie jako skrzynka. Hex dochodzi do lady prostą drogą (`#isStraight`), bo za ladą jest ciaśniej niż 1,68 m.
- Woda: zera i jedynki na jeziorze w `waterMaterial.ts`. Telewizor: `television` w `furniture.py`.
- Imiona Patch i Hex: teksty w `src/i18n`, napis w atlasie `bryly_printed`, komentarze i dokumenty. Pilnuje ich `tests/names.test.ts`.
