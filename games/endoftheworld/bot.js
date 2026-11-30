/**
 * A bot that plays EndOfTheWorld with no UI: walk, talk, use, fight, rest.
 * Copied from the Ashfall bot (test/playthrough.test.js) and grown a little.
 * Everyone, the party included, fights with the built-in AI.
 */

export class BotError extends Error {}

/** Let the AI play every fight to the end. */
export function autoBattle(engine) {
  let fight = null;
  while (engine.combat) {
    fight = engine.combat;
    fight.runAI({ includePlayers: true });
  }
  if (fight?.winner === 'enemy') throw new BotError('the party was wiped out');
}

export function partyWiped(engine) {
  return engine.party.length > 0 && engine.party.every((p) => p.isDefeated || p.hasTag('dead') || !p.position);
}

/** Walk the leader next to / onto (x, y), auto-resolving any fights on the way. */
export function walkTo(engine, x, y, { adjacent = false } = {}) {
  const startMap = engine.world.map.id;
  for (let guard = 0; guard < 400; guard++) {
    autoBattle(engine);
    if (partyWiped(engine)) throw new BotError('the party was wiped out');
    if (engine.world.map.id !== startMap) return true; // stairs / teleport
    if (engine.dialogue.active) return true;
    const p = engine.leader.position;
    if (adjacent ? engine.world.distance(p, { x, y }) <= 1 && !(p.x === x && p.y === y) : p.x === x && p.y === y) return true;
    const path = engine.world.findPath(p, { x, y }, { mover: engine.leader, adjacent });
    if (!path) throw new BotError(`no path to ${x},${y} from ${p.x},${p.y} on ${startMap}`);
    if (!path.length) return true;
    const step = path[0];
    if (!engine.world.moveParty(step.x - p.x, step.y - p.y) && !engine.combat && !engine.dialogue.active) {
      throw new BotError(`blocked walking to ${x},${y} at ${p.x},${p.y} on ${startMap}`);
    }
  }
  throw new BotError(`walkTo ${x},${y} did not arrive`);
}

/**
 * Pick dialogue options by (part of) their text; nodes without options are
 * continued. A pick may be a list of alternatives: the first one available is
 * taken (handy after a check that can go either way).
 */
export function talk(engine, picks = []) {
  const queue = [...picks];
  for (let guard = 0; guard < 100 && engine.dialogue.active; guard++) {
    const v = engine.dialogue.view();
    if (!v.options.length) { engine.dialogue.continue(); continue; }
    if (!queue.length) return v; // waiting for a choice we were not told to make
    const pick = queue.shift();
    const opt = [].concat(pick).map((p) => v.options.find((o) => o.text.includes(p) && !o.disabled)).find(Boolean);
    if (!opt) throw new BotError(`option "${pick}" not available in ${v.node}: ${v.options.map((o) => `${o.text}${o.disabled ? ' (disabled)' : ''}`).join(' | ')}`);
    engine.dialogue.choose(opt.index);
  }
  return engine.dialogue.active ? engine.dialogue.view() : null;
}

/** Walk next to an entity and interact with it (talk, use, open). */
export function goTo(engine, id) {
  const e = engine.entity(id);
  if (!e.position || e.position.map !== engine.world.map.id) throw new BotError(`${id} is not on ${engine.world.map.id}`);
  walkTo(engine, e.position.x, e.position.y, { adjacent: true });
  return e;
}

export function use(engine, id, picks) {
  const e = goTo(engine, id);
  autoBattle(engine);
  engine.world.interact(engine.leader, e.position.x, e.position.y);
  autoBattle(engine);
  if (picks) talk(engine, picks);
  return e;
}

/** Talk to someone and make choices; ends with the dialogue closed. */
export function chat(engine, id, picks = []) {
  use(engine, id);
  const left = talk(engine, picks);
  autoBattle(engine);
  if (left) throw new BotError(`dialogue with ${id} still open at ${left.node}: ${left.options.map((o) => o.text).join(' | ')}`);
}
