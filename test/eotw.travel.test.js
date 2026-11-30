// EndOfTheWorld: the bus (travel menu), the act structure, the epilogue and the endings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../games/endoftheworld/index.js';
import { use, talk } from '../games/endoftheworld/bot.js';

const open = (engine) => engine.eotw.travel.destinations().filter((d) => d.unlocked).map((d) => d.id);

test('travel: Podium after the bunker, the other hubs after Podium, the Lab at 3 clues, the Facility after the Lab', async () => {
  const engine = await createGame({ seed: 1 });
  engine.newGame();
  assert.deepEqual(open(engine), ['bunker101']);
  engine.state.flags.travel_podium = true;
  assert.deepEqual(open(engine), ['bunker101', 'podium']);
  assert.equal(engine.eotw.travel.go('reelsville'), false, 'locked');
  assert.equal(engine.eotw.travel.go('podium'), true);
  assert.equal(engine.world.map.id, 'podium');
  assert.ok(engine.state.flags.act2, 'arriving in Podium starts Act 2');
  assert.deepEqual(open(engine), ['bunker101', 'podium', 'reelsville', 'clickburg', 'fortbytes']);
  engine.leader.addItem('clue_podium');
  engine.leader.addItem('clue_reelsville');
  assert.equal(engine.eval('clues()'), 2);
  assert.ok(!open(engine).includes('lab'));
  engine.leader.addItem('clue_fortbytes');
  assert.ok(open(engine).includes('lab'), '3 of 4 clues');
  assert.equal(engine.state.story.fired.act3, 1);
  assert.ok(!open(engine).includes('facility'));
  engine.state.flags.travel_facility = true;
  assert.ok(open(engine).includes('facility'));
});

test('travel: the bus stop menu, no random encounters, and save/load on the far side', async () => {
  const engine = await createGame({ seed: 2 });
  engine.newGame();
  engine.state.flags.travel_podium = true;
  engine.state.flags.act2 = true;
  engine.world.place(engine.leader, 5, 2);
  const stop = engine.entity('bunker_bus_stop');
  engine.world.interact(engine.leader, stop.position.x, stop.position.y);
  const v = engine.dialogue.view();
  const labels = v.options.map((o) => `${o.text}${o.disabled ? ' (x)' : ''}`);
  assert.ok(labels.includes('Bunker 101 (you are here) (x)'), labels.join(' | '));
  assert.ok(labels.includes('Fort Bytes (tech soldiers)'));
  assert.ok(labels.some((l) => l.startsWith('The Abandoned Lab (find 3') && l.endsWith('(x)')));
  const fights = [];
  engine.events.on('combat:start', () => fights.push(1));
  talk(engine, ['Clickburg']);
  assert.equal(engine.world.map.id, 'clickburg');
  assert.equal(engine.dialogue.active, null);
  assert.equal(fights.length, 0);
  engine.setQuestStage('click_main', 'live');
  const saved = JSON.parse(JSON.stringify(engine.save()));
  const again = await createGame({ seed: 3 });
  again.load(saved);
  assert.equal(again.world.map.id, 'clickburg');
  assert.equal(again.state.quests.click_main.stage, 'live');
  assert.ok(again.eotw.travel.go('fortbytes'));
  assert.equal(again.world.map.id, 'fortbytes');
});

async function finish(seed, flags, setup = () => {}) {
  const engine = await createGame({ seed });
  engine.newGame();
  const lines = [];
  engine.events.on('story:beat', ({ beat }) => lines.push(engine.interpolate(beat.text ?? '')));
  Object.assign(engine.state.flags, flags);
  setup(engine);
  engine.setQuestStage('finale', 'confront');
  return { engine, lines };
}

test('the epilogue changes with every hub result, and dead companions get a line', async () => {
  const a = await finish(1, { podium_ending: 'burn', reel_ending: 'shut', click_ending: 'free', fort_ending: 'join', final_choice: 'expose' }, (e) => {
    for (const id of ['rex', 'gerald']) { const m = e.createEntity(id, { id: `${id}` }); e.addToParty(m); }
    e.entity('rex').tags.add('dead');
  });
  const text = a.lines.join('\n');
  assert.match(text, /senate is a parking lot/);
  assert.match(text, /projectors go dark/);
  assert.match(text, /mutant subscribers run the night market/);
  assert.match(text, /rebooted every microwave/);
  assert.match(text, /Consider yourself\.\.\. cancelled/);
  assert.match(text, /The ones who made it: Gerald Formsworth\./);
  assert.equal(a.engine.state.story.ended, 'ending_expose');

  const b = await finish(2, { podium_ending: 'control', reel_ending: 'star', click_ending: 'audience', fort_ending: 'command', final_choice: 'join' });
  const other = b.lines.join('\n');
  assert.match(other, /approval is 97%/);
  assert.match(other, /Explosion 10/);
  assert.match(other, /41 followers/);
  assert.match(other, /fixes one thing a week/);
  assert.doesNotMatch(other, /parking lot/);
  assert.equal(b.engine.state.story.ended, 'ending_join');

  const c = await finish(3, { final_choice: 'destroy' });
  assert.equal(c.engine.state.story.ended, 'ending_destroy');
});
