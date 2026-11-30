/**
 * EndOfTheWorld: a post-apocalyptic CRPG soaked in cinema.
 *
 * The game is content (JSON in content/) plus a few systems (systems/*.js)
 * that plug into the engine through its EventBus, on the eotw ruleset
 * (rulesets/eotw.js). Nothing here changes src/core/.
 *
 *   import { createGame } from './games/endoftheworld/index.js';
 *   const engine = await createGame({ seed: 1 });   // Hard by default
 *   engine.newGame();
 */
import { Engine } from '../../src/index.js';
import eotw from '../../rulesets/eotw.js';
import { systems } from './systems/index.js';

/** Content modules, in load order. */
export const CONTENT = ['core.json', 'companions.json', 'bunker.json', 'podium.json', 'reelsville.json', 'clickburg.json', 'fortbytes.json',
  'lab.json', 'facility.json', 'travel.json'];

/** Data files for the systems (not engine modules). */
export const DATA = ['death_lines.json'];

export const DEFAULT_DIFFICULTY = 'hard';

/** Read a content file: fs in Node, fetch in the browser. */
async function defaultRead(file) {
  const url = new URL(`./content/${file}`, import.meta.url);
  if (typeof process !== 'undefined' && process.versions?.node) {
    const { readFile } = await import('node:fs/promises');
    return JSON.parse(await readFile(url, 'utf8'));
  }
  return (await fetch(url)).json();
}

/** Install the systems and load every content module into `engine`. */
export async function loadGame(engine, read = defaultRead) {
  const data = {};
  for (const file of CONTENT) {
    const mod = await read(file);
    data[file] = mod;
    engine.loadModule(mod);
  }
  for (const file of DATA) data[file] = await read(file);
  for (const sys of systems) engine.use(sys.plugin(data));
  return engine;
}

export const HERO_CLASSES = ['techsoldier', 'smoothblade', 'medic', 'hypecaster'];

/**
 * A new engine running EndOfTheWorld (Hard unless you say otherwise).
 * `heroClass` picks the Sleeper's class; the origin is chosen in Bunker 101.
 */
export async function createGame({ seed, difficulty = DEFAULT_DIFFICULTY, heroClass = 'techsoldier', read } = {}) {
  if (!HERO_CLASSES.includes(heroClass)) throw new Error(`Unknown class "${heroClass}" (try: ${HERO_CLASSES.join(', ')})`);
  const engine = new Engine({ ruleset: eotw, seed, difficulty });
  await loadGame(engine, read);
  engine.startInfo = { ...engine.startInfo, party: [{ template: `hero_${heroClass}`, id: 'hero' }] };
  return engine;
}
