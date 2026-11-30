// Quest objectives, branching stages and story beats: engine data and the Creator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Creator, validateModule } from '../src/index.js';
import d20 from '../rulesets/d20.js';
import { rulesets } from '../rulesets/index.js';

function engineWith(mod) {
  const engine = new Engine({ ruleset: d20, seed: 3 });
  engine.loadModule(mod);
  return engine;
}

const base = {
  tiles: { grass: { passable: true, glyph: ',' } },
  items: { idol: { name: 'Idol' }, gold: { name: 'Gold', stackable: true } },
  templates: {
    hero: { name: 'Hero', faction: 'party', controller: 'player', attributes: { might: 4, life_die: 30 }, level: 5 },
    rat: { name: 'Rat', faction: 'enemy', attributes: { life_die: 1 } },
    elder: { name: 'Elder', faction: 'neutral' },
  },
  maps: {
    field: { name: 'Field', layout: ['@.........', '..........', '..........'], legend: { '@': { tile: 'floor', start: true }, '.': 'floor' },
      areas: { well: { name: 'Old Well', x: 8, y: 1, w: 2, h: 2 } } },
  },
  start: { party: ['hero'], map: 'field', x: 0, y: 0 },
};

test('objectives advance a quest by themselves: defeat ×2, collect, talk, reach', () => {
  const engine = engineWith({
    ...base,
    quests: {
      hunt: { name: 'Hunt', stages: {
        rats: { text: 'Kill two rats.', objectives: [{ type: 'defeat', ref: 'rat', qty: 2 }, { type: 'talk', ref: 'nobody', optional: true }] },
        idol: { text: 'Find the idol.', objectives: [{ type: 'collect', ref: 'idol' }] },
        well: { text: 'Go to the well.', objectives: [{ type: 'reach', map: 'field', area: 'well' }] },
        elder: { text: 'Tell the elder.', objectives: [{ type: 'talk', ref: 'elder' }] },
        done: { text: 'Done.', complete: true, do: [{ type: 'setFlag', flag: 'rewarded' }] },
      } },
    },
  });
  assert.deepEqual(validateModule(engine).filter((p) => !p.includes('nobody')), []);
  engine.newGame();
  engine.setQuestStage('hunt', 'rats');
  assert.deepEqual(engine.story.objectives('hunt').map((o) => [o.text, o.done]), [['Defeat 2× Rat', false], ['Talk to nobody', false]]);
  for (let i = 0; i < 2; i++) {
    const rat = engine.createEntity('rat');
    engine.runEffects([{ type: 'damage', amount: '99', on: 'target' }], { self: engine.leader, target: rat });
  }
  assert.equal(engine.state.quests.hunt.stage, 'idol');
  engine.leader.addItem('idol');
  assert.equal(engine.state.quests.hunt.stage, 'well');
  for (let i = 0; i < 8; i++) engine.world.moveParty(1, 0);
  engine.world.moveParty(0, 1);
  assert.equal(engine.state.quests.hunt.stage, 'elder');
  const elder = engine.createEntity('elder', { id: 'elder' });
  engine.world.place(elder, 9, 0);
  engine.world.moveParty(1, -1); // bump into the elder
  assert.equal(engine.state.quests.hunt.done, true);
  assert.ok(engine.state.flags.rewarded);
});

test('branches choose the next stage; story beats fire once, endings end', () => {
  const engine = engineWith({
    ...base,
    quests: {
      chief: { name: 'The Chief', stages: {
        decide: { text: 'Decide his fate.', objectives: [{ type: 'flag', flag: 'decided' }], branches: [{ if: 'flags.spared', to: 'peace' }], next: 'war' },
        peace: { text: 'Peace.', complete: true },
        war: { text: 'War.', failed: true },
      } },
    },
    story: { beats: [
      { id: 'intro', when: { event: 'start' }, title: 'Prologue', text: 'It begins.' },
      { id: 'met', when: { event: 'questStarted', quest: 'chief' }, do: [{ type: 'setFlag', flag: 'met_chief' }] },
      { id: 'end_peace', when: { event: 'questDone', quest: 'chief' }, ending: true, text: 'Peace reigns.' },
      { id: 'end_war', when: { event: 'questFailed', quest: 'chief' }, ending: true, text: 'War.' },
    ] },
  });
  assert.deepEqual(validateModule(engine), []);
  const logs = [];
  engine.events.on('log', ({ text }) => logs.push(text));
  const ends = [];
  engine.events.on('story:end', ({ beat }) => ends.push(beat.id));
  engine.newGame();
  assert.ok(logs.includes('It begins.'));
  assert.ok(engine.state.story.fired.intro);
  engine.setQuestStage('chief', 'decide');
  assert.ok(engine.state.flags.met_chief);
  engine.runEffects([{ type: 'setFlag', flag: 'spared' }, { type: 'setFlag', flag: 'decided' }]);
  assert.equal(engine.state.quests.chief.stage, 'peace');
  assert.deepEqual(ends, ['end_peace']);
  assert.equal(engine.state.story.ended, 'end_peace');
  // saves keep what has fired
  const again = engineWith({ ...base, quests: {}, story: { beats: [{ id: 'intro', when: { event: 'start' }, text: 'It begins.' }] } });
  again.load(engine.save());
  assert.ok(again.state.story.fired.intro);
});

