/**
 * Ruleset-driven character summary for front-ends. A ruleset describes what
 * to show in `ui`:
 *   ui: { bars: [{ label:'HP', value:'self.hp', max:'self.hp_max', invert?:true }],
 *         stats: [{ label:'AC', value:'self.ac', if?: expr }],
 *         hurt: 'self.hp <= self.hp_max / 3' }
 * Without `ui`, every resource is shown as a bar.
 */
export function sheet(engine, entity) {
  const ui = engine.ruleset.ui ?? {};
  const ctx = { self: entity };
  const ok = (row) => row.if === undefined || engine.eval(row.if, ctx);
  const bars = ui.bars
    ? ui.bars.filter(ok).map((b) => ({ label: b.label, value: Number(engine.eval(b.value, ctx)), max: Number(engine.eval(b.max, ctx)), invert: !!b.invert }))
    : Object.keys(engine.ruleset.resources ?? {}).map((k) => ({ label: k, value: entity.resources[k], max: entity.resourceMax(k), invert: false }));
  const stats = (ui.stats ?? []).filter(ok).map((s) => ({ label: s.label, value: engine.eval(s.value, ctx) }));
  return { bars, stats, conditions: entity.conditions.map((c) => c.id) };
}

/** 0..1 "how healthy" for a health bar under any ruleset. */
export function vitality(engine, entity) {
  const b = sheet(engine, entity).bars[0];
  if (!b || !b.max) return entity.isDefeated ? 0 : 1;
  const frac = Math.max(0, Math.min(1, b.value / b.max));
  return b.invert ? 1 - frac : frac;
}
