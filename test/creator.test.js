// The Creator: simple descriptions in, playable game out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Creator, exampleProject, slug } from '../src/index.js';
import { rulesets } from '../rulesets/index.js';

const RULESETS = ['heroic', 'pool'];

function play(ruleset, project, seed = 1, difficulty = 'normal') {
  const c = new Creator(ruleset, project);
  const engine = new Engine({ ruleset, seed, difficulty });
  engine.loadModule(c.build());
  engine.newGame();
  return engine;
}

function autoBattle(engine) {
  while (engine.combat) engine.combat.runAI({ includePlayers: true });
}

function walkTo(engine, x, y, { adjacent = false } = {}) {
  const startMap = engine.world.map.id;
  for (let guard = 0; guard < 300; guard++) {
    autoBattle(engine);
    if (engine.party.every((p) => p.isDefeated)) return false;
    if (engine.world.map.id !== startMap || engine.dialogue.active) return true;
    const p = engine.leader.position;
    if (adjacent ? engine.world.distance(p, { x, y }) <= 1 : p.x === x && p.y === y) return true;
    const path = engine.world.findPath(p, { x, y }, { mover: engine.leader, adjacent });
    if (!path?.length) throw new Error(`no path to ${x},${y} from ${p.x},${p.y}`);
    engine.world.moveParty(path[0].x - p.x, path[0].y - p.y);
  }
  throw new Error('walkTo did not arrive');
}

function talkTo(engine, id, picks) {
  const e = engine.entity(id);
  walkTo(engine, e.position.x, e.position.y, { adjacent: true });
  engine.world.interact(engine.leader, e.position.x, e.position.y);
  for (const pick of picks) {
    const v = engine.dialogue.view();
    assert.ok(v, `no dialogue open when choosing "${pick}"`);
    if (pick === 'continue') { engine.dialogue.continue(); continue; }
    const opt = v.options.find((o) => o.text.startsWith(pick) && !o.disabled);
    assert.ok(opt, `"${pick}" not offered: ${v.options.map((o) => `${o.text}${o.disabled ? ' (disabled)' : ''}`)}`);
    engine.dialogue.choose(opt.index);
  }
}

/** The bot plays The Bandit Camp. Returns how far it got. */
export function playBanditCamp(engine) {
  talkTo(engine, 'mayor_edda', ['Any work?', 'continue', 'Goodbye.']);
  assert.equal(engine.state.quests.bandits.stage, 's1');
  talkTo(engine, 'isolde', ['Join me.', 'Glad to have you.']);
  assert.equal(engine.party.length, 2);
  if (!walkTo(engine, 23, 7)) return 'died';
  assert.equal(engine.world.map.id, 'bandit_camp');
  // catch our breath at the campfire before the boss (clear the camp's front room first)
  const fire = engine.entity('campfire');
  if (!walkTo(engine, fire.position.x, fire.position.y, { adjacent: true })) return 'died';
  engine.world.interact(engine.leader, fire.position.x, fire.position.y);
  const leader = engine.world.entitiesOnMap().find((e) => e.template === 'bandit_leader');
  if (!walkTo(engine, leader.position.x, leader.position.y, { adjacent: true })) return 'died';
  if (!leader.isDefeated) { engine.world.moveParty(Math.sign(leader.position.x - engine.leader.position.x), Math.sign(leader.position.y - engine.leader.position.y)); autoBattle(engine); }
  if (engine.party.every((p) => p.isDefeated)) return 'died';
  return engine.state.quests.bandits.stage === 's2' ? 'boss' : 'stuck';
}

test('slug() makes safe ids', () => {
  assert.equal(slug('Old Chest #2'), 'old_chest_2');
  assert.equal(slug('7 Swords'), 'x_7_swords');
  assert.equal(slug(''), 'thing');
});

test('ids are made from names and stay unique', () => {
  const c = new Creator(rulesets.heroic);
  assert.equal(c.enemy({ name: 'Goblin' }).id, 'goblin');
  assert.equal(c.enemy({ name: 'Goblin' }).id, 'goblin_2');
  assert.equal(c.weapon({ name: 'Goblin' }).id, 'goblin_3');
});

