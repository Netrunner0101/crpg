// EndOfTheWorld, Fort Bytes: the tech-soldier base.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../games/endoftheworld/index.js';
import { talk } from '../games/endoftheworld/bot.js';
import { playBunker, playPodium, playReelsville, playClickburg, playFortBytes } from '../games/endoftheworld/playthrough.js';

const QUESTS = ['fort_main', 'fort_turret', 'fort_blackmarket', 'fort_bootcamp'];

test('Fort Bytes: 1 main quest and 3 side quests on Hard, and Dex\'s and Gerald\'s personal quests', async () => {
  const engine = await createGame({ seed: 3 });
  for (const play of [playBunker, playPodium, playReelsville, playClickburg, playFortBytes]) play(engine);
  for (const q of QUESTS) assert.equal(engine.state.quests[q]?.done, true, `${q} done`);
  assert.equal(engine.state.quests.dex_papers.done, true);
  assert.equal(engine.state.quests.gerald_form.done, true);
  assert.equal(engine.state.flags.fort_ending, 'command');
  assert.ok(engine.party.some((p) => p.hasItem('clue_fortbytes')));
  // every companion's personal quest is done by now
  for (const q of ['roxy_material', 'candy_degree', 'rex_catchphrase', 'skyler_apology']) assert.equal(engine.state.quests[q]?.done, true, q);
});

/** Stand next to someone and talk, without walking past anyone. */
async function atFort(seed) {
  const engine = await createGame({ seed });
  engine.newGame();
  engine.world.enter('fortbytes', 6, 26);
  engine.setQuestStage('fort_main', 'briefing');
  return engine;
}
function face(engine, id) {
  const e = engine.entity(id);
  engine.world.place(engine.leader, e.position.x - 1, e.position.y);
  engine.world.interact(engine.leader, e.position.x, e.position.y);
}
function win(engine) {
  const f = engine.combat;
  for (const e of f.sides.enemy) e.resources.hp = 0;
  f.checkEnd();
}

test('Fort Bytes endings: join the coup, sabotage it, take command', async () => {
  const join = await atFort(1);
  face(join, 'general_hack');
  talk(join, ['What is Operation Reboot?', "I'm in.", 'Yes, sir.']);
  face(join, 'uplink_terminal');
  talk(join, ['Arm the uplink', 'Log off.']);
  assert.equal(join.state.flags.fort_ending, 'join');
  assert.equal(join.eotw.rep.get('techsoldiers'), 4);

  const sabotage = await atFort(2);
  face(sabotage, 'uplink_terminal');
  talk(sabotage, ['Smash it with a chair.', 'Fight.']);
  assert.ok(sabotage.combat);
  win(sabotage);
  assert.equal(sabotage.state.flags.fort_ending, 'sabotage');

  const command = await atFort(3);
  face(command, 'general_hack');
  talk(command, ['What is Operation Reboot?', 'Your coup ends here', 'Bring it.']);
  assert.ok(command.combat.sides.enemy.some((e) => e.id === 'general_hack'), 'the General himself fights');
  win(command);
  assert.equal(command.state.flags.fort_ending, 'command');
  assert.ok(command.leader.hasItem('power_suit'));
  for (const e of [join, sabotage, command]) {
    assert.ok(e.leader.hasItem('clue_fortbytes'));
    assert.equal(e.state.quests.fort_main.done, true);
  }
});
