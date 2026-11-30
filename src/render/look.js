/**
 * Character and creature looks. Pure data → data, no DOM, so it is shared by
 * the game, the Creator and the tests.
 *
 * Any character, NPC or enemy template may carry an optional `look`:
 *
 *   "look": {
 *     "body": "humanoid",     // humanoid | small | large | beast | critter | insect | blob | skeleton
 *     "build": "normal",      // slim | normal | broad   (humanoids)
 *     "skin": "#e0b48a",      // skin, fur, scales or slime
 *     "hair": "#6b3a1e",
 *     "hairStyle": "short",   // none | short | long | ponytail | spiky | mohawk
 *     "beard": false,
 *     "headgear": "none",     // none | hood | helmet | crown | horns | hat | bandana
 *                             // wasteland: gasmask | goggles | beanie | facewrap
 *     "outfit": "#2e5d8a",    // clothes or armor
 *     "trim": "#d4ac0d",      // belt, collar, cape edge
 *     "cape": false,
 *     "gear": [],             // pads | vest | bandolier | backpack (one or a list)
 *     "grime": false,         // dirt, patches and a torn hem (wasteland)
 *     "ears": "round",        // round | pointy
 *     "eyes": "#1b1b1b",
 *     "height": 1,            // 0.75 - 1.3   (Character Studio sliders)
 *     "width": 1,             // 0.75 - 1.35  (default from build)
 *     "head": 1,              // 0.8 - 1.35   head size
 *     "limbs": 1,             // 0.7 - 1.4    arm and leg thickness
 *     "extras": [],           // wings | tail | spikes | horns | tusks | glow
 *     "accent": "#552222"     // color of wings and tail (default: darker skin)
 *   }
 *
 * Every field is optional. Missing fields are filled in from the old single
 * `color` and from the name/tags (a "Wolf" becomes a beast, a "Goblin" is
 * small with pointy ears, a "Skeleton" is bones), so old content keeps
 * working and already looks better.
 */
import { noise, parseColor } from './iso.js';

export const BODIES = ['humanoid', 'small', 'large', 'beast', 'critter', 'insect', 'blob', 'skeleton'];
export const BUILDS = ['slim', 'normal', 'broad'];
export const HAIR_STYLES = ['none', 'short', 'long', 'ponytail', 'spiky', 'mohawk'];
export const HEADGEAR = ['none', 'hood', 'helmet', 'crown', 'horns', 'hat', 'bandana', 'gasmask', 'goggles', 'beanie', 'facewrap'];
export const GEAR = ['pads', 'vest', 'bandolier', 'backpack'];
export const EXTRAS = ['wings', 'tail', 'spikes', 'horns', 'tusks', 'glow'];
export const EARS = ['round', 'pointy'];

/** Slider ranges for the Character Studio: [min, max, step]. */
export const SLIDERS = {
  height: { label: 'Height', min: 0.75, max: 1.3, step: 0.05 },
  width: { label: 'Width', min: 0.75, max: 1.35, step: 0.05 },
  head: { label: 'Head size', min: 0.8, max: 1.35, step: 0.05 },
  limbs: { label: 'Arms & legs', min: 0.7, max: 1.4, step: 0.05 },
};
const BUILD_WIDTH = { slim: 0.84, normal: 1, broad: 1.22 };
const clampNum = (v, { min, max }, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(max, Math.max(min, Number(v))) : d);

const SKINS = ['#f3d2b3', '#e0b48a', '#c68e5e', '#a0673f', '#6e4428', '#f0c8a0'];
const HAIRS = ['#2b1d14', '#5a3a22', '#8a5a2b', '#c9a15a', '#d8d0c0', '#7a2e1e', '#1b1b1b'];

/** Creature-type tags that say what body to draw (class tags like "hound" do not). */
const TAG_BODIES = { beast: 'beast', undead: 'skeleton', ooze: 'blob', vermin: 'critter', swarm: 'insect', insect: 'insect', giant: 'large', mutant: 'large' };

/**
 * Post-apocalyptic people, guessed from their names when no look says
 * otherwise: [name pattern, defaults].
 */
