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
 *     "eyes": "#1b1b1b"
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