test('validation catches broken objectives, branches and beats', () => {
  const engine = engineWith({
    ...base,
    quests: { q: { name: 'Q', stages: {
      a: { text: 'a', objectives: [{ type: 'defeat', ref: 'ghost' }, { type: 'reach', map: 'field', area: 'nowhere' }, { type: 'dance' }], branches: [{ to: 'zz' }], next: 'yy' },
    } } },
    story: { beats: [{ id: 'x', when: { event: 'questDone', quest: 'nope' } }] },
  });
  const problems = validateModule(engine).join('\n');
  assert.match(problems, /unknown template or entity "ghost"/);
  assert.match(problems, /no area "nowhere"/);
  assert.match(problems, /unknown objective type "dance"/);
  assert.match(problems, /missing stage "zz"/);
  assert.match(problems, /next stage "yy"/);
  assert.match(problems, /unknown quest "nope"/);
});

test('Creator: quest givers, objectives linked to things, branches on choices, chapters and endings', () => {
  const c = new Creator(rulesets.heroic, { name: 'Choices' });
  c.player({ name: 'Ash', class: 'warrior' });
  c.npc({ name: 'Warden', greeting: 'Hm?', topics: [
    { ask: 'Spare the chief.', answer: 'Mercy, then.', action: 'setFlag', flag: 'Spared the chief' },
  ] });
  c.npc({ name: 'Chief', greeting: 'You came.' });
  c.item({ name: 'Crown', kind: 'treasure' });
  c.object({ name: 'Crown Chest', kind: 'chest', loot: [{ item: 'crown' }] });
  const q = c.quest({
    name: 'The Chief', description: 'Deal with the bandit chief.',
    start: { how: 'topic', npc: 'warden', ask: 'Any trouble?' },
    stages: [
      { id: 'find', text: 'Find the chief.', objectives: [{ type: 'talk', ref: 'chief' }] },
      { id: 'decide', text: 'Decide his fate.', objectives: [{ type: 'reach', map: 'yard', area: 'gate' }],
        branches: [{ cond: { kind: 'flag', value: 'Spared the chief' }, to: 'mercy' }], next: 'blood' },
      { id: 'mercy', text: 'You spared him.', end: 'complete', reward: { item: 'crown' } },
      { id: 'blood', text: 'You did not.', end: 'fail' },
    ],
  });
  c.map({ name: 'Yard', size: { w: 12, h: 6 }, ground: 'open', areas: [{ id: 'gate', name: 'Gate', x: 10, y: 0, w: 2, h: 6 }],
    placements: [{ ref: 'ash', x: 0, y: 2 }, { ref: 'warden', x: 2, y: 2 }, { ref: 'chief', x: 6, y: 2 }, { ref: 'crown_chest', x: 6, y: 5 }] });
  c.project.story.endings.push({ id: 'merciful', title: 'Mercy', text: 'The road is safe.', when: { event: 'questDone', quest: q.id } });
  c.project.story.chapters.push({ id: 'two', title: 'Chapter Two', when: { event: 'questStarted', quest: q.id } });
  assert.deepEqual(c.validate(), []);
  assert.deepEqual(c.warnings(), []);
  assert.ok(c.allFlags().includes('spared_the_chief'));
  assert.deepEqual(c.usages('chief').map((u) => u.what), ['placed', 'stage 1: talk to']);

  const engine = new Engine({ ruleset: rulesets.heroic, seed: 2 });
  engine.loadModule(c.build());
  engine.newGame();
  const talk = (id, ask) => {
    const e = engine.entity(id);
    engine.world.interact(engine.leader, e.position.x, e.position.y);
    const opt = engine.dialogue.view().options.find((o) => o.text.startsWith(ask));
    assert.ok(opt, `no "${ask}"`);
    engine.dialogue.choose(opt.index);
    engine.dialogue.end();
  };
  talk('warden', 'Any trouble?');           // quest giver topic made by the Creator
  assert.equal(engine.state.quests.the_chief.stage, 'find');
  assert.ok(engine.state.flags.chapter_two);
  talk('chief', 'Goodbye');                 // talking counts
  assert.equal(engine.state.quests.the_chief.stage, 'decide');
  talk('warden', 'Spare the chief.');       // a choice the story remembers
  engine.leader.position = { map: 'yard', x: 9, y: 2 };
  engine.world.moveParty(1, 0);             // reach the gate area → branch on the flag
  assert.equal(engine.state.quests.the_chief.stage, 'mercy');
  assert.equal(engine.state.quests.the_chief.done, true);
  assert.ok(engine.leader.hasItem('crown'));
  assert.equal(engine.state.story.ended, 'ending_merciful');
});

test('Creator warnings: unstartable quests, unplaced targets, unreachable stages', () => {
  const c = new Creator(rulesets.heroic, { name: 'Hints' });
  c.player({ name: 'Ash' });
  c.enemy({ name: 'Ghoul' });
  c.item({ name: 'Relic', kind: 'treasure' });
  c.quest({ name: 'Lost', stages: [
    { id: 'a', text: 'a', objectives: [{ type: 'defeat', ref: 'ghoul' }, { type: 'collect', ref: 'relic' }, { type: 'flag', flag: 'oath' }], next: 'c' },
    { id: 'b', text: 'b' },
    { id: 'c', text: 'c', end: 'complete' },
  ] });
  c.map({ name: 'Crypt', size: 'tiny', placements: [{ ref: 'ash', x: 1, y: 1 }] });
  const w = c.warnings().join('\n');
  assert.match(w, /"Lost" never starts/);
  assert.match(w, /Ghoul is not on any map/);
  assert.match(w, /nobody gives or drops "Relic"/);
  assert.match(w, /nothing sets the story flag "oath"/);
  assert.match(w, /stage 2 can never be reached/);
  // broken links are errors
  c.project.quests[0].stages[0].objectives.push({ type: 'reach', map: 'crypt', area: 'nope' });
  assert.match(c.validate().join('\n'), /no story area "nope"/);
});
