// Isometric math and scenes (no DOM needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toScreen, toGrid, pickTile, tileStyle, isoDirection, occludes, visibleTiles, shade, depthKey } from '../src/render/iso.js';
import { sceneFromEngine } from '../src/render/scene.js';
import { Engine } from '../src/index.js';
import { rulesets } from '../rulesets/index.js';
import { loadAdventure } from '../examples/adventure/index.js';
import { readFile } from 'node:fs/promises';

test('screen ↔ grid round trip and picking', () => {
  for (const [x, y] of [[0, 0], [3, 7], [12, 2], [40, 40]]) {
    const s = toScreen(x, y);
    assert.deepEqual(toGrid(s.x, s.y), { x, y });
    // the centre of the diamond picks its own tile
    assert.deepEqual(pickTile(s.x, s.y + 16), { x, y });
    // just inside each corner too
    assert.deepEqual(pickTile(s.x + 30, s.y + 16), { x, y });
    assert.deepEqual(pickTile(s.x - 30, s.y + 16), { x, y });
  }
});

test('tile looks come from ids or from passable/opaque flags', () => {
  assert.equal(tileStyle({ id: 'wall', passable: false, opaque: true }).kind, 'block');
  assert.equal(tileStyle({ id: 'tree', passable: false, opaque: true }).kind, 'tree');
  assert.equal(tileStyle({ id: 'water', passable: true }).kind, 'water');
  assert.equal(tileStyle({ id: 'door', passable: true, opaque: true }).kind, 'doorway');
  assert.equal(tileStyle({ id: 'my_custom_pillar', passable: false, opaque: true }).kind, 'block');
  assert.equal(tileStyle({ id: 'void' }).kind, 'void');
  assert.equal(tileStyle({ id: 'marble', passable: true }).kind, 'flat');
});

test('arrow keys are screen-relative in the isometric view', () => {
  assert.deepEqual(isoDirection(0, -1), [-1, -1]); // up → toward the top of the screen
  assert.deepEqual(isoDirection(1, 0), [1, -1]);   // right
  assert.deepEqual(isoDirection(1, 1), [1, 0]);    // down-right = +x
  assert.deepEqual(isoDirection(0, -1, false), [0, -1]); // no diagonals: nearest straight step
});

test('walls in front of the party fade, walls behind do not', () => {
  assert.equal(occludes(6, 6, 5, 5), true);
  assert.equal(occludes(4, 4, 5, 5), false);
  assert.equal(occludes(12, 12, 5, 5), false);
});

test('fog of war: walls block sight', () => {
  const rows = ['.....', '..#..', '.....'];
  const seen = visibleTiles([{ x: 2, y: 0 }], 5, 5, 3, (x, y) => rows[y][x] === '#');
  assert.ok(seen.has('2,1'));   // the wall itself is visible
  assert.ok(!seen.has('2,2'));  // behind it is not
  assert.ok(seen.has('0,2'));
});

test('helpers', () => {
  assert.equal(shade('#808080', 0.5), '#404040');
  assert.ok(depthKey(1, 1, 1) > depthKey(1, 1, 0));
  assert.ok(depthKey(2, 1) > depthKey(1, 1));
});

test('a scene is built from a running game', async () => {
  const engine = new Engine({ ruleset: rulesets.heroic, seed: 1 });
  await loadAdventure(engine, async (f) => JSON.parse(await readFile(new URL(`../examples/adventure/${f}`, import.meta.url))));
  engine.newGame();
  const s = sceneFromEngine(engine);
  assert.equal(s.mapId, engine.world.map.id);
  assert.equal(s.width, engine.world.width);
  const leader = s.entities.find((e) => e.leader);
  assert.equal(leader.kind, 'party');
  assert.deepEqual(s.focus, { x: leader.x, y: leader.y });
  assert.ok(s.eyes.length >= 1);
  assert.ok(s.entities.some((e) => e.kind === 'npc'));
  assert.equal(sceneFromEngine(engine, { fog: false }).eyes, null);
});

