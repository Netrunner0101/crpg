/**
 * World: grid maps, movement, triggers and pathfinding.
 *
 * A map is plain data:
 *
 *   {
 *     id: 'village', name: 'Oakvale',
 *     layout: [
 *       '##########',
 *       '#@...K...#',
 *       '##########' ],
 *     legend: {
 *       '#': 'wall', '.': 'floor',
 *       '@': { tile: 'floor', start: true },
 *       'K': { tile: 'floor', spawn: { template: 'king', id: 'king' } } },
 *     triggers: [   // legend entries may also carry a `trigger` placed on that character
 *       { on: 'enter', area: {x:5, y:1, w:1, h:1}, once: true, do: [ {type:'log', text:'A cold wind...'} ] } ],
 *     onEnter: [ ...effects ]
 *   }
 *
 * Tile types live in `engine.tiles` (floor, wall, water, door, ... define your own).
 * A tile can carry: passable, opaque, moveCost, glyph, color, sprite, onEnter:[effects].
 *
 * Trigger `on` kinds fired by the world: enter, exit, step, interact, bump.
 * Plugins can fire their own with `world.fire('myKind', entity, x, y)`.
 */
import { heightIn } from './terrain.js';
export class World {
  constructor(engine) {
    this.engine = engine;
    this.map = null; // map definition
    this.grid = null; // tile ids [y][x]
    this.state = { mapId: null, fired: {}, spawned: {}, tileOverrides: {} };
  }

  // ------------------------------------------------------------ maps

  /** Enter a map, optionally at x,y (otherwise at the legend's start tile). */
  enter(mapId, x, y) {
    const engine = this.engine;
    const def = engine.maps.get(mapId);
    this.map = def;
    this.state.mapId = mapId;
    this.buildGrid(def);

    let start = null;
    if (!this.state.spawned[mapId]) {
      this.state.spawned[mapId] = true;
      for (const s of this.spawnList(def)) {
        const e = engine.createEntity(s.template, { id: s.id, ...(s.overrides ?? {}) });
        this.place(e, s.x, s.y);
      }
    }
    for (const [cy, row] of def.layout.entries()) {
      for (const [cx, ch] of [...row].entries()) {
        const entry = def.legend?.[ch];
        if (entry && typeof entry === 'object' && entry.start) start = { x: cx, y: cy };
      }
    }
    const at = x !== undefined ? { x, y } : start ?? { x: 0, y: 0 };

    // place the party: leader on the spot, followers nearby
    const party = engine.party;
    party.forEach((p, i) => {
      const spot = i === 0 ? at : this.freeSpotNear(at, 3, p) ?? at;
      this.place(p, spot.x, spot.y);
    });

    engine.events.emit('map:enter', { map: def });
    engine.runEffects(def.onEnter, { self: engine.leader });
    return def;
  }

  buildGrid(def) {
    this.width = Math.max(...def.layout.map((r) => r.length));
    this.height = def.layout.length;
    this.grid = def.layout.map((row) => {
      const cells = [];
      for (let x = 0; x < this.width; x++) {
        const entry = def.legend?.[row[x] ?? ' '] ?? (row[x] === ' ' || row[x] === undefined ? 'void' : 'floor');
        cells.push(typeof entry === 'string' ? entry : entry.tile ?? 'floor');
      }
      return cells;
    });
    // triggers attached to legend characters: { tile:'stairs', trigger:{ on:'enter', do:[...] } }
    this.triggers = [...(def.triggers ?? [])];
    def.layout.forEach((row, y) => [...row].forEach((ch, x) => {
      const entry = def.legend?.[ch];
      for (const t of [].concat(entry?.trigger ?? [])) {
        this.triggers.push({ ...t, id: `${t.id ?? ch}@${x},${y}`, at: [x, y] });
      }
    }));
    for (const [key, tile] of Object.entries(this.state.tileOverrides[def.id] ?? {})) {
      const [x, y] = key.split(',').map(Number);
      this.grid[y][x] = tile;
    }
  }

