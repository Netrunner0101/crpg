/**
 * Character and creature looks. Pure data → data, no DOM, so it is shared by
 * the game, the Creator and the tests.
 *
 * Any character, NPC or enemy template may carry an optional `look`:
 *
 *   "look": {
 *     "body": "humanoid",     // humanoid | small | large | beast | critter | blob | skeleton
 *     "build": "normal",      // slim | normal | broad   (humanoids)
 *     "skin": "#e0b48a",      // skin, fur, scales or slime
 *     "hair": "#6b3a1e",
 *     "hairStyle": "short",   // none | short | long | ponytail | spiky | mohawk
 *     "beard": false,
 *     "headgear": "none",     // none | hood | helmet | crown | horns | hat | bandana
 *     "outfit": "#2e5d8a",    // clothes or armor
 *     "trim": "#d4ac0d",      // belt, collar, cape edge
 *     "cape": false,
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

export const BODIES = ['humanoid', 'small', 'large', 'beast', 'critter', 'blob', 'skeleton'];
export const BUILDS = ['slim', 'normal', 'broad'];
export const HAIR_STYLES = ['none', 'short', 'long', 'ponytail', 'spiky', 'mohawk'];
export const HEADGEAR = ['none', 'hood', 'helmet', 'crown', 'horns', 'hat', 'bandana'];

const SKINS = ['#f3d2b3', '#e0b48a', '#c68e5e', '#a0673f', '#6e4428', '#f0c8a0'];
const HAIRS = ['#2b1d14', '#5a3a22', '#8a5a2b', '#c9a15a', '#d8d0c0', '#7a2e1e', '#1b1b1b'];

/** Creature-type tags that say what body to draw (class tags like "hound" do not). */
const TAG_BODIES = { beast: 'beast', undead: 'skeleton', ooze: 'blob', vermin: 'critter', swarm: 'critter', giant: 'large' };

/** Guess what kind of body a creature has from its name/id, then its creature-type tags. */
export function guessBody(text, tags = []) {
  const s = String(text).toLowerCase().replace(/_/g, ' ');
  if (/\b(slime|ooze|jelly|blob|pudding)/.test(s)) return 'blob';
  if (/\b(skeleton|bones?|lich)\b/.test(s)) return 'skeleton';
  if (/\b(rats?|spiders?|beetles?|bats?|snakes?|crabs?|scorpions?|insects?)\b/.test(s)) return 'critter';
  if (/\b(wol(f|ves)|dogs?|wargs?|bears?|boars?|cats?|lions?|tigers?|panthers?|fox(es)?|horses?)\b/.test(s)) return 'beast';
  if (/\b(ogres?|trolls?|giants?|golems?|brutes?|minotaurs?)\b/.test(s)) return 'large';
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
  const given = who.look ?? {};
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
    ears: given.ears ?? (greenish || /elf|imp/.test(s) ? 'pointy' : 'round'),
    eyes: given.eyes ?? (body === 'skeleton' ? '#e05a4a' : creature ? '#f1c40f' : '#1b1b1b'),
    custom: !!who.look, // the designer chose this look (hide the map letter)
  };
}

/**
 * What a held weapon looks like, from its item definition:
 * none | dagger | sword | axe | hammer | staff | bow | claws.
 */
export function weaponShape(item) {
  if (!item) return 'none';
  const n = `${item.id ?? ''} ${item.name ?? ''}`.toLowerCase();
  if (/bite|claw|fang|sting|natural|unarmed|fist/.test(n)) return 'claws';
  if (item.ranged || /bow|crossbow|sling/.test(n)) return 'bow';
  if (/staff|wand|rod/.test(n)) return 'staff';
  if (/axe/.test(n)) return 'axe';
  if (/mace|hammer|club|flail|maul/.test(n)) return 'hammer';
  if (/dagger|knife|shiv/.test(n) || item.kind === 'light') return 'dagger';
  return 'sword';
}