test('Heroic kit: simple specs become proper d20 stats', () => {
  const c = new Creator(rulesets.heroic, { name: 'T' });
  c.weapon({ name: 'Flame Tongue', kind: 'medium', damageType: 'fire', bonus: 1 });
  c.armor({ name: 'Elven Mail', weight: 'medium', bonus: 1 });
  c.player({ name: 'Hero', class: 'scout', level: 3, weapon: 'flame_tongue', armor: 'elven_mail' });
  c.enemy({ name: 'Ogre', tier: 'elite', level: 3, weapon: 'great_axe' });
  c.map({ name: 'M', rows: ['#####', '#...#', '#####'], placements: [{ ref: 'hero', x: 1, y: 1 }, { ref: 'ogre', x: 3, y: 1 }] });
  const e = new Engine({ ruleset: rulesets.heroic, seed: 1 });
  e.loadModule(c.build());
  e.newGame();
  const hero = e.leader;
  assert.equal(hero.level, 3);
  assert.ok(hero.hasTag('ambusher'));
  assert.equal(hero.stat('defense'), 10 + 5 + 2); // medium guard 4 +1 magic, agility capped at +2
  assert.equal(hero.stat('atk_bonus'), 2 + 0 + 1); // training + might (a medium weapon isn't light) + magic bonus
  const ogre = e.world.entitiesOnMap().find((x) => x.template === 'ogre');
  assert.equal(ogre.resources.hp, 32); // elite 16 × (1 + 0.5 × 2)
  assert.equal(ogre.equipped('weapon').damage, '1d12');
});

test('Pool kit: tiers become mooks, tough foes and clock bosses', () => {
  const c = new Creator(rulesets.pool);
  c.player({ name: 'Kit', class: 'marksman' });
  c.enemy({ name: 'Thug', tier: 'minion' });
  c.enemy({ name: 'Captain', tier: 'elite' });
  c.enemy({ name: 'Demon', tier: 'boss', level: 2 });
  const mod = c.build();
  assert.ok(mod.templates.thug.tags.includes('mook'));
  assert.equal(mod.templates.captain.attributes.out_at, 3);
  assert.equal(mod.templates.demon.meta.clock, 8);
  assert.equal(mod.templates.kit.attributes.shoot, 2);
});

test('objects: chest pays once, locked door needs its key, lever opens a wall, trap springs', () => {
  for (const id of RULESETS) {
    const c = new Creator(rulesets[id]);
    c.player({ name: 'P' });
    c.item({ name: 'Brass Key', kind: 'key' });
    c.object({ name: 'Box', kind: 'chest', gold: 7, loot: [{ item: 'brass_key' }] });
    c.object({ name: 'Gate', kind: 'door', key: 'brass_key' });
    c.object({ name: 'Lever', kind: 'lever', opensX: 6, opensY: 1 });
    c.object({ name: 'Spikes', kind: 'trap', damage: id === 'pool' ? 1 : '4' });
    c.map({ name: 'Vault', rows: ['########', '#......#', '########'],
      placements: [{ ref: 'p', x: 1, y: 1 }, { ref: 'box', x: 2, y: 1 }, { ref: 'gate', x: 4, y: 1 }, { ref: 'lever', x: 1, y: 2 }, { ref: 'spikes', x: 3, y: 1 }] });
    c.project.maps[0].rows[2] = '########';
    assert.deepEqual(c.validate(), [], id);
    const e = new Engine({ ruleset: rulesets[id], seed: 2 });
    e.loadModule(c.build());
    e.newGame();
    const p = e.leader;
    e.world.moveParty(1, 0); // bump the gate? no: bump the box
    assert.equal(p.count('gold'), 7);
    assert.ok(p.hasItem('brass_key'));
    e.world.interact(p, 2, 1);
    assert.equal(p.count('gold'), 7, 'chest pays once');
    e.world.interact(p, 1, 2); // lever
    assert.equal(e.world.tileAt(6, 1).id, 'floor');
    e.world.place(p, 3, 1); // stand next to the gate... and on the trap tile: use move to trigger
    e.world.place(p, 2, 1);
    e.world.remove(e.entity('box'));
    const harmed = () => (id === 'pool' ? p.stat('wound_level') > 0 || p.resources.strain > 0 : p.resources.hp < p.resourceMax('hp'));
    e.world.moveParty(1, 0); // onto the trap
    assert.ok(harmed(), `${id}: trap should hurt`);
    e.world.moveParty(1, 0); // bump the gate with the key
    assert.equal(e.world.entitiesOnMap(4, 1).length, 0, 'gate opened');
  }
});

