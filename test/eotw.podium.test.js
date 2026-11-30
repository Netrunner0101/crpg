// EndOfTheWorld, Podium: the political hub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../games/endoftheworld/index.js';
import { chat, talk } from '../games/endoftheworld/bot.js';
import { playBunker, playPodium } from '../games/endoftheworld/playthrough.js';

const QUESTS = ['podium_main', 'podium_filibuster', 'podium_smuggle', 'podium_ledger'];

test('Podium: 1 main quest and 3 side quests, all completed by the bot on Hard', async () => {
  const engine = await createGame({ seed: 1 });
  playBunker(engine);
  playPodium(engine);
  for (const q of QUESTS) assert.equal(engine.state.quests[q]?.done, true, `${q} done`);
  assert.equal(engine.state.flags.podium_ending, 'expose');
  assert.ok(engine.party.some((p) => p.hasItem('clue_podium')));
  assert.equal(engine.state.quests.roxy_material.done, true, "Roxy's personal quest");
  assert.ok(engine.party.some((p) => p.id === 'gerald'), 'Gerald joins after the filibuster');
  assert.ok(engine.eotw.pp.count() >= 1);
});

/** A game standing in front of Vancey with the debate won. */
async function atVerdict(seed, extra = () => {}) {
  const engine = await createGame({ seed });
  engine.newGame();
  engine.world.enter('podium', 5, 27);
  engine.setQuestStage('podium_main', 'debate');
  engine.state.flags.podium_registered = true;
  engine.state.flags.podium_debate_won = true;
  extra(engine);
  const v = engine.entity('vancey');
  engine.world.place(engine.leader, v.position.x - 1, v.position.y);
  engine.world.interact(engine.leader, v.position.x, v.position.y);
  return engine;
}

test('Podium endings: take control, expose Vancey, burn the senate', async () => {
  const control = await atVerdict(2);
  const coin = control.leader.count('coin');
  talk(control, ['Take control', 'Pleasure']);
  assert.equal(control.state.flags.podium_ending, 'control');
  assert.equal(control.leader.count('coin'), coin + 150);
  assert.equal(control.eotw.pp.count(), 3 + 1, 'town favors + the quest reward');
  assert.equal(control.state.quests.podium_main.done, true);
  assert.equal(control.eotw.rep.get('politicians'), 3);

  const expose = await atVerdict(3, (e) => e.leader.addItem('approval_ledger'));
  talk(expose, ['Expose Vancey on live TV', 'Justice']);
  assert.equal(expose.state.flags.podium_ending, 'expose');
  assert.equal(expose.eotw.rep.get('influencers'), 2);

  const burn = await atVerdict(4);
  talk(burn, ['Burn the senate', 'Oops']);
  assert.equal(burn.state.flags.podium_ending, 'burn');
  assert.equal(burn.eotw.rep.standing('politicians'), 'hostile');
  for (const e of [control, expose, burn]) assert.ok(e.leader.hasItem('clue_podium'));
});

test('Podium: the merch vendor sells, and refuses a hostile party', async () => {
  const engine = await createGame({ seed: 5 });
  engine.newGame();
  engine.world.enter('podium', 5, 27);
  engine.leader.addItem('coin', 100);
  const drinks = engine.leader.count('energy_drink');
  chat(engine, 'merch_vendor', ['Energy Drink', 'Bye.']);
  assert.equal(engine.leader.count('energy_drink'), drinks + 1);
  engine.eotw.rep.add('politicians', -6);
  const opened = [];
  engine.events.on('shop:open', (p) => opened.push(p.vendor.id));
  const v = talk((engine.world.interact(engine.leader, engine.entity('merch_vendor').position.x, engine.entity('merch_vendor').position.y), engine), []);
  assert.deepEqual(v.options.filter((o) => !o.disabled).map((o) => o.text), ['Bye.'], 'everything greyed out');
  assert.equal(engine.eotw.shops.buy('merch_vendor', 'energy_drink').reason, 'hostile');
});

test('Podium: the 24-year filibuster can be talked down, and Gerald waits for it', async () => {
  const engine = await createGame({ seed: 6 });
  engine.newGame();
  engine.world.enter('podium', 5, 27);
  chat(engine, 'gerald', ['Bye.']);
  assert.ok(!engine.party.some((p) => p.id === 'gerald'));
  chat(engine, 'senate_clerk', ["I'll end the filibuster.", 'Bye.']);
  engine.leader.tags.add('origin_comedian');
  chat(engine, 'senator_drone', ['[Comedian]', 'Goodnight']);
  assert.equal(engine.state.quests.podium_filibuster.done, true);
  chat(engine, 'gerald', ['Want to come with me?', 'Welcome aboard', "Let's go."]);
  assert.ok(engine.party.some((p) => p.id === 'gerald'));
});