  spawnList(def) {
    const out = [...(def.spawns ?? [])];
    def.layout.forEach((row, y) => [...row].forEach((ch, x) => {
      const entry = def.legend?.[ch];
      if (entry && typeof entry === 'object' && entry.spawn) {
        const s = typeof entry.spawn === 'string' ? { template: entry.spawn } : entry.spawn;
        out.push({ ...s, x, y, id: s.id });
      }
    }));
    return out;
  }

  // ------------------------------------------------------------ queries

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  tileAt(x, y) {
    if (!this.inBounds(x, y)) return null;
    const id = this.grid[y][x];
    if (id === 'void') return { id: 'void', passable: false };
    return { id, ...this.engine.tiles.get(id) };
  }

  setTile(x, y, tileId) {
    this.grid[y][x] = tileId;
    (this.state.tileOverrides[this.map.id] ??= {})[`${x},${y}`] = tileId;
    this.engine.events.emit('map:tile', { x, y, tile: tileId });
  }

  /** Entities on the current map (optionally at x,y). */
  entitiesOnMap(x, y) {
    const id = this.map?.id;
    const out = [];
    for (const e of this.engine.entities.values()) {
      if (e.position?.map !== id) continue;
      if (x !== undefined && (e.position.x !== x || e.position.y !== y)) continue;
      out.push(e);
    }
    return out;
  }

  /** Does `other` block `mover`? Allies can pass through each other; the defeated never block. */
  blocks(mover, other) {
    if (other === mover || other.isDefeated) return false;
    if (other.tags.has('noblock')) return false;
    return !mover || other.faction !== mover.faction;
  }

  isPassable(x, y, mover = null) {
    const t = this.tileAt(x, y);
    if (!t || !t.passable) return false;
    if (t.passableIf && !this.engine.eval(t.passableIf, { self: mover })) return false;
    return !this.entitiesOnMap(x, y).some((o) => this.blocks(mover, o));
  }

  moveCost(x, y) {
    return this.tileAt(x, y)?.moveCost ?? 1;
  }

  /** Ground height at (x, y): 0-9 from the map's optional `heights` rows. */
  heightAt(x, y) {
    return heightIn(this.map?.heights, x, y);
  }

  /** Can someone step from one tile to the next? Not up or down a cliff (more than `map.climb` levels, default 1). */
  canStep(from, to) {
    if (!this.map?.heights) return true;
    return Math.abs(this.heightAt(to.x, to.y) - this.heightAt(from.x, from.y)) <= (this.map.climb ?? 1);
  }

  /** Grid distance, using the ruleset's metric (chebyshev by default, so diagonals cost 1). */
  distance(a, b) {
    const dx = Math.abs(a.x - b.x);
    const dy = Math.abs(a.y - b.y);
    switch (this.engine.ruleset.distance ?? 'chebyshev') {
      case 'manhattan': return dx + dy;
      case 'euclidean': return Math.round(Math.hypot(dx, dy));
      case 'alternating': // every second diagonal step costs 2 return Math.max(dx, dy) + Math.floor(Math.min(dx, dy) / 2);
      default: return Math.max(dx, dy);
    }
  }

