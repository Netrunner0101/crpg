// World Studio: custom tiles, themes, height levels and cliffs, decor and light.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, Creator, TILE_PALETTE, TILE_THEMES, customTileDef } from '../src/index.js';
import { sceneFromEngine, sceneFromMapSpec } from '../src/render/scene.js';
import { tileStyle } from '../src/render/iso.js';
import { rulesets } from '../rulesets/index.js';

test('custom tile kinds decide how a tile plays and how it is drawn', () => {
  const wall = customTileDef({ id: 'w', char: 'a', name: 'Wall', kind: 'wall', color: '#5a524a', pattern: 'bricks', height: 1.4 });
  assert.equal(wall.passable, false);
  assert.equal(wall.opaque, true);
  assert.deepEqual(tileStyle({ id: 'w', ...wall }), { kind: 'block', pattern: 'bricks', height: 1.4 });
  const mud = customTileDef({ kind: 'water', color: '#5a4a32' });
  assert.equal(mud.passable, true);
  assert.equal(mud.moveCost, 2);
  const lava = customTileDef({ kind: 'deep', pattern: 'lava' });
  assert.equal(lava.passable, false);
  assert.equal(lava.glow, true);
  assert.equal(customTileDef({ kind: 'nonsense', color: 'red' }).passable, true); // falls back to floor
});

test('tiles get free map characters and unique ids; themes add whole sets', () => {
  const c = new Creator(rulesets.heroic);
  const a = c.tile({ name: 'Floor' }); // the built-in "floor" id is taken
  assert.notEqual(a.id, 'floor');
  assert.ok(!TILE_PALETTE[a.char]);
  const added = c.addTheme('dungeon');
  assert.equal(added.length, TILE_THEMES.dungeon.tiles.length);
  assert.equal(c.addTheme('dungeon').length, 0, 'a theme is added once');
  for (const id of Object.keys(TILE_THEMES)) c.addTheme(id);
  const chars = c.project.tiles.map((t) => t.char);
  assert.equal(new Set(chars).size, chars.length);
  assert.ok(chars.every((ch) => ch.length === 1 && !TILE_PALETTE[ch] && ch !== '>'));
  assert.equal(Object.keys(c.palette()).length, Object.keys(TILE_PALETTE).length + chars.length);
});

function hillGame() {
  const c = new Creator(rulesets.heroic, { name: 'Hills' });
  const lava = c.tile({ name: 'Lava', kind: 'deep', color: '#e0601a', pattern: 'lava' });
  const moss = c.tile({ name: 'Moss', kind: 'floor', color: '#4f6b3a', pattern: 'moss' });
  c.player({ name: 'Ash' });
  c.map({
    name: 'Hill', light: 'night',
    rows: ['#########', `#..${moss.char}${moss.char}...#`, `#.......#`, `#...${lava.char}...#`, '#########'],
    heights: ['000000000', '000300000', '000300000', '000000000', '000000000'],
    decor: [{ x: 1, y: 1, k: 'flowers' }, { x: 99, y: 1, k: 'rocks' }],
    placements: [{ ref: 'ash', x: 2, y: 1 }],
  });
  return c;
}

test('heights, decor and light are built into the map; the engine reads them', () => {
  const c = hillGame();
  assert.deepEqual(c.validate(), []);
  const mod = c.build();
  const map = mod.maps.hill;
  assert.equal(map.light, 'night');
  assert.deepEqual(map.decor, [{ x: 1, y: 1, k: 'flowers' }], 'decor off the map is dropped');
  assert.equal(map.heights[1], '000300000');
  assert.ok(Object.values(mod.tiles).some((t) => t.name === 'Lava' && t.passable === false));
  const e = new Engine({ ruleset: rulesets.heroic, seed: 1 });
  e.loadModule(mod);
  e.newGame();
  assert.equal(e.world.heightAt(3, 1), 3);
  const s = sceneFromEngine(e);
  assert.equal(s.heightAt(3, 2), 3);
  assert.equal(s.light, 'night');
  assert.equal(s.decor.length, 1);
  assert.equal(s.tileAt(4, 3).name, 'Lava');
  const spec = sceneFromMapSpec(c, c.project.maps[0], { palette: c.palette() });
  assert.equal(spec.heightAt(3, 1), 3);
  assert.equal(spec.tileAt(3, 1).name, 'Moss');
});

test('walkers cannot climb cliffs (more than one level); paths go around', () => {
  const c = hillGame();
  const e = new Engine({ ruleset: rulesets.heroic, seed: 1 });
  e.loadModule(c.build());
  e.newGame();
  const hero = e.leader;
  assert.deepEqual([hero.position.x, hero.position.y], [2, 1]);
  assert.equal(e.world.move(hero, 1, 0), false, 'a 3-level cliff blocks');
  const path = e.world.findPath(hero.position, { x: 4, y: 1 }, { mover: hero });
  assert.ok(path, 'there is a way around');
  assert.ok(path.every((p) => e.world.heightAt(p.x, p.y) === 0));
  // one step up is fine
  e.world.map = { ...e.world.map, heights: ['000000000', '000100000', '000000000', '000000000', '000000000'] };
  assert.equal(e.world.move(hero, 1, 0), true);
});

test('resizing a map keeps heights and decor in place', () => {
  const c = hillGame();
  const m = c.project.maps[0];
  c.resizeMap(m.id, 11, 7, { anchor: 'center' });
  assert.equal(m.heights.length, 7);
  assert.equal(m.heights[2][4], '3'); // (3,1) moved by (+1,+1)
  assert.ok(m.decor.some((d) => d.x === 2 && d.y === 2 && d.k === 'flowers'));
});
