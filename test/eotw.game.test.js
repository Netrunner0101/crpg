// EndOfTheWorld acceptance: the bot plays the whole game on Hard, saving and
// loading halfway, from the cryo pod in Bunker 101 to an ending.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateModule } from '../src/index.js';
import { createGame } from '../games/endoftheworld/index.js';
import * as play from '../games/endoftheworld/playthrough.js';

const HUB_QUESTS = {
  podium: ['podium_main', 'podium_filibuster', 'podium_smuggle', 'podium_ledger'],
  reelsville: ['reel_main', 'reel_stolen', 'reel_extras', 'reel_stunt'],
  clickburg: ['click_main', 'click_challenge', 'click_giveaway', 'click_cancelled'],
  fortbytes: ['fort_main', 'fort_turret', 'fort_blackmarket', 'fort_bootcamp'],
};

test('all EndOfTheWorld content validates', async () => {
  assert.deepEqual(validateModule(await createGame({ seed: 1 })), []);
});

test('the bot completes EndOfTheWorld on Hard, with a save and load halfway', async () => {
  let engine = await createGame({ seed: 4 });
  assert.equal(engine.difficulty.id, 'hard');
  play.playBunker(engine);
  assert.equal(engine.world.map.id, 'bunker101', 'a new game starts in Bunker 101');
  play.playPodium(engine);
  play.playReelsville(engine);

  // save in Reelsville, load into a fresh engine, keep playing there
  const ranks = () => Object.fromEntries(engine.eotw.synergy.pairs().map(([a, b]) => [`${a.id}+${b.id}`, engine.eotw.synergy.rank(a, b)]));
  const before = { rep: engine.eotw.rep.all(), ranks: ranks(), quests: structuredClone(engine.state.quests), pp: engine.eotw.pp.count() };
  assert.ok(Object.values(before.ranks).some(Boolean), 'a bonded pair has a support rank by now');
  assert.ok(Object.values(before.rep).some((v) => v !== 0));
  const saved = JSON.parse(JSON.stringify(engine.save()));
  engine = await createGame({ seed: 999 });
  engine.load(saved);
  assert.deepEqual(engine.eotw.rep.all(), before.rep, 'reputation survives save/load');
  assert.deepEqual(ranks(), before.ranks, 'support ranks survive save/load');
  assert.deepEqual(engine.state.quests, before.quests, 'quest state survives save/load');
  assert.equal(engine.eotw.pp.count(), before.pp);

  play.playClickburg(engine);
  assert.equal(engine.party.length, 8, 'the party holds 8 members');
  play.playFortBytes(engine);
  for (const [hub, quests] of Object.entries(HUB_QUESTS)) {
    for (const q of quests) assert.equal(engine.state.quests[q]?.done, true, `${hub}: ${q}`);
  }
  play.playLab(engine);
  play.playFacility(engine, 'destroy');
  assert.equal(engine.state.story.ended, 'ending_destroy', 'the game reached an ending');
  assert.ok(engine.eotw.synergy.pairs().some(([a, b]) => engine.eotw.synergy.rank(a, b) === 'A'), 'a bonded pair reached support rank A');
});
