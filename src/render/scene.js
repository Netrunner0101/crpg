/**
 * A *scene* is everything a renderer needs to draw one frame, as plain data.
 * Renderers (ASCII or isometric) never touch the engine directly, so the same
 * renderer draws a game in progress and a map being made in the Creator.
 *
 *   {
 *     mapId, width, height,
 *     tileAt(x, y) → { id, passable, opaque, color, glyph, moveCost } | null,
 *     entities: [{ key, x, y, glyph, color, name, kind: 'party'|'ally'|'enemy'|'npc'|'object',
 *                  hp (0..1, optional), active, target, leader }],
 *     overlays: [{ kind: 'exit'|'zone'|'start'|'area', x, y, w, h, label }],
 *     focus: { x, y } | null,          // camera follows this
 *     eyes: [{ x, y }] | null,         // fog of war: who sees (null = no fog)
 *     path: [{ x, y }] | null,         // a planned route to preview
 *   }
 */
import { vitality } from '../ui/Sheet.js';

export function entityKind(engine, e) {
  if (engine.state.party.includes(e.id)) return 'party';
  if (e.faction === 'enemy') return 'enemy';
  if (e.tags?.has?.('object')) return 'object';
  if (e.faction === (engine.ruleset.playerFaction ?? 'party')) return 'ally';
  return 'npc';
}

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
  };
}
