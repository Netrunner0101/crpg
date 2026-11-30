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
export const CONTENT = [];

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
  for (const sys of systems) engine.use(sys.plugin(data));
  return engine;
}

/** A new engine running EndOfTheWorld (Hard unless you say otherwise). */
export async function createGame({ seed, difficulty = DEFAULT_DIFFICULTY, read } = {}) {
  const engine = new Engine({ ruleset: eotw, seed, difficulty });
  return loadGame(engine, read);
}