const WASTELAND = [
  [/\b(raiders?|marauders?|bandits?|psychos?|warlords?)\b/, { hairStyle: 'mohawk', gear: ['pads'], grime: true, outfit: '#5a3e2b', trim: '#8a3324' }],
  [/\b(ghouls?|irradiated|rotters?)\b/, { skin: '#9aa37a', hairStyle: 'none', grime: true, eyes: '#d8c040', outfit: '#5a4a3a', trim: '#3b2a17' }],
  [/\b(mutants?|behemoths?)\b/, { skin: '#7f9a5a', hairStyle: 'none', gear: ['pads'], grime: true, outfit: '#4a4436' }],
  [/\b(scav(enger)?s?|wanderers?|wastelanders?|drifters?|nomads?)\b/, { headgear: 'goggles', gear: ['backpack'], grime: true, outfit: '#7a6a4f', trim: '#8a5a2b' }],
  [/\b(survivors?|settlers?|refugees?)\b/, { headgear: 'beanie', grime: true, outfit: '#5f6b4a', trim: '#7a2e1e' }],
  [/\b(soldiers?|troopers?|militia|rangers?|guards?)\b/, { headgear: 'helmet', gear: ['vest'], outfit: '#4f5a3a', trim: '#2b2018' }],
  [/\b(stalkers?|cultists?|purifiers?)\b/, { headgear: 'gasmask', gear: ['bandolier'], grime: true, outfit: '#3d3f3a', trim: '#6b4a2b' }],
];

/** Guess what kind of body a creature has from its name/id, then its creature-type tags. */
export function guessBody(text, tags = []) {
  const s = String(text).toLowerCase().replace(/_/g, ' ');
  if (/\b(slime|ooze|jelly|blob|pudding)/.test(s)) return 'blob';
  if (/\b(skeleton|bones?|lich)\b/.test(s)) return 'skeleton';
  if (/roach|\b(ants?|beetles?|spiders?|scorpions?|insects?|bugs?|crabs?|ticks?|mantis|flies|fly|wasps?|locusts?)\b/.test(s)) return 'insect';
  if (/\b(rats?|bats?|snakes?|mole ?rats?|lizards?|weasels?)\b/.test(s)) return 'critter';
  if (/\b(wol(f|ves)|dogs?|mutts?|hounds?|wargs?|bears?|boars?|cats?|lions?|tigers?|panthers?|fox(es)?|horses?|coyotes?|hyenas?)\b/.test(s)) return 'beast';
  if (/\b(ogres?|trolls?|giants?|golems?|brutes?|minotaurs?|mutants?|behemoths?|abominations?)\b/.test(s)) return 'large';
  if (/\b(goblins?|kobolds?|gnomes?|halflings?|imps?|child|dwar(f|ves))\b/.test(s)) return 'small';
  for (const t of tags) if (TAG_BODIES[t]) return TAG_BODIES[t];
  return 'humanoid';
}

function pick(list, key, salt) {
  return list[Math.floor(noise(key.length * 31 + salt, [...key].reduce((a, c) => a + c.charCodeAt(0), 0)) * list.length)];
}