test('companions: pay to recruit; NPC topics start and complete quests', () => {
  const c = new Creator(rulesets.heroic);
  c.quest({ name: 'Rats', stages: ['Kill the rats', 'Report back'], reward: { gold: 9 } });
  c.player({ name: 'P', gold: 3 });
  c.companion({ name: 'Sell Sword', cost: 5 });
  c.npc({ name: 'Inn Keeper', topics: [
    { ask: 'Work?', answer: 'Rats!', action: 'startQuest', quest: 'rats' },
    { ask: 'Done.', answer: 'Thanks!', action: 'completeQuest', quest: 'rats' },
    { ask: 'A gift?', answer: 'Here.', action: 'giveItem', item: 'gold', qty: 4 },
  ] });
  c.map({ name: 'Inn', rows: ['#######', '#.....#', '#######'],
    placements: [{ ref: 'p', x: 1, y: 1 }, { ref: 'inn_keeper', x: 2, y: 1 }, { ref: 'sell_sword', x: 5, y: 1 }] });
  assert.deepEqual(c.validate(), []);
  const e = new Engine({ ruleset: rulesets.heroic, seed: 1 });
  e.loadModule(c.build());
  e.newGame();
  const choose = (text) => {
    const o = e.dialogue.view().options.find((x) => x.text === text);
    assert.ok(o, `option ${text} missing`);
    e.dialogue.choose(o.index);
  };
  let v = e.dialogue.start('inn_keeper', { target: e.entity('inn_keeper') });
  assert.deepEqual(v.options.map((o) => o.text), ['Work?', 'A gift?', 'Goodbye.']);
  choose('Work?'); e.dialogue.continue();
  assert.deepEqual(e.dialogue.view().options.map((o) => o.text), ['Done.', 'A gift?', 'Goodbye.']);
  choose('A gift?'); e.dialogue.continue(); // 4 gold, only once
  assert.equal(e.leader.count('gold'), 7);
  assert.ok(!e.dialogue.view().options.some((o) => o.text === 'A gift?'));
  choose('Done.'); e.dialogue.continue();
  assert.equal(e.state.quests.rats.done, true);
  assert.equal(e.leader.count('gold'), 16);
  e.dialogue.end();
  v = e.dialogue.start('sell_sword', { target: e.entity('sell_sword') });
  const join = v.options.find((o) => o.text.startsWith('Join me.'));
  assert.ok(!join.disabled);
  e.dialogue.choose(join.index);
  assert.equal(e.party.length, 2);
  assert.equal(e.leader.count('gold'), 11);
});

test('rename() changes an id and every reference to it', () => {
  const c = new Creator(rulesets.heroic);
  c.item({ name: 'New Item', kind: 'key' });
  c.object({ name: 'Gate', kind: 'door', key: 'new_item' });
  c.enemy({ name: 'New Enemy', loot: [{ item: 'new_item' }] });
  c.map({ name: 'M', rows: ['...'], placements: [{ ref: 'new_enemy', x: 0, y: 0 }], encounters: [{ x: 0, y: 0, w: 1, h: 1, enemies: ['new_enemy'] }] });
  assert.equal(c.rename('new_item', 'Skull Key'), 'skull_key');
  assert.equal(c.rename('new_enemy', 'Skeleton'), 'skeleton');
  const p = c.project;
  assert.equal(p.objects[0].key, 'skull_key');
  assert.equal(p.enemies[0].loot[0].item, 'skull_key');
  assert.equal(p.maps[0].placements[0].ref, 'skeleton');
  assert.deepEqual(p.maps[0].encounters[0].enemies, ['skeleton']);
});

test('validation explains what is missing', () => {
  const c = new Creator(rulesets.heroic);
  assert.ok(c.validate().some((p) => p.includes('player character')));
  c.player({ name: 'P' });
  c.npc({ name: 'N', topics: [{ ask: 'Quest?', action: 'startQuest', quest: 'nope' }] });
  c.map({ name: 'M', rows: ['...'], placements: [{ ref: 'ghost', x: 0, y: 0 }], exits: [{ x: 2, y: 0, to: 'nowhere' }] });
  const problems = c.validate().join('\n');
  assert.match(problems, /no longer exists/);
  assert.match(problems, /unknown map "nowhere"/);
  assert.match(problems, /needs a quest/);
  assert.match(problems, /Place your player character/);
});

test('projects round-trip as JSON', () => {
  const p = exampleProject(rulesets.heroic);
  const again = new Creator(rulesets.heroic, JSON.parse(JSON.stringify(p)));
  assert.deepEqual(again.build(), new Creator(rulesets.heroic, p).build());
});

