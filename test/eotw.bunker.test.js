// EndOfTheWorld vertical slice: Bunker 101 from the cryo pod to the bus stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateModule } from '../src/index.js';
import { createGame } from '../games/endoftheworld/index.js';
import { chat, use } from '../games/endoftheworld/bot.js';
import { playBunker } from '../games/endoftheworld/playthrough.js';

test('Bunker 101 content validates', async () => {
  assert.deepEqual(validateModule(await createGame({ seed: 1 })), []);
});

test('a new game starts in Bunker 101 on Hard', async () => {
  const engine = await createGame({ seed: 1 });
  engine.newGame();
  assert.equal(engine.world.map.id, 'bunker101');
  assert.equal(engine.difficulty.id, 'hard');
  assert.equal(engine.state.quests.rise_and_shine.stage, 'wake');
  assert.equal(engine.leader.name, 'Sleeper');
});

test('the blast door stays shut until the turret is down', async () => {
  const engine = await createGame({ seed: 2 });
  const lines = [];
  engine.events.on('log', (l) => lines.push(l.text));
  engine.newGame();
  const console = engine.entity('door_console');
  engine.world.place(engine.leader, console.position.x - 1, console.position.y); // no walking: the turret would notice
  engine.world.interact(engine.leader, console.position.x, console.position.y);
  assert.ok(!engine.state.flags.bunker_open);
  assert.ok(lines.some((l) => l.includes('LOCKDOWN')));
});

test('the origin terminal adds +1 and an origin tag', async () => {
  const engine = await createGame({ seed: 3, heroClass: 'smoothblade' });
  engine.newGame();
  const charm = engine.leader.stat('charm');
  chat(engine, 'bunker_terminal', ['Comedian', 'Log off']);
  assert.equal(engine.leader.stat('charm'), charm + 1);
  assert.ok(engine.leader.hasTag('origin_comedian'));
  assert.equal(engine.state.flags.origin, 'comedian');
});

test('vertical slice: wake up, clear the bunker, open the door, recruit Dex', async () => {
  const engine = await playBunker(await createGame({ seed: 11 }));
  assert.equal(engine.state.quests.rise_and_shine.done, true);
  assert.ok(engine.state.flags.travel_podium);
  assert.equal(engine.party.length, 2);
  assert.ok(engine.leader.hasTag('origin_soldier'));
  assert.ok(engine.leader.level >= 2, `level ${engine.leader.level}`);
});
