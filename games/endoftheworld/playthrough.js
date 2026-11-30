/**
 * Scripted playthrough of EndOfTheWorld, one chapter at a time, for the bot
 * test and for balancing (node games/endoftheworld/balance.js).
 */
import { chat, use, walkTo, autoBattle } from './bot.js';

/** Act 1: Bunker 101, from the cryo pod to Dex at the bus stop. */
export function playBunker(engine) {
  engine.newGame();
  chat(engine, 'bunker_terminal', ['Soldier', 'Log off']);
  use(engine, 'bunker_locker');
  const rats = engine.world.entitiesOnMap().filter((e) => e.template === 'pest_rat');
  for (const r of rats) {
    if (r.isDefeated || !r.position) continue;
    walkTo(engine, r.position.x, r.position.y, { adjacent: true });
    autoBattle(engine);
    use(engine, 'bunker_cot'); // the cot is a free long rest: use it after every fight
  }
  const turret = engine.entity('bunker_turret');
  if (turret.position) walkTo(engine, turret.position.x, turret.position.y, { adjacent: true });
  autoBattle(engine);
  use(engine, 'door_console');
  walkTo(engine, 9, 1, { adjacent: true });
  chat(engine, 'dex', ['Who are you?', 'Welcome aboard', "Let's go."]);
  return engine;
}
