// EndOfTheWorld, Clickburg: the influencer hub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../games/endoftheworld/index.js';
import { talk } from '../games/endoftheworld/bot.js';
import { playBunker, playPodium, playReelsville, playClickburg } from '../games/endoftheworld/playthrough.js';

const QUESTS = ['click_main', 'click_challenge', 'click_giveaway', 'click_cancelled'];

test('Clickburg: 1 main quest and 3 side quests on Hard; the party reaches 8', async () => {
  const engine = await createGame({ seed: 3 });
  for (const play of [playBunker, playPodium, playReelsville, playClickburg]) play(engine);
  for (const q of QUESTS) assert.equal(engine.state.quests[q]?.done, true, `${q} done`);
  assert.equal(engine.state.quests.skyler_apology.done, true);
  assert.ok(['dark', 'audience'].includes(engine.state.flags.click_ending), 'go dark with the fake metrics, else take the audience');
  assert.ok(engine.party.some((p) => p.hasItem('clue_clickburg')));
  assert.equal(engine.party.length, 8, 'the party is full');
  assert.equal(engine.eotw.party.active().length, 4);
});

async function atKayleigh(seed, extra = () => {}) {
  const engine = await createGame({ seed });
  engine.newGame();
  engine.world.enter('clickburg', 28, 13);
  engine.setQuestStage('click_main', 'live');
  engine.state.flags.click_survived = true;
  extra(engine);
  const k = engine.entity('kayleigh');
  engine.world.place(engine.leader, k.position.x, k.position.y + 1);
  engine.world.interact(engine.leader, k.position.x, k.position.y);
  return engine;
}

test('Clickburg endings: take the audience, free the mutants, make Kayleigh go dark', async () => {
  const audience = await atKayleigh(1);
  talk(audience, ['Hand me your audience', 'Like and subscribe.']);
  assert.equal(audience.state.flags.click_ending, 'audience');
  assert.equal(audience.eotw.rep.get('influencers'), 4);

  const free = await atKayleigh(2);
  talk(free, ['Free the mutants', 'Be free.']);
  assert.equal(free.state.flags.click_ending, 'free');
  assert.ok(free.state.flags.mutants_freed);

  const dark = await atKayleigh(3, (e) => e.leader.addItem('fake_metrics'));
  talk(dark, ['Go dark, Kayleigh. Show them', 'Rest well']);
  assert.equal(dark.state.flags.click_ending, 'dark');
  for (const e of [audience, free, dark]) {
    assert.ok(e.leader.hasItem('clue_clickburg'));
    assert.equal(e.state.quests.click_main.done, true);
  }
});

test('Clickburg: the basement stays shut until Kayleigh invites you', async () => {
  const engine = await createGame({ seed: 4 });
  engine.newGame();
  engine.world.enter('clickburg', 28, 13);
  engine.world.place(engine.leader, 21, 2);
  engine.world.moveParty(0, -1);
  assert.ok(engine.leader.position.y < 15, 'still upstairs');
  engine.setQuestStage('click_main', 'live');
  engine.world.moveParty(0, -1);
  assert.ok(engine.leader.position.y > 15, 'down in the basement');
});
