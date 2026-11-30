// EndOfTheWorld: the Abandoned Lab (dungeon 2) and the Hidden Facility (finale).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../games/endoftheworld/index.js';
import { talk } from '../games/endoftheworld/bot.js';
import * as play from '../games/endoftheworld/playthrough.js';

const HUBS = [play.playBunker, play.playPodium, play.playReelsville, play.playClickburg, play.playFortBytes];

test('three dungeons: Bunker 101, the Abandoned Lab and the Hidden Facility, played on Hard', async () => {
  const engine = await createGame({ seed: 4 });
  for (const p of HUBS) p(engine);
  play.playLab(engine);
  assert.equal(engine.state.quests.lab_main.done, true);
  assert.ok(engine.state.flags.travel_facility);
  assert.ok(engine.party.some((p) => p.hasItem('null_keycard')));
  play.playFacility(engine, 'destroy');
  assert.equal(engine.state.flags.final_choice, 'destroy');
  assert.equal(engine.state.quests.finale.done, true);
  assert.equal(engine.state.quests.rise_and_shine.done, true, 'Bunker 101 was the first dungeon');
});

function face(engine, id) {
  const e = engine.entity(id);
  engine.world.place(engine.leader, e.position.x, e.position.y + 1);
  engine.world.interact(engine.leader, e.position.x, e.position.y);
}

test('the Lab: the mainframe wants all three logs before it talks', async () => {
  const engine = await createGame({ seed: 5 });
  engine.newGame();
  engine.world.enter('lab', 4, 21);
  assert.equal(engine.state.quests.lab_main.stage, 'explore');
  face(engine, 'null_mainframe');
  assert.equal(engine.dialogue.view().node, 'locked');
  talk(engine, ['Log off.']);
  for (const id of ['lab_recorder', 'lab_terminal_a', 'cryo_manifest']) { face(engine, id); talk(engine, [['Stop the tape.', 'Log off.', 'Somebody came looking.']]); }
  assert.equal(engine.state.quests.lab_main.stage, 'reveal');
  engine.leader.addItem('clue_podium');
  face(engine, 'null_mainframe');
  assert.match(engine.dialogue.view().text, /Concerned Citizen/);
  talk(engine, ['Cross-reference everything.', "They're alive."]);
  assert.equal(engine.state.quests.lab_main.done, true);
  assert.ok(engine.leader.hasItem('null_keycard'));
});

async function atNull(seed) {
  const engine = await createGame({ seed });
  engine.newGame();
  engine.world.enter('facility', 18, 26);
  engine.state.flags.reached_control = true;
  face(engine, 'ada_null');
  talk(engine, ['You started the war.', 'And the people who died?']);
  return engine;
}
function win(engine) {
  const f = engine.combat;
  for (const e of f.sides.enemy) e.resources.hp = 0;
  f.checkEnd();
}

test('the Facility: the airlock needs Dr. Null\'s keycard', async () => {
  const engine = await createGame({ seed: 6 });
  engine.newGame();
  engine.world.enter('facility', 17, 25);
  engine.world.moveParty(0, -1);
  assert.equal(engine.world.tileAt(17, 24).id, 'locked_door');
  engine.leader.addItem('null_keycard');
  engine.world.moveParty(0, -1);
  assert.equal(engine.world.tileAt(17, 24).id, 'bunker_door');
});

test('the final choice: destroy them, join them, or expose them', async () => {
  const join = await atNull(7);
  talk(join, ['Join you.', 'Where do I sign?']);
  assert.equal(join.state.flags.final_choice, 'join');
  assert.ok(join.leader.hasItem('lab_coat'));

  const destroy = await atNull(8);
  talk(destroy, ['Destroy this place.', 'Fight.']);
  assert.ok(destroy.combat.sides.enemy.some((e) => e.id === 'ada_null'), 'the Last Scientist fights');
  win(destroy);
  face(destroy, 'reactor_console');
  talk(destroy, ['Destroy the facility.']);
  assert.equal(destroy.state.flags.final_choice, 'destroy');

  const expose = await atNull(9);
  talk(expose, ['Expose you.', 'Fight.']);
  win(expose);
  face(expose, 'broadcast_console');
  talk(expose, ['Everything.']);
  assert.equal(expose.state.flags.final_choice, 'expose');
  for (const e of [join, destroy, expose]) assert.equal(e.state.quests.finale.done, true);
});
