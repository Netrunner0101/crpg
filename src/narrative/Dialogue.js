/**
 * Branching dialogue with conditions, skill checks and effects, all as data.
 *
 *   {
 *     id: 'king', start: 'hello',
 *     nodes: {
 *       hello: {
 *         speaker: 'King Aldric',
 *         text: 'Welcome, {self.name}.',
 *         do: [ {type:'setFlag', flag:'met_king'} ],
 *         options: [
 *           { text: 'I seek work.', goto: 'quest' },
 *           { text: '[Persuade] Pay me up front.',
 *             if: "!flags.paid",                       // hide when false
 *             check: { id:'skill', stat:'cha', dc: 12 }, // roll, then branch on outcome
 *             outcomes: { success: 'paid', failure: 'refuse' } },
 *           { text: 'Farewell.', end: true } ] },
 *       quest: { text: '...', next: 'hello' }   // `next` auto-continues
 *     }
 *   }
 *
 * Options may also use `disabledIf` / `showDisabled` to appear greyed out
 * (the classic "[STR 14]" CRPG choice), and `do` to run effects when chosen.
 */
export class DialogueRunner {
  constructor(engine) {
    this.engine = engine;
    this.active = null; // { def, nodeId, ctx }
  }

  start(dialogueId, ctx = {}) {
    const def = this.engine.dialogues.get(dialogueId);
    const self = ctx.self ?? this.engine.leader;
    this.active = { def, nodeId: null, ctx: { ...ctx, self, speaker: ctx.speaker ?? ctx.target } };
    this.engine.events.emit('dialogue:start', { dialogue: def });
    this.goto(def.start ?? Object.keys(def.nodes)[0]);
    return this.view();
  }

  goto(nodeId) {
    const a = this.active;
    if (!a) return null;
    if (nodeId === null || nodeId === undefined || nodeId === 'end') return this.end();
    const node = a.def.nodes[nodeId];
    if (!node) throw new Error(`Dialogue "${a.def.id}" has no node "${nodeId}"`);
    a.nodeId = nodeId;
    this.engine.runEffects(node.do, a.ctx);
    if (!this.active) return null; // an effect ended the dialogue (e.g. started combat)
    this.engine.events.emit('dialogue:node', { dialogue: a.def, node, view: this.view() });
    // pass-through nodes route by condition: { route: [{if:'flags.x', goto:'a'}, {goto:'b'}] }
    if (node.route) {
      const r = node.route.find((x) => x.if === undefined || this.engine.eval(x.if, a.ctx));
      return this.goto(r?.goto);
    }
    return this.view();
  }

  /** What a UI should display right now. */
  view() {
    const a = this.active;
    if (!a) return null;
    const node = a.def.nodes[a.nodeId];
    const options = (node.options ?? []).map((opt, index) => {
      const visible = opt.if === undefined || !!this.engine.eval(opt.if, a.ctx);
      const disabled = opt.disabledIf !== undefined && !!this.engine.eval(opt.disabledIf, a.ctx);
      return { index, text: this.engine.interpolate(opt.text, a.ctx), visible, disabled, option: opt };
    }).filter((o) => o.visible || o.option.showDisabled)
      .map((o) => ({ ...o, disabled: o.disabled || !o.visible }));
    return {
      dialogue: a.def.id,
      node: a.nodeId,
      speaker: this.engine.interpolate(node.speaker ?? a.ctx.speaker?.name ?? '', a.ctx),
      text: this.engine.interpolate(node.text, a.ctx),
      options,
      canContinue: !node.options?.length && !node.end,
      isEnd: !!node.end,
    };
  }

  /** Choose an option by its index (as reported in view().options[i].index). */
  choose(index) {
    const a = this.active;
    if (!a) throw new Error('No active dialogue');
    const node = a.def.nodes[a.nodeId];
    const opt = node.options?.[index];
    if (!opt) throw new Error(`No option ${index}`);
    const v = this.view().options.find((o) => o.index === index);
    if (!v || v.disabled) throw new Error('That option is not available');
    this.engine.events.emit('dialogue:choice', { dialogue: a.def, node, option: opt });
    this.engine.runEffects(opt.do, a.ctx);
    if (!this.active) return null;
    if (opt.check) {
      const { id = 'default', ...raw } = opt.check;
      const params = Object.fromEntries(Object.entries(raw).map(([k, val]) => [k, this.engine.evalParam(val, a.ctx)]));
      const result = this.engine.check(id, { ...a.ctx, ...params });
      a.ctx.check = result;
      this.engine.log(`  ${id} check: ${result.total} → ${result.outcome}`, 'roll');
      const outs = opt.outcomes ?? {};
      const key = this.engine.outcomeKey(outs, result.outcome);
      return this.goto(key ? outs[key] : opt.goto);
    }
    if (opt.end) return this.end();
    return this.goto(opt.goto);
  }

  /** Advance a node without options (uses node.next, or ends). */
  continue() {
    const a = this.active;
    if (!a) return null;
    const node = a.def.nodes[a.nodeId];
    return this.goto(node.next ?? null);
  }

  end() {
    const a = this.active;
    this.active = null;
    if (a) this.engine.events.emit('dialogue:end', { dialogue: a.def });
    return null;
  }
}
