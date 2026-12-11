// Which catalogue category a Tally stock group belongs to, so a supplier's
// Tally purchases can show which categories they supply. Only groups whose
// match is clear are listed; a group that isn't here simply adds no category
// (the item search still finds the supplier by the item's own name).
//
// Keys are Tally stock-group names, lower case. Values are catalogue category ids.
export const TALLY_GROUP_CATEGORY: Record<string, number> = {
  'ice crush': 1, // Crushed Ice Cut
  'mozonite': 34, // Moissanite
  'green neno': 3, // Nano
  'blue neno': 3,
  '3a shapes': 35, // 3A Quality CZ
  '7a quality': 32, // 7A Quality
  'aa shapes': 54, // AA Shape
  'glass': 15, // Glass Stones
  'semi precious': 24, // Semi Precious Stones
  'lab grown': 6, // Lab Grown Stones
  'mop': 44, // MOP (Mother Of Pearl)
  'opal': 9, // Synthetic Opals
  'black onyx': 8, // Onyx
  'evil eye': 7, // Evil Eye
  'laser': 53, // Laser Engraved
  'ceramic': 40, // Ceramic
  'crystal': 17, // Crystal
  'polki': 19, // Flat Polki & Foil Polki
  'preform': 27, // Preform & Balls
  'balls': 27,
  'red chatam': 26, // Ruby Opaque (Chatam)
  'red one side polish shapes': 55, // One Side Polished
  'red one side polish round': 55,
  'green one side polish': 55,
  'acceciries': 50, // Accessories
};

/** Item-name words that name a category on their own (checked before the group). */
export const TALLY_ITEM_WORD_CATEGORY: [RegExp, number][] = [
  [/\bpota\b/i, 51], // Ruby Pota
  [/\bmoissanite|mozonite\b/i, 34],
];

export function categoryForTallyItem(item: string, group: string): number | null {
  for (const [re, id] of TALLY_ITEM_WORD_CATEGORY) if (re.test(item)) return id;
  return TALLY_GROUP_CATEGORY[group.trim().toLowerCase()] ?? null;
}
