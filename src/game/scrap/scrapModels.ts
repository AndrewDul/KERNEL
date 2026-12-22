/** Moduły stert użyte w strefach Z01–Z17. */
export const SCRAP_MODELS = [
  'S_Disc_A',
  'S_Disc_B',
  'S_Chips_A',
  'S_Chips_B',
  'S_Wedge_A',
  'S_Wedge_B',
  'M_Bar_A',
  'M_Bar_B',
  'M_Drop_A',
  'M_Drop_B',
  'M_Elbow_A',
  'M_Elbow_B',
  'L_Fork_A',
  'L_Fork_B',
] as const;

export type ScrapModel = (typeof SCRAP_MODELS)[number];
