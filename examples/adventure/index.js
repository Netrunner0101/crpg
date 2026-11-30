/**
 * The sample adventure is one ruleset-neutral story plus a rules pack per
 * game system. A pack is a module with "patch": true that merges stats into
 * the story's templates, items and quests.
 */
export const STORY = 'ashfall.json';
export const PACKS = { heroic: 'ashfall.heroic.json', pool: 'ashfall.pool.json' };
export const SUPPORTED = Object.keys(PACKS);

/** Load story + pack into an engine. `read(file)` returns parsed JSON (sync or async). */
export async function loadAdventure(engine, read) {
  const pack = PACKS[engine.ruleset.id];
  if (!pack) throw new Error(`Ashfall Hollow has no rules pack for "${engine.ruleset.id}" (try: ${SUPPORTED.join(', ')})`);
  engine.loadModule(await read(STORY));
  engine.loadModule(await read(pack));
  return engine;
}
