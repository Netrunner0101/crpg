/**
 * Scripted playthrough of EndOfTheWorld, one chapter at a time, for the bot
 * test and for balancing (node games/endoftheworld/balance.js).
 */
import { chat, use, walkTo, autoBattle, talk } from './bot.js';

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

/** Walk to every living enemy of a template (or entity id) on this map and fight it. */
export function clear(engine, ...refs) {
  for (let guard = 0; guard < 20; guard++) {
    const foe = engine.world.entitiesOnMap().find((e) => refs.some((r) => e.template === r || e.id === r) && !e.isDefeated && e.position);
    if (!foe) return;
    walkTo(engine, foe.position.x, foe.position.y, { adjacent: true });
    if (foe.position && !engine.combat) engine.startCombat({ enemies: [foe], nearby: 3 });
    autoBattle(engine);
  }
}

const YES = ['Want to come with me?', 'Welcome aboard', "Let's go."];
const PASS = (...alts) => alts; // a list of alternatives for one pick

/** Podium: recruit Roxy and Gerald, the three favors, the debate, expose Vancey. */
export function playPodium(engine) {
  if (engine.world.map.id !== 'podium') engine.world.enter('podium', 5, 27);
  chat(engine, 'roxy', YES);
  chat(engine, 'blusterman', ['How does anyone', "I'll debate.", 'Bye.']);
  chat(engine, 'senate_clerk', ["I'll end the filibuster.", 'Bye.']);
  use(engine, 'senate_mic');
  chat(engine, 'gerald', YES);
  chat(engine, 'vancey', [PASS('[Politician]', '[Deceit] I was'), 'Bye.']);
  // Dirty Money
  chat(engine, 'penny_pincher', ["I'll smuggle it.", 'Bye.']);
  chat(engine, 'checkpoint_guard', ['[Deceit] Laundry', PASS('Thanks.', 'Fine. We do this')]);
  chat(engine, 'anonymous_donor', ['Pleasure.']);
  // Approval Pending (and Roxy's notebook)
  chat(engine, 'pollster_patty', ["I'll find it.", 'Bye.']);
  chat(engine, 'motel_clerk', ['A room for the night', 'Bye.']);
  clear(engine, 'archive_thug');
  use(engine, 'ledger_cabinet');
  use(engine, 'evidence_crate');
  chat(engine, 'pollster_patty', ["I'm keeping it.", 'Bye.']);
  // the debate
  chat(engine, 'motel_clerk', ['A room for the night', 'Bye.']);
  walkTo(engine, 34, 14);
  talk(engine, [PASS('[Persuasion] Jobs'), PASS('[Politician]', '[Soldier]', '[Deceit] Serving'), PASS('[Comedian]', '[Deceit] Science?'), 'Bring it.']);
  autoBattle(engine);
  chat(engine, 'vancey', ['Expose Vancey on live TV', 'Justice.']);
  return engine;
}

/** Reelsville: Candy, Rex and Background Guy #4, the film, the reel, the extras, Dusty. */
export function playReelsville(engine) {
  if (engine.world.map.id !== 'reelsville') engine.world.enter('reelsville', 3, 12);
  chat(engine, 'max_cutt', ["What's the movie about?", "I'm in. Roll camera.", 'Bye.']);
  chat(engine, 'candy', YES);
  chat(engine, 'rex', YES);
  chat(engine, 'bg_guy', ["You're hired.", "Let's go."]);
  const { party } = engine.eotw;
  party.activate('rex');
  party.activate('candy');
  chat(engine, 'craft_services', ['Snack and nap', 'Bye.']);
  chat(engine, 'head_writer', [PASS('[Comedian]', '[Persuasion] "They died'), 'Bye.']);
  use(engine, 'writers_trash');
  // scene two, and the stolen reel in the backlot shed
  chat(engine, 'projectionist_pete', ["I'll get your reel back.", 'Bye.']);
  clear(engine, 'backlot_stuntman');
  chat(engine, 'craft_services', ['Snack and nap', 'Bye.']);
  clear(engine, 'reel_thief');
  use(engine, 'reel_canister');
  chat(engine, 'projectionist_pete', ['Enjoy.']);
  // extras
  chat(engine, 'assistant_director', ["I'll find extras.", 'Bye.']);
  for (let i = 0; i < 3; i++) {
    const extra = engine.world.entitiesOnMap().find((e) => e.template === 'wannabe_extra' && e.position);
    chat(engine, extra.id, ["Here's 5 coin", 'Break a leg.']);
  }
  chat(engine, 'assistant_director', ['Bye.']);
  // Dusty, the safety terminal, the editing bay
  chat(engine, 'dusty', ['Let me find out', 'Bye.']);
  chat(engine, 'film_editor', ['[Deceit] Cutt sent me', 'Bye.']);
  chat(engine, 'safety_terminal', ['Hit it until it agrees.', 'Log off.']);
  chat(engine, 'dusty', ['Stay alive']);
  use(engine, 'textbook_crate');
  // the final scene
  chat(engine, 'craft_services', ['Snack and nap', 'Bye.']);
  walkTo(engine, 28, 9);
  autoBattle(engine);
  chat(engine, 'max_cutt', [PASS('Hand me the studio. Or', 'Make me the star'), PASS('Meeting adjourned.', "I'm a star.")]);
  return engine;
}
