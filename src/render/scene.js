/**
 * A *scene* is everything a renderer needs to draw one frame, as plain data.
 * Renderers (ASCII or isometric) never touch the engine directly, so the same
 * renderer draws a game in progress and a map being made in the Creator.
 *
 *   {
 *     mapId, width, height,
 *     tileAt(x, y) → { id, passable, opaque, color, glyph, moveCost } | null,
 *     entities: [{ key, x, y, glyph, color, name, kind: 'party'|'ally'|'enemy'|'npc'|'object',
 *                  hp (0..1, optional), active, target, leader,
 *                  look, template, tags, weapon: 'sword'|'bow'|…, shield }],
 *     overlays: [{ kind: 'exit'|'zone'|'start'|'area', x, y, w, h, label }],
 *     focus: { x, y } | null,          // camera follows this
 *     eyes: [{ x, y }] | null,         // fog of war: who sees (null = no fog)
 *     path: [{ x, y }] | null,         // a planned route to preview
 *     heightAt(x, y) → 0-9,            // raised ground (optional)
 *     decor: [{ x, y, k }],            // grass, flowers, stones... (optional)
 *     light: 'night' | null,           // lighting preset (optional)
 *   }
 */
import { vitality } from '../ui/Sheet.js';
import { weaponShape } from './look.js';
import { heightIn } from '../world/terrain.js';

export function entityKind(engine, e) {
  if (engine.state.party.includes(e.id)) return 'party';
  if (e.faction === 'enemy') return 'enemy';
  if (e.tags?.has?.('object')) return 'object';
  if (e.faction === (engine.ruleset.playerFaction ?? 'party')) return 'ally';
  return 'npc';
}

function withId(id, def) { return def ? { id, ...def } : null; }

/** Build a scene from a running engine. `targets` are entities to mark (e.g. valid targets of the chosen action). */
export function sceneFromEngine(engine, { targets = [], path = null, fog = true } = {}) {
  const w = engine.world;
  if (!w.map) return null;
  const combat = engine.combat;
  const actor = combat?.current;
  const entities = [];
  for (const e of w.entitiesOnMap()) {
    if (e.isDefeated) continue;
    const kind = entityKind(engine, e);
    entities.push({
      key: e.id, x: e.position.x, y: e.position.y, glyph: e.glyph, color: e.color, name: e.name, kind,
      hp: combat && combat.combatants.includes(e) ? vitality(engine, e) : null,
      active: e === actor, target: targets.includes(e), leader: e === engine.leader,
      sprite: e.sprite ?? null,
      look: e.look ?? null, model: e.model ?? null, template: e.template, tags: [...(e.tags ?? [])],
      weapon: weaponShape(withId(e.equipment?.weapon, e.equipped?.('weapon'))), shield: !!e.equipment?.shield,
    });
  }
  const overlays = [];
  for (const t of w.triggers ?? []) {
    if (t.on === 'enter' && t.at && (t.do ?? []).some((fx) => fx.type === 'teleport')) overlays.push({ kind: 'exit', x: t.at[0], y: t.at[1], w: 1, h: 1 });
  }
  const party = engine.party.filter((p) => p.position && !p.isDefeated && p.position.map === w.map.id);
  const focus = (actor && !engine.state.party.includes(actor.id) ? null : actor?.position) ?? engine.leader?.position ?? null;
  return {
    mapId: w.map.id, name: w.map.name ?? w.map.id,
    width: w.width, height: w.height,
    tileAt: (x, y) => w.tileAt(x, y),
    entities, overlays,
    focus: focus ? { x: focus.x, y: focus.y } : null,
    eyes: fog && w.map.fog !== false ? party.map((p) => ({ x: p.position.x, y: p.position.y })) : null,
    sightRadius: w.map.sight ?? 9,
    path,
    heightAt: (x, y) => heightIn(w.map.heights, x, y),
    decor: w.map.decor ?? [],
    light: w.map.light ?? null,
  };
}

/**
 * Build a scene from a Creator map spec, for the map painter. Needs the
 * Creator (to look up what each placement is) and the tile palette.
 */
export function sceneFromMapSpec(creator, m, { palette, objectKinds = {}, highlight = null } = {}) {
  const rows = creator.normalizeRows(m);
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const tiles = {};
  for (const [ch, t] of Object.entries(palette)) tiles[ch] = t;
  const entities = [];
  for (const pl of m.placements ?? []) {
    const hit = creator.find(pl.ref);
    if (!hit) continue;
    const { list, spec } = hit;
    let kind = 'npc'; let glyph = spec.glyph || spec.name?.[0] || '?'; let color = spec.color;
    if (list === 'characters') kind = spec.role === 'player' ? 'start' : spec.role === 'companion' ? 'ally' : 'npc';
    else if (list === 'enemies') { kind = 'enemy'; glyph = spec.glyph || spec.name?.[0]?.toLowerCase() || 'e'; color ||= '#e74c3c'; }
    else if (list === 'objects') { kind = 'object'; glyph = spec.glyph || objectKinds[spec.kind]?.glyph || 'o'; color ||= objectKinds[spec.kind]?.color; }
    const w = spec.weapon ? creator.find(spec.weapon)?.spec : null;
    entities.push({ key: `${pl.ref}@${pl.x},${pl.y}`, ref: pl.ref, x: pl.x, y: pl.y, glyph, color: color || '#f5cba7', name: spec.name, kind,
      target: highlight === pl.ref, look: spec.look ?? null, model: list === 'objects' && spec.model?.length ? spec.model : null, template: spec.id, tags: String(spec.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
      weapon: w ? weaponShape({ id: w.id, name: w.name, ranged: w.kind === 'ranged', kind: w.kind }) : 'none' });
  }
  const overlays = [
    ...(m.exits ?? []).map((ex) => ({ kind: 'exit', x: ex.x, y: ex.y, w: 1, h: 1 })),
    ...(m.encounters ?? []).map((enc) => ({ kind: 'zone', x: enc.x, y: enc.y, w: enc.w, h: enc.h, label: `ambush ${enc.chance ?? 10}%` })),
    ...(m.areas ?? []).map((a) => ({ kind: 'area', x: a.x, y: a.y, w: a.w, h: a.h, label: a.name || a.id })),
  ];
  return {
    mapId: `creator:${m.id}`, name: m.name, width, height,
    tileAt: (x, y) => {
      const ch = rows[y]?.[x];
      if (ch === undefined) return null;
      return tiles[ch] ?? tiles['.'];
    },
    entities, overlays, focus: null, eyes: null, path: null,
    heightAt: (x, y) => heightIn(m.heights, x, y),
    decor: m.decor ?? [],
    light: m.light && m.light !== 'day' ? m.light : null,
  };
}
