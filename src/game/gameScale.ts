/**
 * Wielkość postaci i przedmiotów względem plików GLB. Mapa zawsze ma skalę 1.
 *
 * Każdą wartość można zmienić osobno. Kod gry mnoży przez nią wszystkie wymiary związane
 * z danym modelem: promienie kolizji, odległości kroków i interakcji, wysokość lotu
 * i znaczników. Prędkości ruchu się nie zmieniają, tylko tempo animacji, żeby stopy się
 * nie ślizgały.
 */
export const GAME_SCALE = {
  pix: 2,
  mol: 2,
  /** Echo, handlarka i karczmarz. Ich wzrost względem Pixa zapisano już w plikach. */
  characters: 2,
  /** Wszystkie sześć kotów. */
  cats: 2,
  medusas: 2,
  /** Strażnik VAULT-07. */
  guardian: 2,
  /** Biurko, krzesło, komputer, lampka i kubek mają wspólną skalę, bo do siebie pasują. */
  workstation: 2,
  /** Kartka, bloki danych, płyta, przedmioty w szufladach i inne rzeczy do podniesienia. */
  items: 2,
  /** Moduł Przywróć leżący w kontenerze. */
  restoreModule: 2,
} as const;

/*
 * Kontener RESTORE, tak jak cała mapa, zostaje w skali pliku. Ma 3 m wysokości i 2,7 m
 * szerokości w środku, więc powiększony Pix (około 1,8 m) swobodnie do niego wchodzi.
 */
