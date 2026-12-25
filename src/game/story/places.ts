/** Miejsca misji na mapie, w metrach. Zmiana liczby od razu przesuwa przedmiot. */
export const PLACES = {
  /** Kartka z pierwszą cyfrą: Krawędź Kosza, na wschód od domu Patcha. */
  note: { x: -5, z: -43.8 },
  /** Baterie do leczenia: dwie w jaskini C02 i trzy w C03, z dala od wejść. */
  batteries: [
    { x: 58.3, z: -6.5 },
    { x: 58.2, z: 6.2 },
    { x: 58.3, z: 13 },
    { x: 49.8, z: 27 },
    { x: 58.3, z: 27 },
  ],
  /** Trzy kartki dla drukarki, każda w innej części mapy. */
  sheets: [
    { x: -18, z: -14, yaw: 0.5 },
    { x: 26, z: 14, yaw: -0.7 },
    { x: -24, z: 36, yaw: 1.2 },
  ],
  /** Sterta przy strażniku, którą pokazuje mapa z drukarki, i miejsce Pixa przed nią. */
  heap: { x: 38.9, z: -49.6, approach: { x: 39.2, z: -47.5 } },
  /** Walizka przy ścianie w najdalszym pokoju jaskini C03. Kąt 0 to zamek w stronę +Z. */
  suitcase: { x: 55.24, z: 26, yaw: 1.36 },
  /** Miejsce startu nowej gry w domu Patcha. */
  wakeUp: { x: -43.6, z: -56.4, yaw: -Math.PI / 4 },
} as const;