test('looks: designer fields win, the rest is filled in', async () => {
  const { resolveLook, guessBody, weaponShape } = await import('../src/render/look.js');
  const l = resolveLook({ name: 'Ash', color: '#ffffff', look: { hair: '#7a2e1e', hairStyle: 'spiky', cape: true } });
  assert.equal(l.hair, '#7a2e1e');
  assert.equal(l.hairStyle, 'spiky');
  assert.equal(l.cape, true);
  assert.equal(l.body, 'humanoid');
  assert.equal(l.custom, true);
  assert.notEqual(l.outfit, '#ffffff'); // a plain white map color gets a real outfit color
  // no look at all: guessed from the name, the old color becomes fur
  const wolf = resolveLook({ name: 'Wolf', color: '#aab7b8', kind: 'enemy' });
  assert.equal(wolf.body, 'beast');
  assert.equal(wolf.skin, '#aab7b8');
  assert.equal(resolveLook({ name: 'Goblin' }).ears, 'pointy');
  assert.equal(guessBody('Giant Rat'), 'critter');
  assert.equal(guessBody('Ogre'), 'large');
  assert.equal(guessBody('Mira', ['hound']), 'humanoid'); // class tags are not creature types
  assert.equal(guessBody('Thing', ['undead']), 'skeleton');
  assert.equal(resolveLook({ name: 'X', look: { body: 'nonsense' } }).body, 'humanoid');
  assert.equal(weaponShape({ id: 'shortbow', ranged: true }), 'bow');
  assert.equal(weaponShape({ id: 'mace' }), 'hammer');
  assert.equal(weaponShape({ id: 'wolf_bite', name: 'Bite' }), 'claws');
  assert.equal(weaponShape(null), 'none');
});

test('scenes carry looks and held weapons', async () => {
  const engine = new Engine({ ruleset: rulesets.heroic, seed: 1 });
  await loadAdventure(engine, async (f) => JSON.parse(await readFile(new URL(`../examples/adventure/${f}`, import.meta.url))));
  engine.newGame();
  const leader = sceneFromEngine(engine).entities.find((e) => e.leader);
  assert.equal(leader.look.hairStyle, 'spiky');
  assert.equal(leader.weapon, 'sword');
  assert.equal(leader.shield, true);
  // looks survive a save
  const saved = JSON.parse(JSON.stringify(engine.leader.toJSON()));
  assert.equal(saved.look.hairStyle, 'spiky');
});

test('the Creator passes a chosen look into the game', async () => {
  const { Creator } = await import('../src/index.js');
  const c = new Creator(rulesets.heroic);
  const e = c.enemy({ name: 'Ogre', look: { skin: '#8a7a5a', headgear: 'horns', hair: '' } });
  const mod = c.build();
  assert.deepEqual(mod.templates[e.id].look, { skin: '#8a7a5a', headgear: 'horns' });
});

test('post-apocalyptic looks: gear, guns and wasteland creatures', async () => {
  const { resolveLook, guessBody, weaponShape } = await import('../src/render/look.js');
  const raider = resolveLook({ name: 'Raider' });
  assert.equal(raider.hairStyle, 'mohawk');
  assert.deepEqual(raider.gear, ['pads']);
  assert.equal(raider.grime, true);
  assert.equal(resolveLook({ name: 'Scavenger' }).headgear, 'goggles');
  assert.equal(resolveLook({ name: 'Raider', look: { hairStyle: 'short' } }).hairStyle, 'short'); // the designer wins
  assert.deepEqual(resolveLook({ name: 'X', look: { gear: 'vest' } }).gear, ['vest']);
  assert.deepEqual(resolveLook({ name: 'X', look: { gear: ['vest', 'jetpack'] } }).gear, ['vest']);
  assert.equal(resolveLook({ name: 'X', look: { headgear: 'gasmask' } }).headgear, 'gasmask');
  assert.equal(guessBody('Mutant Brute'), 'large');
  assert.equal(guessBody('Radroach'), 'insect');
  assert.equal(guessBody('Giant Ant'), 'insect');
  assert.equal(guessBody('Rad Dog'), 'beast');
  assert.equal(guessBody('Mole Rat'), 'critter');
  assert.equal(weaponShape({ name: '10mm Pistol' }), 'pistol');
  assert.equal(weaponShape({ name: 'Hunting Rifle', ranged: true }), 'rifle');
  assert.equal(weaponShape({ id: 'pipe_rifle' }), 'rifle');
  assert.equal(weaponShape({ name: 'Lead Pipe' }), 'pipe');
  assert.equal(weaponShape({ name: 'Machete' }), 'dagger');
});