for (const id of RULESETS) {
  test(`[${id}] the example project validates and plays through to the boss`, () => {
    const rs = rulesets[id];
    assert.deepEqual(new Creator(rs, exampleProject(rs)).validate(), []);
    const engine = play(rs, exampleProject(rs), 7, 'story'); // balance is checked separately; this tests the pipeline
    assert.equal(playBanditCamp(engine), 'boss');
    assert.ok(engine.party.some((p) => p.hasItem('iron_key')));
    // strongbox: unlock the door, loot the chest, report back
    const door = engine.entity('strongbox_door');
    walkTo(engine, door.position.x, door.position.y, { adjacent: true });
    engine.world.interact(engine.leader, door.position.x, door.position.y);
    assert.equal(door.position, null);
    const chest = engine.entity('bandit_strongbox');
    walkTo(engine, chest.position.x, chest.position.y, { adjacent: true });
    engine.world.interact(engine.leader, chest.position.x, chest.position.y);
    assert.ok(engine.state.flags.opened_bandit_strongbox);
    walkTo(engine, 0, 5);
    // the side quest started by itself on arrival and followed the key and the chest
    assert.equal(engine.state.quests.the_strongbox.done, true);
    assert.ok(engine.state.flags.chapter_camp);
    talkTo(engine, 'mayor_edda', ['The bandits are dealt with.']);
    assert.equal(engine.state.quests.bandits.done, true);
    assert.equal(engine.state.story.ended, 'ending_safe');
  });
}

test('world building: map sizes, ground, resize with anchor, props, usages', async () => {
  const { MAP_SIZES, blankRows } = await import('../src/index.js');
  const c = new Creator(rulesets.heroic, { name: 'Sizes' });
  const m = c.map({ name: 'Field', size: 'medium', ground: 'outdoors' });
  assert.equal(m.rows.length, MAP_SIZES.medium.h);
  assert.equal(m.rows[0].length, MAP_SIZES.medium.w);
  assert.equal(m.rows[0][0], 'T');
  assert.equal(m.rows[5][5], ',');
  const custom = c.map({ name: 'Huge', size: { w: 500, h: 2 } });
  assert.equal(custom.rows[0].length, 128); // clamped to the limits
  assert.equal(custom.rows.length, 5);
  assert.deepEqual(blankRows(3, 3, { fill: '.', border: '' }), ['...', '...', '...']);

  const hero = c.player({ name: 'Hero' });
  const barrel = c.prop('barrel');
  assert.equal(barrel.kind, 'decoration');
  m.placements.push({ ref: hero.id, x: 2, y: 2 }, { ref: barrel.id, x: 31, y: 23 });
  m.areas.push({ id: 'well', name: 'Well', x: 4, y: 4, w: 2, h: 2 });
  c.resizeMap(m.id, 36, 28, { anchor: 'center' });
  assert.equal(m.rows[0].length, 36);
  assert.equal(m.rows.length, 28);
  assert.deepEqual(m.placements.find((p) => p.ref === hero.id), { ref: hero.id, x: 4, y: 4 }); // moved with the map
  assert.deepEqual(m.areas[0], { id: 'well', name: 'Well', x: 6, y: 6, w: 2, h: 2 });
  c.resizeMap(m.id, 20, 20); // shrink from the top-left: things outside are dropped
  assert.ok(!m.placements.some((p) => p.ref === barrel.id));
  assert.ok(m.placements.some((p) => p.ref === hero.id));
  assert.deepEqual(c.usages(hero.id).map((u) => u.what), ['placed']);
  assert.deepEqual(c.validate(), []);
});

test('old projects made with the removed rulesets open with the new ones', async () => {
  const { migrateProject } = await import('../src/index.js');
  const old = {
    name: 'Old', ruleset: 'srd5e',
    characters: [{ id: 'a', name: 'A', role: 'player', class: 'fighter', weapon: 'greataxe', armor: 'scale_mail' }],
    enemies: [{ id: 'g', name: 'G', tier: 'normal', weapon: 'scimitar', tags: 'vuln_radiant, pack_tactics' }],
    weapons: [{ id: 'w', name: 'W', kind: 'medium', damageType: 'radiant' }],
  };
  const p = migrateProject(old);
  assert.equal(p.ruleset, 'heroic');
  assert.equal(p.characters[0].class, 'warrior');
  assert.equal(p.characters[0].weapon, 'great_axe');
  assert.equal(p.enemies[0].weapon, 'sabre');
  assert.equal(p.enemies[0].tags, 'weak_radiant, pack_hunter');
  assert.equal(p.weapons[0].damageType, 'light');
  assert.equal(old.ruleset, 'srd5e', 'the original is not changed');
  assert.equal(migrateProject({ ruleset: 'fitd', characters: [{ class: 'whisper' }] }).characters[0].class, 'adept');
  const c = new Creator(rulesets.heroic, old);
  assert.equal(c.project.characters[0].class, 'warrior');
});
