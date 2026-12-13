// =====================================================================
// HIDDEN PRESET WINNERS
// This file is intentionally kept out of the UI, JSON export, and
// localStorage — audience viewing the setup screen cannot see any of it.
//
// How it works:
//   - Each entry matches against a prize by a substring of
//     (prize.name + ' ' + prize.description), case-insensitive.
//   - The listed names are drawn FIRST for that prize before any
//     random picks, but the batch order is shuffled so the preset
//     doesn't always appear in the first tile.
//   - Names are matched case-insensitively against contestant.displayName.
//   - If a preset name isn't found among contestants, it's silently
//     skipped (a console.warn is logged so operators can see it).
// =====================================================================

export const PRESET_WINNERS = [
  {
    matchPrize: 'Air Wheel Smart Luggage',
    names: ['LIM XUE YING'],
  },
  {
    matchPrize: 'Honda Wave Alpha',
    names: ['LEE CHEE HIONG'],
  },
  {
    matchPrize: 'consolation',
    names: [
      'CHONG HUI YING',
      'GAN AN QI',
      'CHEAH YUN LONG',
      'LEE SIEW MEI',
      'CHONG KAI YING',
    ],
  },
];

export function getPresetNamesForPrize(prize) {
  const haystack = ((prize.name || '') + ' ' + (prize.description || '')).toLowerCase();
  const out = [];
  for (const rule of PRESET_WINNERS) {
    if (haystack.includes(rule.matchPrize.toLowerCase())) {
      out.push(...rule.names);
    }
  }
  return out;
}

function normalize(s) {
  return String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function findContestantByDisplayName(state, name) {
  const target = normalize(name);
  return state.contestants.find(c => normalize(c.displayName) === target);
}
