/**
 * Story: quest objectives, branching stages and story beats, all as data.
 *
 * A quest stage can list **objectives**. When every required objective is
 * met, the quest moves on by itself: to the first **branch** whose `if` is
 * true, else to `next`, else to the following stage.
 *
 *   "stages": {
 *     "find":  { "text": "Find the stolen idol.",
 *                "objectives": [
 *                  { "type": "defeat",  "ref": "bandit", "qty": 3 },        // templates or entity ids
 *                  { "type": "collect", "ref": "idol" },                    // items the party carries
 *                  { "type": "talk",    "ref": "mayor" },                   // talk to / bump into
 *                  { "type": "use",     "ref": "altar" },                   // interact with an object
 *                  { "type": "reach",   "map": "camp", "area": "well" },    // an area of a map (map.areas)
 *                  { "type": "flag",    "flag": "spared_chief" },           // a story flag is set
 *                  { "type": "expr",    "if": "party.length >= 2", "text": "Find a companion" }
 *                ],
 *                "branches": [ { "if": "flags.spared_chief", "to": "peace" } ],
 *                "next": "war" },
 *     "peace": { "text": "...", "complete": true, "do": [ ...reward ] }
 *   }
 *
 * Objectives can be `optional` (shown, not required) and carry their own `text`.
 *
 * **Story beats** are moments of the story that fire once when their moment
 * comes: the opening, a new chapter, an ending.
 *
 *   "story": { "beats": [
 *     { "id": "intro", "when": { "event": "start" }, "title": "Prologue", "text": "..." },
 *     { "id": "ch2", "when": { "event": "questDone", "quest": "idol" }, "title": "Chapter 2", "do": [...] },
 *     { "id": "end", "when": { "event": "questDone", "quest": "finale" }, "ending": true, "text": "..." } ] }
 *
 * `when.event`: start | questStarted | questDone | questFailed | questStage (quest, stage) |
 * enterMap (map) | flag (flag). An extra `if` expression may narrow it.
 * Events: `story:beat` { beat }, `story:end` { beat }, `quest:objective` { quest, index }.
 */
export class Story {
  constructor(engine) {
    this.engine = engine;
    this.beats = [];
    this.busy = false;
    this.again = false;
    const ev = engine.events;
    const recheck = () => this.check();
    ev.on('game:start', () => { this.state.started = true; this.check(); }, { priority: 10 });
    for (const name of ['game:loaded', 'map:enter', 'move', 'quest:stage', 'effects:after',
      'inventory:change', 'dialogue:end', 'combat:end', 'party:join']) ev.on(name, recheck);
    ev.on('entity:defeated', ({ entity }) => this.count('defeat', entity));
    ev.on('interact', ({ target }) => { if (target) { this.count('talk', target); this.count('use', target); } });
    ev.on('dialogue:start', () => { const t = engine.dialogue.active?.ctx?.target; if (t) this.count('talk', t); });
  }

  /** Add the `story` block of a content module. */
  load(story = {}) {
    for (const b of story.beats ?? []) {
      this.beats = this.beats.filter((x) => x.id !== b.id);
      this.beats.push(b);
    }
  }

  get state() {
    return (this.engine.state.story ??= { started: false, fired: {}, ended: null });
  }

  /** Quests in progress: [ [id, def, questState] ]. */
  active() {
    const out = [];
    for (const [id, q] of Object.entries(this.engine.state.quests)) {
      if (q.done || q.failed || !this.engine.quests.has(id)) continue;
      out.push([id, this.engine.quests.get(id), q]);
    }
    return out;
  }

  matches(entity, ref) {
    if (!ref || !entity) return false;
    return entity.id === ref || entity.template === ref;
  }

  /** Count an event toward matching objectives (defeat / talk / use). */
  count(type, entity) {
    for (const [id, def, q] of this.active()) {
      const st = def.stages?.[q.stage];
      (st?.objectives ?? []).forEach((ob, i) => {
        if (ob.type !== type || !this.matches(entity, ob.ref)) return;
        const prog = (q.progress ??= {});
        const before = prog[i] ?? 0;
        if (before >= this.need(ob)) return;
        prog[i] = before + 1;
        this.engine.events.emit('quest:objective', { quest: def, questId: id, index: i, objective: ob, count: prog[i] });
        if (prog[i] >= this.need(ob) && !ob.optional) {
          this.engine.log(`Objective done: ${this.describe(ob)}${this.need(ob) > 1 ? ` (${prog[i]}/${this.need(ob)})` : ''}`, 'quest');
        } else if (this.need(ob) > 1) this.engine.log(`${this.describe(ob)}: ${prog[i]}/${this.need(ob)}`, 'quest');
      });
    }
    this.check();
  }

  need(ob) {
    return Math.max(1, Number(ob.qty ?? 1) || 1);
  }