test('Character Studio: sliders are clamped, extras filtered, presets and random looks resolve', async () => {
  const { resolveLook, randomLook, LOOK_PRESETS, BODIES, EXTRAS } = await import('../src/render/look.js');
  const l = resolveLook({ name: 'X', look: { height: 9, width: 0.1, head: 'big', limbs: 1.2, extras: ['wings', 'laser'] } });
  assert.equal(l.height, 1.3);
  assert.equal(l.width, 0.75);
  assert.equal(l.head, 1);
  assert.equal(l.limbs, 1.2);
  assert.deepEqual(l.extras, ['wings']);
  assert.equal(resolveLook({ name: 'X', look: { build: 'broad' } }).width, 1.22); // build sets the default width
  for (const [id, p] of Object.entries(LOOK_PRESETS)) {
    const r = resolveLook({ name: p.label, look: p.look });
    assert.equal(r.body, p.look.body, id);
  }
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 50; i++) {
    const body = BODIES[i % BODIES.length];
    const r = resolveLook({ name: 'R', look: randomLook(rand, { body }) });
    assert.equal(r.body, body);
    assert.ok(r.extras.every((x) => EXTRAS.includes(x)));
  }
});

test('every preset draws from every side, in every animation', async () => {
  const { resolveLook, LOOK_PRESETS } = await import('../src/render/look.js');
  const { drawFigure } = await import('../src/render/figure.js');
  // a stand-in 2D context: every method is a no-op, every property can be set
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  for (const p of Object.values(LOOK_PRESETS)) {
    const L = resolveLook({ name: p.label, look: p.look });
    for (const back of [false, true]) for (const facing of [1, -1]) for (const anim of [undefined, 'idle', 'walk', 'attack', 'hit']) {
      const top = drawFigure(ctx, L, 100, 100, { facing, back, anim, time: 0.37, weapon: 'sword', shield: true });
      assert.ok(Number.isFinite(top) && top < 100, `${p.label}: figure top ${top}`);
    }
  }
});

test('Object Studio: shapes are cleaned up and every preset model draws from every angle', async () => {
  const { drawModel, MODEL_PRESETS, normalizeShape, defaultModel, SHAPES } = await import('../src/render/model.js');
  assert.deepEqual(normalizeShape({ type: 'nonsense', w: -4, color: 'red', pattern: 'x' }),
    { type: 'box', x: 0, y: 0, z: 0, w: 1, d: 12, h: 12, turn: 0, color: '#9a8a7a', pattern: 'plain' });
  const calls = { fill: 0 };
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : k === 'fill' ? () => { calls.fill++; } : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  for (const [id, p] of Object.entries(MODEL_PRESETS)) {
    for (const rot of [0, 45, 90, 200, 315]) {
      const before = calls.fill;
      const top = drawModel(ctx, p.model, 100, 100, { rot, time: 0.5, selected: 0 });
      assert.ok(top < 100, `${id}: has height`);
      assert.ok(calls.fill > before, `${id}: draws faces at ${rot}°`);
    }
  }
  for (const type of Object.keys(SHAPES)) drawModel(ctx, [{ type }], 0, 0);
  assert.ok(defaultModel('door').length >= 1);
});

test('object models travel from the Creator to the game and survive a save', async () => {
  const { Creator, Engine, exampleProject } = await import('../src/index.js');
  const { sceneFromEngine } = await import('../src/render/scene.js');
  const c = new Creator(rulesets.heroic, exampleProject(rulesets.heroic));
  const mod = c.build();
  assert.ok(mod.templates.bandit_strongbox.model.length >= 3);
  const e = new Engine({ ruleset: rulesets.heroic, seed: 1 });
  e.loadModule(mod);
  e.newGame();
  const bed = [...e.entities.values()].find((x) => x.template === 'bed');
  assert.ok(bed.model.length >= 3);
  assert.ok(JSON.parse(JSON.stringify(bed.toJSON())).model.length >= 3);
  const scene = sceneFromEngine(e, { fog: false });
  assert.ok(scene.entities.find((x) => x.key === bed.id).model);
});
