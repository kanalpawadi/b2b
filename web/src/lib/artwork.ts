// Which garment drawing stands for a category. An admin can choose one; until
// then it is worked out from the category's name.

export const GARMENTS = ['vest', 'brief', 'trunk', 'bra', 'panty', 'slip', 'nighty', 'night_suit', 'thermal', 'cloth'] as const;
export type Garment = (typeof GARMENTS)[number];

export const GARMENT_LABEL: Record<Garment, string> = {
  vest: 'Vest', brief: 'Brief', trunk: 'Trunk', bra: 'Bra', panty: 'Panty',
  slip: 'Slip', nighty: 'Nighty', night_suit: 'Night suit', thermal: 'Thermal', cloth: 'Folded cloth',
};

// First match wins, so the longer and more particular names come first.
const RULES: [RegExp, Garment][] = [
  [/night\s*-?\s*(suit|set|wear)|pyjama|pajama|lounge|co-?ord/, 'night_suit'],
  [/night(y|ie|ies|\s*gown|\s*dress)|gown|maxi/, 'nighty'],
  [/thermal|warmer|winter|quilted|body\s*warm/, 'thermal'],
  [/\bbras?\b|brassi?ere|bralette/, 'bra'],
  [/pant(y|ies)|hipster|bikini|bloomer|(ladies|women|girl)\S*\s.*\b(brief|underwear)/, 'panty'],
  [/slip|camisole|\bcami\b|petticoat|spaghetti|shimmy|chemise/, 'slip'],
  [/trunk|boxer|\bshorts?\b|drawer/, 'trunk'],
  [/brief|underwear|undergarment|langot/, 'brief'],
  [/vest|bani[ay]+n|singlet|sando|tank/, 'vest'],
];

export function guessGarment(name: string): Garment {
  const n = name.toLowerCase();
  return RULES.find(([re]) => re.test(n))?.[1] ?? 'cloth';
}

export const garmentFor = (c: { name: string; artwork?: string | null }): Garment =>
  GARMENTS.includes(c.artwork as Garment) ? (c.artwork as Garment) : guessGarment(c.name);
