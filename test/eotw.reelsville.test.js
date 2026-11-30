// EndOfTheWorld, Reelsville: the cinema hub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../games/endoftheworld/index.js';
import { talk } from '../games/endoftheworld/bot.js';

/** Step next to someone (no walking, no ambushes) and talk. */
function chat(engine, id, picks) {
  const e = engine.entity(id);
  engine.world.place(engine.leader, e.position.x - 1, e.position.y);
  engine.world.interact(engine.leader, e.position.x, e.position.y);
  talk(engine, picks);
}
import { playBunker, playPodium, playReelsville } from '../games/endoftheworld/playthrough.js';

const QUESTS = ['reel_main', 'reel_stolen', 'reel_extras', 'reel_stunt'];

test('Reelsville: 1 main quest and 3 side quests, completed by the bot on Hard', async () => {
  const engine = await createGame({ seed: 3 });
  playBunker(engine);
  playPodium(engine);
  playReelsville(engine);
  for (const q of QUESTS) assert.equal(engine.state.quests[q]?.done, true, `${q} done`);
  assert.equal(engine.state.quests.candy_degree.done, true);
  assert.equal(engine.state.quests.rex_catchphrase.done, true);
  assert.ok(['take', 'star'].includes(engine.state.flags.reel_ending), 'take it over with the execution reel, else become the star');
  assert.ok(engine.party.some((p) => p.hasItem('clue_reelsville')));
  assert.equal(engine.party.length, 7);
  const active = engine.eotw.party.active();
  assert.equal(active.length, 4);
  assert.equal(active[0].id, 'hero');
  assert.ok(active.every((m) => !m.hasTag('dead')), 'the dead are benched after a fight');
});

async function atCutt(seed, extra = () => {}) {
  const engine = await createGame({ seed });
  engine.newGame();
  engine.world.enter('reelsville', 3, 12);
  engine.setQuestStage('reel_main', 'finale');
  engine.state.flags.reel_wrapped = true;
  extra(engine);
  const cutt = engine.entity('max_cutt');
  engine.world.place(engine.leader, cutt.position.x + 1, cutt.position.y);
  engine.world.interact(engine.leader, cutt.position.x, cutt.position.y);
  return engine;
}

test('Reelsville endings: become the star, shut the studio down, take it over', async () => {
  const star = await atCutt(1);
  talk(star, ['Make me the star', "I'm a star."]);
  assert.equal(star.state.flags.reel_ending, 'star');
  assert.equal(star.eotw.rep.get('cinema'), 4);

  const shut = await atCutt(2);
  talk(shut, ['Shut the studio down', "That's a wrap."]);
  assert.equal(shut.state.flags.reel_ending, 'shut');
  assert.equal(shut.eotw.rep.standing('cinema'), 'hostile');
  assert.equal(shut.eotw.shops.buy('prop_master', 'energy_drink').reason, 'hostile');

  const take = await atCutt(3, (e) => e.leader.addItem('execution_reel'));
  talk(take, ['Hand me the studio. Or', 'Meeting adjourned.']);
  assert.equal(take.state.flags.reel_ending, 'take');
  for (const e of [star, shut, take]) {
    assert.ok(e.leader.hasItem('clue_reelsville'));
    assert.equal(e.state.quests.reel_main.done, true);
  }
});

test('Reelsville: Candy and Rex wait until Cutt\'s movie is rolling', async () => {
  const engine = await createGame({ seed: 4 });
  engine.newGame();
  engine.world.enter('reelsville', 3, 12);
  chat(engine, 'rex', ['Bye.']);
  assert.ok(!engine.party.some((p) => p.id === 'rex'));
  chat(engine, 'max_cutt', ["What's the movie about?", "I'm in. Roll camera.", 'Bye.']);
  chat(engine, 'rex', ['Want to come with me?', 'Welcome aboard', "Let's go."]);
  assert.ok(engine.party.some((p) => p.id === 'rex'));
  assert.equal(engine.state.quests.rex_catchphrase.stage, 'started');
});
