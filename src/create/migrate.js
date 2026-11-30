/**
 * Older projects used two rulesets that were removed. Their games are mapped
 * to the bundled original systems that play the same way:
 *   'srd5e' → 'heroic' (Heroic d20), 'fitd' → 'pool' (Dice Pool d6).
 */
export const RULESET_ALIASES = { srd5e: 'heroic', fitd: 'pool' };

/** Old class / role ids → new ones. */
const CLASS_ALIASES = {
  fighter: 'warrior', rogue: 'scout', cleric: 'mender', wizard: 'mystic', commoner: 'civilian',
  cutter: 'brawler', hound: 'marksman', lurk: 'shadow', slide: 'talker', whisper: 'adept',
};

/** Old armory ids and damage types → new ones. */
const ITEM_ALIASES = {
  handaxe: 'hatchet', quarterstaff: 'staff', scimitar: 'sabre', battleaxe: 'war_axe', warhammer: 'hammer',
  greataxe: 'great_axe', light_crossbow: 'crossbow', studded_leather: 'studded', scale_mail: 'scale',
  breastplate: 'scale', spirit_focus: 'focus_charm',
};
const DAMAGE_ALIASES = { bludgeoning: 'crushing', lightning: 'shock', radiant: 'light', necrotic: 'shadow', force: 'arcane', psychic: 'mind', thunder: 'shock' };

/** The id of a ruleset, following old aliases. */
export function rulesetId(id) {
  return RULESET_ALIASES[id] ?? id;
}

/** Bring an old Creator project up to date (returns a new object). */
export function migrateProject(project) {
  if (!project || !RULESET_ALIASES[project.ruleset]) return project;
  const p = structuredClone(project);
  p.ruleset = RULESET_ALIASES[p.ruleset];
  const item = (id) => ITEM_ALIASES[id] ?? id;
  for (const c of [...(p.characters ?? []), ...(p.enemies ?? [])]) {
    if (c.class) c.class = CLASS_ALIASES[c.class] ?? c.class;
    if (c.weapon) c.weapon = item(c.weapon);
    if (c.armor) c.armor = item(c.armor);
    if (typeof c.tags === 'string') c.tags = c.tags.replace(/\bvuln_/g, 'weak_').replace(/\bpack_tactics\b/g, 'pack_hunter');
    for (const list of [c.items, c.loot]) for (const it of list ?? []) if (it.item) it.item = item(it.item);
  }
  for (const w of p.weapons ?? []) if (w.damageType) w.damageType = DAMAGE_ALIASES[w.damageType] ?? w.damageType;
  for (const o of p.objects ?? []) for (const it of o.loot ?? []) if (it.item) it.item = item(it.item);
  return p;
}
