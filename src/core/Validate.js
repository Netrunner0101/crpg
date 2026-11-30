import { compile } from './Expression.js';

/**
 * Check loaded content for mistakes before you play: unknown effect types,
 * missing items or actions, dialogue links to nodes that don't exist,
 * expressions that don't parse...
 *
 * Returns an array of human-readable problems (empty = all good).
 *   const problems = validateModule(engine);
 */
export function validateModule(engine) {
  const problems = [];
  const where = [];
  const err = (msg) => problems.push(`${where.join(' > ')}: ${msg}`);
  const at = (label, fn) => { where.push(label); try { fn(); } finally { where.pop(); } };

  const expr = (e, label = 'expression') => {
    if (typeof e !== 'string') return;
    try { compile(e); } catch (x) { err(`${label} does not parse: ${x.message}`); }
  };

  // entity ids that maps will spawn can be referenced by startCombat etc.
  const spawnIds = new Set(['target']);
  for (const m of engine.maps.all()) {
    for (const s of m.spawns ?? []) if (s.id) spawnIds.add(s.id);
    for (const e of Object.values(m.legend ?? {})) if (e?.spawn?.id) spawnIds.add(e.spawn.id);
  }

  const effects = (list) => {
    for (const [i, fx] of [].concat(list ?? []).entries()) {
      at(`effect[${i}]:${fx?.type}`, () => {
        if (!fx || !engine.effects.has(fx.type)) return err(`unknown effect type "${fx?.type}"`);
        for (const k of ['amount', 'if', 'cond', 'chance', 'duration', 'qty', 'value']) expr(fx[k], k);
        if (fx.item && !engine.items.has(fx.item)) err(`unknown item "${fx.item}"`);
        if (fx.condition && !engine.conditions.has(fx.condition)) err(`unknown condition "${fx.condition}"`);
        if (fx.dialogue && !engine.dialogues.has(fx.dialogue)) err(`unknown dialogue "${fx.dialogue}"`);
        if (fx.quest && !engine.quests.has(fx.quest)) err(`unknown quest "${fx.quest}"`);
        if (fx.map && !engine.maps.has(fx.map)) err(`unknown map "${fx.map}"`);
        for (const t of [].concat(fx.enemies ?? [])) {
          const id = typeof t === 'string' ? t : t.template;
          if (!engine.templates.has(id) && !spawnIds.has(id)) err(`unknown template or entity "${id}"`);
        }
        effects(fx.then); effects(fx.else); effects(fx.do); effects(fx.onVictory); effects(fx.onDefeat); effects(fx.onComplete);
        if (fx.type === 'check' && !engine.checks.has(fx.check ?? 'default')) err(`unknown check "${fx.check}"`);
        for (const row of fx.table ?? []) effects(row.do);
        for (const v of Object.values(fx.on ?? fx.outcomes ?? {})) if (Array.isArray(v)) effects(v);
      });
    }
  };

  for (const a of engine.actions.all()) at(`action:${a.id}`, () => {
    expr(a.requires, 'requires'); expr(a.range, 'range');
    if (a.check) {
      const id = a.check.id ?? engine.ruleset.defaultCheck ?? 'default';
      if (!engine.checks.has(id)) err(`unknown check "${id}"`);
    }
    for (const v of Object.values(a.on ?? {})) effects(v);
    effects(a.effects);
  });

  for (const it of engine.items.all()) at(`item:${it.id}`, () => {
    for (const act of it.actions ?? []) if (!engine.actions.has(act)) err(`grants unknown action "${act}"`);
    for (const m of Object.values(it.modifiers ?? {})) expr(m, 'modifier');
    effects(it.use);
  });

  for (const c of engine.conditions.all()) at(`condition:${c.id}`, () => {
    effects(c.onApply); effects(c.onRemove); effects(c.onTurnStart); effects(c.onTurnEnd);
  });

  for (const t of engine.templates.all()) at(`template:${t.id}`, () => {
    for (const p of [].concat(t.extends ?? [])) if (!engine.templates.has(p)) err(`extends unknown template "${p}"`);
    for (const act of t.actions ?? []) if (!engine.actions.has(act)) err(`unknown action "${act}"`);
    for (const it of t.items ?? []) { const id = typeof it === 'string' ? it : it.id; if (!engine.items.has(id)) err(`unknown item "${id}"`); }
    for (const it of Object.values(t.equipment ?? {})) if (it && !engine.items.has(it)) err(`unknown item "${it}"`);
    if (t.dialogue && !engine.dialogues.has(t.dialogue)) err(`unknown dialogue "${t.dialogue}"`);
    effects(t.rewards);
  });

  for (const d of engine.dialogues.all()) at(`dialogue:${d.id}`, () => {
    const nodes = d.nodes ?? {};
    const link = (id) => { if (id && id !== 'end' && !nodes[id]) err(`links to missing node "${id}"`); };
    link(d.start);
    for (const [nid, n] of Object.entries(nodes)) at(`node:${nid}`, () => {
      effects(n.do); link(n.next);
      for (const r of n.route ?? []) { expr(r.if, 'route.if'); link(r.goto); }
      for (const o of n.options ?? []) {
        expr(o.if, 'option.if'); expr(o.disabledIf, 'option.disabledIf'); effects(o.do); link(o.goto);
        if (o.check && !engine.checks.has(o.check.id ?? 'default')) err(`option uses unknown check "${o.check.id ?? 'default'}"`);
        for (const g of Object.values(o.outcomes ?? {})) link(g);
      }
    });
  });

  for (const m of engine.maps.all()) at(`map:${m.id}`, () => {
    for (const row of m.layout ?? []) for (const ch of row) {
      const e = m.legend?.[ch];
      const tile = typeof e === 'string' ? e : e?.tile;
      if (tile && !engine.tiles.has(tile)) err(`legend "${ch}" uses unknown tile "${tile}"`);
      const spawn = e?.spawn && (typeof e.spawn === 'string' ? e.spawn : e.spawn.template);
      if (spawn && !engine.templates.has(spawn)) err(`legend "${ch}" spawns unknown template "${spawn}"`);
    }
    for (const [ch, e] of Object.entries(m.legend ?? {})) {
      for (const t of [].concat(e?.trigger ?? [])) at(`legend "${ch}" trigger`, () => { expr(t.if, 'if'); effects(t.do); });
    }
    for (const [i, t] of (m.triggers ?? []).entries()) at(`trigger[${t.id ?? i}]`, () => { expr(t.if, 'if'); effects(t.do); });
    effects(m.onEnter);
  });

  const OBJECTIVES = ['defeat', 'collect', 'talk', 'use', 'reach', 'flag', 'expr'];
  for (const q of engine.quests.all()) at(`quest:${q.id}`, () => {
    const stages = q.stages ?? {};
    for (const [sid, s] of Object.entries(stages)) at(`stage:${sid}`, () => {
      effects(s.do);
      if (s.next && !stages[s.next]) err(`next stage "${s.next}" does not exist`);
      for (const b of s.branches ?? []) { expr(b.if, 'branch.if'); if (!stages[b.to]) err(`branch goes to missing stage "${b.to}"`); }
      for (const [i, ob] of (s.objectives ?? []).entries()) at(`objective[${i}]:${ob?.type}`, () => {
        if (!OBJECTIVES.includes(ob?.type)) return err(`unknown objective type "${ob?.type}"`);
        if (['defeat', 'talk', 'use'].includes(ob.type) && !engine.templates.has(ob.ref) && !spawnIds.has(ob.ref)) err(`unknown template or entity "${ob.ref}"`);
        if (ob.type === 'collect' && !engine.items.has(ob.ref)) err(`unknown item "${ob.ref}"`);
        if (ob.type === 'reach') {
          if (!engine.maps.has(ob.map)) err(`unknown map "${ob.map}"`);
          else if (typeof ob.area === 'string' && !engine.maps.get(ob.map).areas?.[ob.area]) err(`map "${ob.map}" has no area "${ob.area}"`);
        }
        if (ob.type === 'flag' && !ob.flag) err('needs a flag name');
        expr(ob.if, 'objective.if');
      });
    });
  });

  for (const b of engine.story?.beats ?? []) at(`story:${b.id}`, () => {
    const w = b.when ?? {};
    if (w.quest && !engine.quests.has(w.quest)) err(`unknown quest "${w.quest}"`);
    if (w.event === 'questStage' && w.quest && engine.quests.has(w.quest) && !engine.quests.get(w.quest).stages?.[w.stage]) err(`quest "${w.quest}" has no stage "${w.stage}"`);
    if (w.map && !engine.maps.has(w.map)) err(`unknown map "${w.map}"`);
    expr(b.if, 'if');
    effects(b.do);
  });

  return problems;
}
