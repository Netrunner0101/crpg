/**
 * Scripted playthrough of EndOfTheWorld, one chapter at a time, for the bot
 * test and for balancing (node games/endoftheworld/balance.js).
 */
import { chat, use, walkTo, autoBattle, talk, BotError } from './bot.js';

/** Act 1: Bunker 101, from the cryo pod to Dex at the bus stop. */
export function playBunker(engine) {
  engine.newGame();
  chat(engine, 'bunker_terminal', ['Soldier', 'Log off']);
  use(engine, 'bunker_locker');
  const hero = engine.leader;
  const gun = hero.equipment.weapon;
  hero.equip('tactical_baton'); // everything in here fights at arm's length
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
  if (gun) hero.equip(gun);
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

/** Take the bus: walk to this map's bus stop and pick the destination from the menu. */
export function ride(engine, to) {
  if (engine.world.map.id === to) return engine;
  const stop = engine.world.entitiesOnMap().find((e) => e.template === 'prop_travel_post');
  const name = engine.eotw.travel.destinations().find((d) => d.id === to)?.name;
  if (!stop || !name) throw new BotError(`no bus from ${engine.world.map.id} to ${to}`);
  use(engine, stop.id, [name]);
  if (engine.world.map.id !== to) throw new BotError(`the bus did not go to ${to}`);
  return engine;
}

/** Pick the strongest living foursome: the hero, a medic if there is one, then the toughest. */
export function lineup(engine) {
  const { party } = engine.eotw;
  const alive = engine.party.slice(1).filter((m) => !m.hasTag('dead'));
  const score = (m) => m.resourceMax('hp') + m.level * 5 + (m.hasTag('medic') ? 100 : 0) + (m.meta?.supportPartner && alive.some((o) => o.id === m.meta.supportPartner) ? 10 : 0);
  const best = [...alive].sort((a, b) => score(b) - score(a)).slice(0, party.maxActive - 1);
  for (const m of best) party.activate(m);
}
const PASS = (...alts) => alts; // a list of alternatives for one pick

/** Podium: recruit Roxy and Gerald, the three favors, the debate, expose Vancey. */
export function playPodium(engine) {
  ride(engine, 'podium');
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
  ride(engine, 'reelsville');
  chat(engine, 'max_cutt', ["What's the movie about?", "I'm in. Roll camera.", 'Bye.']);
  chat(engine, 'candy', YES);
  chat(engine, 'rex', YES);
  chat(engine, 'bg_guy', ["You're hired.", "Let's go."]);
  const { party } = engine.eotw;
  party.swap('roxy', 'rex'); // Dex and Rex are bonded
  party.swap('gerald', 'candy');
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

/** Clickburg: free Skyler, stop the challenge, spoil the giveaway, go live, take the audience. */
export function playClickburg(engine) {
  ride(engine, 'clickburg');
  chat(engine, 'kayleigh', [PASS('[Street Smarts]', 'What kind of collab?'), "I'll go live.", 'Bye.']);
  chat(engine, 'nap_attendant', ['A pod.', 'Bye.']);
  // Cancel Culture: the key, the door, Skyler
  chat(engine, 'moderator_mo', ["Who's in there?", PASS("Here's 30 coin", '[Deceit]'), PASS('Thanks.', 'Bye.')]);
  if (!engine.party.some((p) => p.hasItem('cancel_key'))) chat(engine, 'moderator_mo', ["Here's 30 coin", 'Thanks.']);
  walkTo(engine, 8, 10);
  engine.world.moveParty(-1, 0); // bump the Cancel Room door open
  chat(engine, 'skyler', YES);
  engine.eotw.party.activate('skyler');
  use(engine, 'confession_booth', ['Post it.', 'Log off.']);
  // the Rad Water Challenge and the giveaway
  chat(engine, 'brayden', [PASS('[Persuasion] Brayden'), PASS('Good man.', 'Logging off.')]);
  chat(engine, 'nap_attendant', ['A pod.', 'Bye.']);
  chat(engine, 'giveaway_gary', ['[Street Smarts]', PASS('Bye, Gary.', 'Bye.')]);
  if (!engine.state.flags.giveaway_resolved) walkTo(engine, 26, 9);
  autoBattle(engine);
  use(engine, 'giveaway_bait');
  use(engine, 'kayleigh_laptop', [PASS('[Tech]'), 'Log off.']);
  // going live
  chat(engine, 'nap_attendant', ['A pod.', 'Bye.']);
  walkTo(engine, 21, 2);
  engine.world.moveParty(0, -1); // the backstage stairs
  use(engine, 'stream_console', ['Go live.']);
  autoBattle(engine);
  use(engine, 'basement_stairs');
  chat(engine, 'kayleigh', [PASS('Go dark, Kayleigh. Show them', 'Hand me your audience'), PASS('Rest well', 'Like and subscribe.')]);
  return engine;
}

/** Fort Bytes: SENTRY-9, the black market, boot camp, Dex and Gerald's quests, take command. */
export function playFortBytes(engine) {
  ride(engine, 'fortbytes');
  const bunk = () => chat(engine, 'bunk_warden', ['A bunk', 'Bye.']);
  bunk();
  if (engine.party.some((p) => p.id === 'gerald')) chat(engine, 'quartermaster_quinn', ['[Gerald]', 'Bye.']);
  use(engine, 'records_terminal', ['Change status', 'Log off.']);
  chat(engine, 'mechanic_mabel', ["I'll handle SENTRY-9.", 'Bye.']);
  use(engine, 'sentry_panel', [PASS('[Tech]'), PASS('Log off.', 'Fight.')]);
  autoBattle(engine);
  bunk();
  chat(engine, 'corporal_swapsy', ["I'll find you something.", 'Bye.']);
  chat(engine, 'corporal_swapsy', [PASS('One smart toaster.', "I'm reporting you"), 'Bye.']);
  chat(engine, 'drill_sergeant', ['Line them up.']);
  autoBattle(engine);
  bunk();
  lineup(engine);
  bunk();
  chat(engine, 'adjutant_pratt', ["I'll see the General.", 'Bye.']);
  chat(engine, 'general_hack', ['What is Operation Reboot?', 'Your coup ends here', 'Bring it.']);
  autoBattle(engine);
  return engine;
}

/** The Abandoned Lab: the three logs and Dr. Null's mainframe. */
export function playLab(engine) {
  ride(engine, 'lab');
  clear(engine, 'failed_experiment');
  use(engine, 'lab_recorder', ['Stop the tape.']);
  clear(engine, 'lab_drone');
  use(engine, 'lab_cot');
  use(engine, 'lab_terminal_a', ['Log off.']);
  use(engine, 'lab_coat_rack');
  use(engine, 'cryo_manifest', ['Somebody came looking.']);
  use(engine, 'null_mainframe', ['Cross-reference everything.', "They're alive."]);
  return engine;
}

/** The Hidden Facility: the airlock, the security hall, Dr. Null, and the reactor. */
export function playFacility(engine, choice = 'destroy') {
  ride(engine, 'facility');
  walkTo(engine, 17, 25);
  engine.world.moveParty(0, -1); // the airlock
  walkTo(engine, 17, 23);
  clear(engine, 'facility_drone', 'malfunctioning_turret');
  use(engine, 'hydroponics');
  chat(engine, 'dr_petri', ['Why did you all do it?', 'Bye.']);
  walkTo(engine, 17, 6);
  autoBattle(engine);
  clear(engine, 'facility_drone');
  const cot = engine.world.entitiesOnMap().find((e) => e.template === 'prop_cot' && e.position.y < 18);
  lineup(engine);
  use(engine, cot.id);
  if (choice === 'join') {
    chat(engine, 'ada_null', ['You started the war.', 'And the people who died?', 'Join you.', 'Where do I sign?']);
    return engine;
  }
  chat(engine, 'ada_null', ['You started the war.', 'And the people who died?', choice === 'expose' ? 'Expose you.' : 'Destroy this place.', 'Fight.']);
  if (choice === 'expose') use(engine, 'broadcast_console', ['Everything.']);
  else use(engine, 'reactor_console', ['Destroy the facility.']);
  return engine;
}

/** The whole game, from the cryo pod to an ending. */
export function playGame(engine, { choice = 'destroy' } = {}) {
  playBunker(engine);
  playPodium(engine);
  playReelsville(engine);
  playClickburg(engine);
  playFortBytes(engine);
  playLab(engine);
  playFacility(engine, choice);
  return engine;
}