function lum(c) {
  const [r, g, b] = parseColor(c);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * Fill in every field of a look. `who` is { name, template, color, tags,
 * kind, look }. Defaults vary a little per name, so two NPCs without a look
 * still differ.
 */
export function resolveLook(who = {}) {
  const s0 = `${who.name ?? ''} ${who.template ?? ''}`.toLowerCase().replace(/_/g, ' ');
  const theme = WASTELAND.find(([re]) => re.test(s0))?.[1] ?? {};
  const given = { ...theme, ...(who.look ?? {}) };
  const key = String(who.template ?? who.name ?? 'someone');
  const text = `${who.name ?? ''} ${who.template ?? ''}`;
  const tags = who.tags ?? [];
  const body = BODIES.includes(given.body) ? given.body : guessBody(text, tags);
  const color = who.color || (who.kind === 'enemy' ? '#e74c3c' : '#cccccc');
  const s = text.toLowerCase();

  // creature colors: the old map color is their skin/fur
  const creature = body !== 'humanoid' && body !== 'large' && body !== 'small';
  const greenish = /goblin|orc|troll|kobold/.test(s);
  const skin = given.skin ?? (creature || greenish ? color : body === 'skeleton' ? '#e8e2cf' : pick(SKINS, key, 1));
  // an almost-white map color (the classic '@' hero) makes a dull outfit; use a hero blue
  const outfit = given.outfit ?? (greenish ? '#6b4f2e' : lum(color) > 0.92 ? '#3a6ea5' : color);

  return {
    body,
    build: BUILDS.includes(given.build) ? given.build : body === 'large' ? 'broad' : 'normal',
    skin,
    hair: given.hair ?? pick(HAIRS, key, 2),
    hairStyle: HAIR_STYLES.includes(given.hairStyle) ? given.hairStyle
      : greenish || body === 'skeleton' || creature ? 'none' : pick(['short', 'short', 'long', 'ponytail', 'spiky'], key, 3),
    beard: given.beard ?? (/elder|chief|king|dwarf/.test(s) && !greenish),
    headgear: HEADGEAR.includes(given.headgear) ? given.headgear : /chief|king|queen/.test(s) ? 'crown' : 'none',
    outfit,
    trim: given.trim ?? (greenish ? '#3b2a17' : '#2b2018'),
    cape: given.cape ?? false,
    gear: (Array.isArray(given.gear) ? given.gear : given.gear ? [given.gear] : []).filter((g) => GEAR.includes(g)),
    grime: !!given.grime,
    ears: given.ears ?? (greenish || /elf|imp/.test(s) ? 'pointy' : 'round'),
    eyes: given.eyes ?? (body === 'skeleton' ? '#e05a4a' : creature ? '#f1c40f' : '#1b1b1b'),
    height: clampNum(given.height, SLIDERS.height, 1),
    width: clampNum(given.width, SLIDERS.width, BUILD_WIDTH[BUILDS.includes(given.build) ? given.build : body === 'large' ? 'broad' : 'normal']),
    head: clampNum(given.head, SLIDERS.head, 1),
    limbs: clampNum(given.limbs, SLIDERS.limbs, 1),
    accent: given.accent ?? null, // wings, tail (default: a darker skin)
    extras: (Array.isArray(given.extras) ? given.extras : given.extras ? [given.extras] : []).filter((x) => EXTRAS.includes(x)),
    custom: !!who.look, // the designer chose this look (hide the map letter)
  };
}

/**
 * What a held weapon looks like, from its item definition:
 * none | dagger | sword | axe | hammer | staff | bow | claws,
 * and for modern or post-apocalyptic games pistol | rifle | pipe.
 */
export function weaponShape(item) {
  if (!item) return 'none';
  const n = `${item.id ?? ''} ${item.name ?? ''}`.toLowerCase().replace(/_/g, ' ');
  if (/bite|claw|fang|sting|natural|unarmed|fist/.test(n)) return 'claws';
  if (/pistol|revolver|handgun|magnum|blaster|\b9mm\b|flare ?gun/.test(n)) return 'pistol';
  if (/rifle|shotgun|smg|carbine|musket|\bgun\b|launcher|minigun|\bak\b/.test(n)) return 'rifle';
  if (/pipe|crowbar|\bbat\b|wrench|rebar|tire ?iron|plank/.test(n)) return 'pipe';
  if (/machete|cleaver|knife/.test(n)) return 'dagger';
  if (item.ranged || /bow|crossbow|sling/.test(n)) return 'bow';
  if (/staff|wand|rod/.test(n)) return 'staff';
  if (/axe/.test(n)) return 'axe';
  if (/mace|hammer|club|flail|maul/.test(n)) return 'hammer';
  if (/dagger|knife|shiv/.test(n) || item.kind === 'light') return 'dagger';
  return 'sword';
}

// ------------------------------------------------------------ Character Studio helpers

/** Ready-made looks: a starting point the designer can change. */
export const LOOK_PRESETS = {
  // people
  hero: { label: 'Hero', group: 'People', look: { body: 'humanoid', build: 'normal', hairStyle: 'spiky', outfit: '#3a6ea5', trim: '#c0392b', cape: true } },
  knight: { label: 'Knight', group: 'People', look: { body: 'humanoid', build: 'broad', headgear: 'helmet', outfit: '#8a8f96', trim: '#2e5d8a', cape: true, height: 1.05 } },
  mage: { label: 'Mage', group: 'People', look: { body: 'humanoid', build: 'slim', headgear: 'hat', hairStyle: 'long', hair: '#d8d0c0', beard: true, outfit: '#5b3f8c', trim: '#e2b33c' } },
  rogue: { label: 'Rogue', group: 'People', look: { body: 'humanoid', build: 'slim', headgear: 'hood', outfit: '#2f3a2f', trim: '#5a3d22', gear: ['bandolier'] } },
  ranger: { label: 'Ranger', group: 'People', look: { body: 'humanoid', hairStyle: 'ponytail', ears: 'pointy', outfit: '#3f6b3a', trim: '#6b4a2b', cape: true, gear: ['backpack'] } },
  healer: { label: 'Healer', group: 'People', look: { body: 'humanoid', hairStyle: 'long', outfit: '#e8e2cf', trim: '#c9a15a', headgear: 'hood' } },
  noble: { label: 'Noble', group: 'People', look: { body: 'humanoid', headgear: 'crown', hairStyle: 'short', outfit: '#7a1f2b', trim: '#e2b33c', cape: true } },
  dwarf: { label: 'Dwarf', group: 'People', look: { body: 'small', build: 'broad', beard: true, hair: '#8a3a1e', headgear: 'helmet', outfit: '#6b4a2b', trim: '#c9a15a', width: 1.3 } },
  raider: { label: 'Raider', group: 'Wasteland', look: { body: 'humanoid', hairStyle: 'mohawk', gear: ['pads'], grime: true, outfit: '#5a3e2b', trim: '#8a3324', extras: ['spikes'] } },
  scavenger: { label: 'Scavenger', group: 'Wasteland', look: { body: 'humanoid', headgear: 'goggles', gear: ['backpack'], grime: true, outfit: '#7a6a4f', trim: '#8a5a2b' } },
  soldier: { label: 'Soldier', group: 'Wasteland', look: { body: 'humanoid', headgear: 'helmet', gear: ['vest'], outfit: '#4f5a3a', trim: '#2b2018' } },
  stalker: { label: 'Stalker', group: 'Wasteland', look: { body: 'humanoid', headgear: 'gasmask', gear: ['bandolier'], grime: true, outfit: '#3d3f3a', trim: '#6b4a2b' } },
  // monsters
  goblin: { label: 'Goblin', group: 'Monsters', look: { body: 'small', skin: '#7a9a4a', ears: 'pointy', hairStyle: 'none', outfit: '#6b4f2e', trim: '#3b2a17', eyes: '#f1c40f' } },
  orc: { label: 'Orc brute', group: 'Monsters', look: { body: 'large', skin: '#5f7d3a', hairStyle: 'mohawk', hair: '#1b1b1b', outfit: '#4a3a2a', gear: ['pads'], extras: ['tusks'] } },
  skeleton: { label: 'Skeleton', group: 'Monsters', look: { body: 'skeleton', skin: '#e8e2cf', eyes: '#e05a4a', extras: ['glow'] } },
  ghoul: { label: 'Ghoul', group: 'Monsters', look: { body: 'humanoid', build: 'slim', skin: '#9aa37a', hairStyle: 'none', grime: true, eyes: '#d8c040', outfit: '#5a4a3a', extras: ['glow'] } },
  demon: { label: 'Demon', group: 'Monsters', look: { body: 'large', skin: '#8a2a22', hairStyle: 'none', outfit: '#2b1a18', trim: '#1b1b1b', eyes: '#f39c12', extras: ['horns', 'wings', 'tail', 'glow'] } },
  dragonkin: { label: 'Dragonkin', group: 'Monsters', look: { body: 'humanoid', build: 'broad', skin: '#3f7a6a', hairStyle: 'none', outfit: '#6b4a2b', trim: '#c9a15a', eyes: '#f1c40f', extras: ['horns', 'tail', 'wings', 'spikes'], height: 1.1 } },
  // creatures
  wolf: { label: 'Wolf', group: 'Creatures', look: { body: 'beast', skin: '#8a8f96' } },
  bear: { label: 'Bear', group: 'Creatures', look: { body: 'beast', skin: '#5a3a22', height: 1.25, width: 1.3 } },
  hellhound: { label: 'Hellhound', group: 'Creatures', look: { body: 'beast', skin: '#3a2a26', eyes: '#f39c12', extras: ['spikes', 'horns', 'glow'] } },
  rat: { label: 'Giant rat', group: 'Creatures', look: { body: 'critter', skin: '#7a6a5a' } },
  bat: { label: 'Giant bat', group: 'Creatures', look: { body: 'critter', skin: '#3d3540', extras: ['wings'] } },
  spider: { label: 'Giant bug', group: 'Creatures', look: { body: 'insect', skin: '#3a3030', eyes: '#e05a4a' } },
  wasp: { label: 'Giant wasp', group: 'Creatures', look: { body: 'insect', skin: '#d4a017', extras: ['wings'] } },
  slime: { label: 'Slime', group: 'Creatures', look: { body: 'blob', skin: '#5cc46a' } },
};

const R_SKINS = ['#f3d2b3', '#e0b48a', '#c68e5e', '#a0673f', '#6e4428', '#f0c8a0', '#9aa37a', '#7a9a4a', '#8a2a22', '#3f7a6a'];
const R_CLOTH = ['#3a6ea5', '#2e5d8a', '#7a1f2b', '#3f6b3a', '#5b3f8c', '#6b4a2b', '#8a8f96', '#2f3a2f', '#7a6a4f', '#c9a15a', '#e8e2cf', '#4f5a3a'];
const R_TRIM = ['#c0392b', '#e2b33c', '#2b2018', '#d4ac0d', '#8a3324', '#2e5d8a', '#e8e2cf', '#5a3d22'];
const R_FUR = ['#8a8f96', '#5a3a22', '#7a6a5a', '#3a2a26', '#c9a15a', '#d8d0c0', '#3d3540'];

/**
 * A random look. `rand()` returns 0..1 (Math.random by default). Pass
 * `body` to keep a body type; creatures get creature colors.
 */
export function randomLook(rand = Math.random, { body } = {}) {
  const one = (list) => list[Math.floor(rand() * list.length)];
  const b = BODIES.includes(body) ? body : 'humanoid';
  const step = (lo, hi) => Math.round((lo + rand() * (hi - lo)) * 20) / 20;
  if (!['humanoid', 'small', 'large', 'skeleton'].includes(b)) {
    const extras = EXTRAS.filter((x) => x !== 'tusks' && rand() < 0.15);
    return { body: b, skin: one(R_FUR), eyes: one(['#f1c40f', '#e05a4a', '#85c1e9', '#1b1b1b']), height: step(0.85, 1.2), extras };
  }
  const look = {
    body: b,
    build: one(BUILDS),
    skin: b === 'skeleton' ? '#e8e2cf' : one(R_SKINS),
    hair: one(HAIRS),
    hairStyle: one(HAIR_STYLES),
    beard: rand() < 0.25,
    headgear: rand() < 0.5 ? 'none' : one(HEADGEAR.filter((x) => x !== 'none')),
    outfit: one(R_CLOTH),
    trim: one(R_TRIM),
    cape: rand() < 0.3,
    gear: GEAR.filter(() => rand() < 0.2),
    grime: rand() < 0.2,
    ears: rand() < 0.2 ? 'pointy' : 'round',
    eyes: one(['#1b1b1b', '#2e5d8a', '#3f6b3a', '#6b4a2b']),
    height: step(0.9, 1.15),
    head: step(0.9, 1.1),
    extras: EXTRAS.filter(() => rand() < 0.06),
  };
  return look;
}