  /** How far along an objective is: { count, need, done }. */
  status(ob, q, i) {
    const engine = this.engine;
    const need = this.need(ob);
    let count = q.progress?.[i] ?? 0;
    switch (ob.type) {
      case 'collect': {
        const have = engine.party.reduce((n, p) => n + (p.count?.(ob.ref) ?? 0), 0);
        count = Math.min(need, have);
        break;
      }
      case 'reach': {
        if (count >= need) break; // once reached, it stays reached
        const area = this.area(ob);
        const here = engine.world.map?.id === ob.map && area && engine.party.some((p) => p.position && !p.isDefeated
          && p.position.map === ob.map && p.position.x >= area.x && p.position.y >= area.y
          && p.position.x < area.x + (area.w ?? 1) && p.position.y < area.y + (area.h ?? 1));
        if (here) { (q.progress ??= {})[i] = need; count = need; }
        break;
      }
      case 'flag': count = engine.state.flags[ob.flag] ? need : 0; break;
      case 'expr': count = ob.if !== undefined && engine.eval(ob.if, { self: engine.leader }) ? need : 0; break;
      default: break;
    }
    return { count: Math.min(count, need), need, done: count >= need };
  }

  area(ob) {
    if (ob.area && typeof ob.area === 'object') return ob.area;
    const map = this.engine.maps.tryGet?.(ob.map) ?? (this.engine.maps.has(ob.map) ? this.engine.maps.get(ob.map) : null);
    return map?.areas?.[ob.area] ?? null;
  }

  /** A short description of an objective for the journal. */
  describe(ob) {
    if (ob.text) return ob.text;
    const e = this.engine;
    const name = (id) => (e.templates.has(id) ? e.templates.get(id).name : e.items.has(id) ? e.items.get(id).name : e.entities.get(id)?.name) ?? id;
    const n = this.need(ob);
    switch (ob.type) {
      case 'defeat': return `Defeat ${n > 1 ? `${n}× ` : ''}${name(ob.ref)}`;
      case 'collect': return `Get ${n > 1 ? `${n}× ` : ''}${name(ob.ref)}`;
      case 'talk': return `Talk to ${name(ob.ref)}`;
      case 'use': return `Use the ${name(ob.ref)}`;
      case 'reach': {
        const a = this.area(ob);
        const m = e.maps.has(ob.map) ? e.maps.get(ob.map) : null;
        return `Go to ${a?.name ?? ob.area ?? 'the place'}${m ? ` (${m.name ?? ob.map})` : ''}`;
      }
      case 'flag': return ob.flag;
      default: return 'Do something';
    }
  }

  /** Objectives of a quest's current stage, for a journal: [{ text, count, need, done, optional }]. */
  objectives(questId) {
    const q = this.engine.state.quests[questId];
    if (!q || q.done || q.failed) return [];
    const st = this.engine.quests.get(questId).stages?.[q.stage];
    return (st?.objectives ?? []).map((ob, i) => ({ text: this.describe(ob), optional: !!ob.optional, ...this.status(ob, q, i) }));
  }

  /** Where a finished stage leads. */
  nextStage(def, stageId) {
    const st = def.stages[stageId];
    for (const b of st.branches ?? []) {
      if (b.to && (b.if === undefined || b.if === '' || this.engine.eval(b.if, { self: this.engine.leader }))) return b.to;
    }
    if (st.next) return st.next;
    const ids = Object.keys(def.stages);
    return ids[ids.indexOf(stageId) + 1] ?? null;
  }

  /** Advance quests whose objectives are met and fire story beats whose moment has come. */
  check() {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      for (let guard = 0; guard < 25; guard++) {
        this.again = false;
        for (const [id, def, q] of this.active()) {
          const st = def.stages?.[q.stage];
          const obs = st?.objectives ?? [];
          if (!obs.length) continue;
          const required = obs.map((ob, i) => [ob, i]).filter(([ob]) => !ob.optional);
          if (!required.every(([ob, i]) => this.status(ob, q, i).done)) continue;
          const next = this.nextStage(def, q.stage);
          if (!next || !def.stages[next] || next === q.stage) continue;
          q.progress = {};
          this.engine.setQuestStage(id, next);
          this.again = true;
        }
        for (const b of this.beats) {
          if (this.state.fired[b.id] && b.once !== false) continue;
          if (!this.due(b)) continue;
          this.fire(b);
          this.again = true;
        }
        if (!this.again) break;
      }
    } finally {
      this.busy = false;
    }
  }

  due(b) {
    const e = this.engine;
    const w = b.when ?? { event: 'start' };
    const q = w.quest ? e.state.quests[w.quest] : null;
    let ok;
    switch (w.event ?? 'start') {
      case 'start': ok = !!this.state.started; break;
      case 'questStarted': ok = !!q; break;
      case 'questDone': ok = !!q?.done; break;
      case 'questFailed': ok = !!q?.failed; break;
      case 'questStage': ok = !!q && (q.stage === w.stage || (q.history ?? []).includes(w.stage)); break;
      case 'enterMap': ok = e.world.map?.id === w.map; break;
      case 'flag': ok = !!e.state.flags[w.flag]; break;
      default: ok = false;
    }
    if (ok && b.if !== undefined && b.if !== '') ok = !!e.eval(b.if, { self: e.leader });
    return ok;
  }

  fire(b) {
    const e = this.engine;
    this.state.fired[b.id] = (this.state.fired[b.id] ?? 0) + 1;
    if (b.title) e.log(`— ${e.interpolate ? e.interpolate(b.title) : b.title} —`, 'story');
    if (b.text) e.log(e.interpolate ? e.interpolate(b.text) : b.text, 'story');
    e.events.emit('story:beat', { beat: b });
    e.runEffects(b.do, { self: e.leader });
    if (b.ending) {
      this.state.ended = b.id;
      e.events.emit('story:end', { beat: b });
    }
  }
}