  /** Bresenham line of sight; opaque tiles block. */
  lineOfSight(a, b) {
    let x0 = a.x; let y0 = a.y;
    const dx = Math.abs(b.x - x0); const dy = -Math.abs(b.y - y0);
    const sx = x0 < b.x ? 1 : -1; const sy = y0 < b.y ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (x0 === b.x && y0 === b.y) return true;
      if (!(x0 === a.x && y0 === a.y) && this.tileAt(x0, y0)?.opaque) return false;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  freeSpotNear(pos, radius = 2, mover = null) {
    for (let r = 1; r <= radius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const x = pos.x + dx; const y = pos.y + dy;
          if (this.isPassable(x, y, mover) && this.entitiesOnMap(x, y).length === 0) return { x, y };
        }
      }
    }
    return null;
  }

  /**
   * A* pathfinding. Returns [{x,y}, ...] excluding the start, or null.
   * With `adjacent: true` it stops next to the goal, which suits walking up to an enemy.
   */
  findPath(from, to, { mover = null, adjacent = false, maxCost = Infinity } = {}) {
    const key = (x, y) => `${x},${y}`;
    const diagonal = (this.engine.ruleset.distance ?? 'chebyshev') !== 'manhattan';
    const dirs = diagonal
      ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
      : [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const done = (x, y) => (adjacent ? this.distance({ x, y }, to) <= 1 : x === to.x && y === to.y);
    const open = [{ x: from.x, y: from.y, g: 0, f: 0 }];
    const came = new Map();
    const g = new Map([[key(from.x, from.y), 0]]);
    while (open.length) {
      open.sort((a, b) => a.f - b.f);
      const cur = open.shift();
      if (done(cur.x, cur.y)) {
        const path = [];
        let k = key(cur.x, cur.y);
        while (came.has(k)) {
          const [x, y] = k.split(',').map(Number);
          path.unshift({ x, y });
          k = came.get(k);
        }
        return path;
      }
      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx; const ny = cur.y + dy;
        if (!this.isPassable(nx, ny, mover) && !(nx === to.x && ny === to.y && !adjacent)) continue;
        if (!this.canStep(cur, { x: nx, y: ny })) continue;
        const ng = cur.g + this.moveCost(nx, ny);
        if (ng > maxCost) continue;
        const k = key(nx, ny);
        if (ng < (g.get(k) ?? Infinity)) {
          g.set(k, ng);
          came.set(k, key(cur.x, cur.y));
          open.push({ x: nx, y: ny, g: ng, f: ng + this.distance({ x: nx, y: ny }, to) });
        }
      }
    }
    return null;
  }

  // ------------------------------------------------------------ movement

  place(entity, x, y) {
    entity.position = { map: this.map.id, x, y };
  }

  remove(entity) {
    entity.position = null;
  }

  /**
   * Try to move an entity by (dx, dy). Fires bump/exit/enter/step triggers.
   * Returns true when the entity moved.
   */
  move(entity, dx, dy) {
    const { x, y } = entity.position;
    const nx = x + dx; const ny = y + dy;
    if (this.inBounds(nx, ny) && !this.canStep({ x, y }, { x: nx, y: ny })) {
      this.engine.events.emit('move:blocked', { entity, x: nx, y: ny, cliff: true });
      return false;
    }
    if (!this.isPassable(nx, ny, entity)) {
      const blocker = this.entitiesOnMap(nx, ny).find((o) => this.blocks(entity, o));
      this.engine.events.emit('move:blocked', { entity, x: nx, y: ny, blocker });
      const bumped = this.fire('bump', entity, nx, ny, { blocker });
      // walking into an NPC talks to it, like most tile-based RPGs
      if (!bumped && blocker && entity.controller === 'player' && !this.engine.combat) this.interact(entity, nx, ny);
      return false;
    }
    const payload = this.engine.events.emit('move:before', { entity, from: { x, y }, to: { x: nx, y: ny }, cancel: false });
    if (payload.cancel) return false;
    this.fire('exit', entity, x, y, { to: { x: nx, y: ny } });
    entity.position = { map: this.map.id, x: nx, y: ny };
    this.engine.state.time += 1;
    this.engine.events.emit('move', { entity, from: { x, y }, to: { x: nx, y: ny } });
    const tile = this.tileAt(nx, ny);
    if (tile.onEnter) this.engine.runEffects(tile.onEnter, { self: entity, target: entity, x: nx, y: ny });
    this.fire('enter', entity, nx, ny, { from: { x, y } });
    this.fire('step', entity, nx, ny);
    return true;
  }

  /** Move the party leader; followers trail behind like a snake. */
  moveParty(dx, dy) {
    const party = this.engine.party.filter((p) => p.position && !p.isDefeated);
    if (!party.length || this.engine.combat || this.engine.dialogue.active) return false;
    const trail = party.map((p) => ({ ...p.position }));
    if (!this.move(party[0], dx, dy)) return false;
    if (party[0].position.map !== trail[0].map) return true; // a trigger moved us to another map
    for (let i = 1; i < party.length; i++) party[i].position = { ...trail[i - 1] };
    this.checkAggro(party[0]);
    return true;
  }

  /**
   * Enemies with `aggro: N` notice the party within N tiles (with line of
   * sight) and start a fight, pulling in their friends nearby.
   */
  checkAggro(leader) {
    if (this.engine.combat || this.engine.dialogue.active || !leader?.position) return;
    for (const e of this.entitiesOnMap()) {
      if (!e.aggro || e.isDefeated || e.faction !== 'enemy') continue;
      const d = this.distance(e.position, leader.position);
      if (d <= e.aggro && this.lineOfSight(e.position, leader.position)) {
        this.engine.log(`${e.name} spots you!`, 'combat');
        this.engine.startCombat({ enemies: [e], nearby: Math.max(3, e.aggro) });
        return;
      }
    }
  }

  /** Interact with whatever is at x,y: an NPC with dialogue, a chest, a lever... */
  interact(entity, x, y) {
    const target = this.entitiesOnMap(x, y).find((o) => o !== entity && !o.isDefeated);
    this.engine.events.emit('interact', { entity, target, x, y });
    let handled = this.fire('interact', entity, x, y, { target });
    if (target?.interact && !this.engine.combat) {
      this.engine.runEffects(target.interact, { self: entity, target, x, y });
      handled = true;
    }
    if (target?.dialogue && !this.engine.dialogue.active && !this.engine.combat) {
      this.engine.dialogue.start(target.dialogue, { self: entity, target, speaker: target });
      handled = true;
    }
    return handled;
  }

  // ------------------------------------------------------------ triggers

  triggerMatches(trig, kind, entity, x, y, extra) {
    if ((trig.on ?? 'enter') !== kind) return false;
    const who = trig.who ?? 'party';
    if (who === 'party' && entity.controller !== 'player') return false;
    if (who !== 'party' && who !== 'any' && entity.id !== who) return false;
    if (trig.at) {
      if (trig.at[0] !== x || trig.at[1] !== y) return false;
    } else if (trig.area) {
      const a = trig.area;
      if (x < a.x || y < a.y || x >= a.x + (a.w ?? 1) || y >= a.y + (a.h ?? 1)) return false;
    } else if (trig.entity) {
      if (extra.target?.id !== trig.entity && extra.blocker?.id !== trig.entity) return false;
    }
    return true;
  }

  /** Fire all matching triggers of `kind` at x,y. Returns true if any ran. */
  fire(kind, entity, x, y, extra = {}) {
    if (!this.map) return false;
    const fired = (this.state.fired[this.map.id] ??= {});
    let any = false;
    (this.triggers ?? []).forEach((trig, i) => {
      const tid = trig.id ?? `t${i}`;
      if (trig.once && fired[tid]) return;
      if (!this.triggerMatches(trig, kind, entity, x, y, extra)) return;
      const ctx = { self: entity, target: extra.target ?? extra.blocker ?? entity, x, y, trigger: trig };
      if (trig.if !== undefined && !this.engine.eval(trig.if, ctx)) return;
      if (trig.chance !== undefined && this.engine.rng.next() * 100 >= Number(this.engine.eval(trig.chance, ctx))) return;
      fired[tid] = (fired[tid] ?? 0) + 1;
      any = true;
      this.engine.events.emit('trigger', { trigger: trig, kind, entity });
      this.engine.runEffects(trig.do, ctx);
    });
    return any;
  }

  // ------------------------------------------------------------ save/load

  toJSON() {
    return structuredClone(this.state);
  }

  fromJSON(data) {
    this.state = structuredClone(data);
    if (data.mapId) {
      this.map = this.engine.maps.get(data.mapId);
      this.buildGrid(this.map);
    } else {
      this.map = null;
    }
  }
}
