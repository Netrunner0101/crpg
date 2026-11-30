// Story & quest editors for the visual Creator.
//
// - questEditor: how a quest starts (quest giver, map, previous quest, flag),
//   its stages with objectives linked to characters / enemies / items /
//   objects / story areas, branches on choices, endings with rewards, and a
//   flow graph of the whole quest.
// - storyEditor: the opening, chapters, endings and the story flags.
//
// Everything edits the plain project data; src/create/Creator.js turns it
// into quests and story beats the engine runs (src/narrative/Story.js).
import { OBJECTIVE_TYPES, QUEST_STARTS, STORY_MOMENTS, BRANCH_CONDITIONS, flagId } from '../../src/index.js';

/**
 * @param {object} ui  helpers from creator.js: { h, options, creator, P, kit, save, render, go, itemOptions, Currency }
 */
export function storyUI(ui) {
  const { h, options } = ui;
  const P = () => ui.P();

  // ------------------------------------------------------------ shared bits

  const placedIds = () => new Set(P().maps.flatMap((m) => (m.placements ?? []).map((pl) => pl.ref)));
  const nameOf = (id) => ui.creator().find(id)?.spec.name ?? id;

  /** An <input> for a story flag, suggesting the flags already in use. */
  function flagInput(value, onChange, placeholder = 'e.g. spared the chief') {
    const listId = 'flagList';
    if (!document.getElementById(listId)) document.body.append(h('datalist', { id: listId }));
    document.getElementById(listId).replaceChildren(...ui.creator().allFlags().map((f) => h('option', { value: f })));
    return h('input', { type: 'text', list: listId, value: value ?? '', placeholder, style: 'width:200px',
      oninput: (e) => onChange(e.target.value), onchange: (e) => onChange(flagId(e.target.value), true) });
  }

  /** "When" pickers shared by chapters, endings and quest starts. */
  function momentEditor(when, onChange, moments = STORY_MOMENTS) {
    const row = h('span', { class: 'inline' });
    const draw = () => {
      row.replaceChildren(...[
        h('select', { onchange: (e) => { when.event = e.target.value; onChange(); draw(); } }, options(Object.entries(moments), when.event)),
        ['questStarted', 'questDone', 'questFailed'].includes(when.event)
          ? h('select', { onchange: (e) => { when.quest = e.target.value; onChange(); } }, options([['', '(choose a quest)'], ...P().quests.map((q) => [q.id, q.name])], when.quest)) : null,
        when.event === 'enterMap' ? h('select', { onchange: (e) => { when.map = e.target.value; onChange(); } }, options([['', '(choose a map)'], ...P().maps.map((m) => [m.id, m.name])], when.map)) : null,
        when.event === 'flag' ? flagInput(when.flag, (v) => { when.flag = v; onChange(); }) : null,
      ].filter(Boolean));
    };
    when.event ??= Object.keys(moments)[1] ?? Object.keys(moments)[0];
    draw();
    return row;
  }

  function warningsFor(test) {
    const list = ui.creator().warnings().filter(test);
    const errors = ui.creator().storyProblems().filter(test);
    if (!list.length && !errors.length) return null;
    return h('div', { class: 'hints' },
      ...errors.map((w) => h('div', { class: 'err' }, `⚠ ${w}`)),
      ...list.map((w) => h('div', {}, `💡 ${w}`)));
  }

  // ------------------------------------------------------------ quest editor

  /** Turn old text stages into objects (same ids), and make the ending explicit. */
  function normalizeQuest(q) {
    q.stages = (q.stages ?? []).map((st, i) => (typeof st === 'object' && st ? { id: st.id ?? `s${i + 1}`, ...st } : { id: `s${i + 1}`, text: String(st ?? '') }));
    if (q.stages.length && !q.stages.some((st) => st.end)) q.stages.at(-1).end = 'complete';
    q.start ??= { how: 'topic' };
    q.reward ??= {};
  }

  function newStageId(q) {
    let n = q.stages.length + 1;
    while (q.stages.some((st) => st.id === `s${n}`)) n++;
    return `s${n}`;
  }

  function questEditor(q) {
    normalizeQuest(q);
    const wrap = h('div', { class: 'quested' });
    const changed = (rerender = false) => { ui.save(); if (rerender) ui.render(); else refreshGraph(); };

    wrap.append(h('div', { class: 'grid' },
      h('div', { class: 'field' }, h('label', {}, 'Name'), h('input', { type: 'text', value: q.name, oninput: (e) => { q.name = e.target.value; ui.save(); },
        onchange: () => ui.renameSelected(q.name) })),
      h('div', { class: 'field wide' }, h('label', {}, 'Description (what the journal says about it)'),
        h('input', { type: 'text', value: q.description ?? '', oninput: (e) => { q.description = e.target.value; ui.save(); } }))));

    // ---- how it starts
    const start = q.start;
    const startBox = h('div', { class: 'card' });
    const drawStart = () => {
      const how = start.how ?? 'topic';
      const chars = P().characters.filter((c) => c.role !== 'player');
      startBox.replaceChildren(...[
        h('div', { class: 'cardhead' }, h('b', {}, 'How it starts')),
        h('div', { class: 'row' },
          h('select', { onchange: (e) => { start.how = e.target.value; changed(); drawStart(); } }, options(Object.entries(QUEST_STARTS), how)),
          how === 'enterMap' ? h('select', { onchange: (e) => { start.map = e.target.value; changed(); } }, options([['', '(choose a map)'], ...P().maps.map((m) => [m.id, m.name])], start.map)) : null,
          how === 'afterQuest' ? h('select', { onchange: (e) => { start.quest = e.target.value; changed(); } }, options([['', '(choose a quest)'], ...P().quests.filter((x) => x !== q).map((x) => [x.id, x.name])], start.quest)) : null,
          how === 'flag' ? flagInput(start.flag, (v) => { start.flag = v; changed(); }) : null),
        how === 'topic' ? h('div', { class: 'topic' },
          h('div', { class: 'field' }, h('label', {}, 'Quest giver'), h('select', { onchange: (e) => { start.npc = e.target.value; changed(); drawStart(); } },
            options([['', '(none: I will use a conversation topic myself)'], ...chars.map((c) => [c.id, `${c.name} (${c.role})`])], start.npc))),
          start.npc ? h('div', { class: 'field' }, h('label', {}, 'Player asks'), h('input', { type: 'text', value: start.ask ?? '', placeholder: `About "${q.name}"...`, oninput: (e) => { start.ask = e.target.value; ui.save(); } })) : null,
          start.npc ? h('div', { class: 'field full' }, h('label', {}, `${nameOf(start.npc)} answers`), h('textarea', { placeholder: q.description || '', oninput: (e) => { start.answer = e.target.value; ui.save(); } }, start.answer ?? '')) : null,
          start.npc && !placedIds().has(start.npc) ? h('div', { class: 'full help' }, `💡 ${nameOf(start.npc)} is not placed on a map yet.`) : null,
          !start.npc ? h('div', { class: 'full help' }, 'Add a topic with "Start a quest" to a character, or pick a quest giver here and the topic is made for you.') : null) : null,
      ].filter(Boolean));
    };
    drawStart();
    wrap.append(startBox);

    // ---- flow graph
    const graphBox = h('div', { class: 'graphbox' });
    const refreshGraph = () => graphBox.replaceChildren(questGraph(q, (id) => document.getElementById(`stage-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })));
    refreshGraph();
    wrap.append(h('h3', {}, 'Quest flow'), graphBox);

    // ---- stages
    wrap.append(h('h3', {}, 'Stages'), h('p', { class: 'help' },
      'Each stage is a journal entry. Give it objectives (talk to, defeat, collect, use, reach a place) and the quest moves on by itself when they are done. ',
      'Branches send the story different ways depending on the player\'s choices.'));
    const stages = h('div', { class: 'rows' });
    q.stages.forEach((st, i) => stages.append(stageCard(q, st, i, changed)));
    wrap.append(stages,
      h('div', { class: 'row', style: 'background:none;border:0;padding:0' },
        h('button', { class: 'primary', onclick: () => {
          const st = { id: newStageId(q), text: 'New stage', objectives: [] };
          // insert before the first ending, so endings stay last
          const at = q.stages.findIndex((x) => x.end);
          if (at >= 0) q.stages.splice(at, 0, st); else q.stages.push(st);
          changed(true);
        } }, '+ Add stage'),
        h('button', { onclick: () => { q.stages.push({ id: newStageId(q), text: 'It ends another way.', end: 'complete' }); changed(true); } }, '+ Add another ending')));

    // ---- default reward
    wrap.append(h('h3', {}, 'Reward'), h('p', { class: 'help' }, 'Given when the quest is completed (an ending can have its own reward instead).'), rewardRow(q.reward, () => ui.save()));

    // ---- links
    const uses = ui.creator().usages(q.id);
    if (uses.length) wrap.append(h('h3', {}, 'Linked from'), h('div', { class: 'rows' }, uses.map((u) => h('div', { class: 'row' },
      h('span', { class: 'grow' }, `${u.where}: ${u.what}`), h('button', { onclick: () => ui.go(u.list, u.id) }, 'Open')))));
    const hints = warningsFor((w) => w.includes(`"${q.name}"`));
    if (hints) wrap.append(h('h3', {}, 'Check'), hints);
    wrap.append(h('p', {}, h('button', { class: 'danger', onclick: () => ui.remove('quests', q.id) }, 'Delete quest')));
    return wrap;
  }

  function rewardRow(r, onChange) {
    return h('div', { class: 'row' },
      h('label', {}, 'XP'), h('input', { type: 'number', min: 0, style: 'width:90px', value: r.xp ?? '', oninput: (e) => { r.xp = e.target.value; onChange(); } }),
      h('label', {}, ui.kit().currency ?? 'gold'), h('input', { type: 'number', min: 0, style: 'width:90px', value: r.gold ?? '', oninput: (e) => { r.gold = e.target.value; onChange(); } }),
      h('label', {}, 'item'), h('select', { onchange: (e) => { r.item = e.target.value; onChange(); } }, options([['', '(none)'], ...ui.itemOptions().filter(([id]) => id !== 'gold')], r.item)));
  }

  function stageCard(q, st, i, changed) {
    const ending = st.end || '';
    const card = h('div', { class: `card stage ${ending ? `end-${ending}` : ''}`, id: `stage-${st.id}` });
    const ids = q.stages.map((x) => x.id);
    const label = (id) => { const k = ids.indexOf(id); return k < 0 ? id : `${k + 1}. ${q.stages[k].text?.slice(0, 40) || id}`; };
    const move = (d) => { const j = i + d; if (j < 0 || j >= q.stages.length) return; [q.stages[i], q.stages[j]] = [q.stages[j], q.stages[i]]; changed(true); };

    card.append(h('div', { class: 'cardhead' },
      h('b', {}, `Stage ${i + 1}`), h('small', { class: 'help', style: 'margin:0' }, ` id: ${st.id}${i === 0 ? ' · the quest starts here' : ''}`),
      h('span', { class: 'grow' }),
      h('select', { title: 'What this stage is', onchange: (e) => { st.end = e.target.value || undefined; changed(true); } },
        options([['', 'Continues…'], ['complete', '✔ Completes the quest'], ['fail', '✖ Fails the quest']], ending)),
      h('button', { title: 'Move up', onclick: () => move(-1), disabled: i === 0 }, '↑'),
      h('button', { title: 'Move down', onclick: () => move(1), disabled: i === q.stages.length - 1 }, '↓'),
      h('button', { class: 'danger', title: 'Delete stage', onclick: () => { if (q.stages.length > 1 && confirm('Delete this stage?')) { q.stages.splice(i, 1); changed(true); } } }, '✖')));
    card.append(h('div', { class: 'field' }, h('label', {}, 'Journal text'),
      h('input', { type: 'text', value: st.text ?? '', oninput: (e) => { st.text = e.target.value; changed(); } })));

    if (ending) {
      st.reward ??= {};
      card.append(h('div', { class: 'help', style: 'margin:8px 0 2px' }, ending === 'complete' ? 'Reward for this ending (blank = the quest reward):' : 'A failed quest can still give something (optional):'),
        rewardRow(st.reward, () => ui.save()));
      return card;
    }

    // ---- objectives
    st.objectives ??= [];
    const obs = h('div', { class: 'rows' });
    st.objectives.forEach((ob, k) => obs.append(objectiveRow(st, ob, k, changed)));
    card.append(h('div', { class: 'sub' }, 'Objectives'), obs,
      h('div', {}, h('button', { onclick: () => { st.objectives.push({ type: 'talk', ref: '' }); changed(true); } }, '+ Add objective'),
        st.objectives.length ? null : h('span', { class: 'help' }, ' No objectives: a conversation topic ("Move a quest to a stage") or a defeated enemy must move this stage on.')));

    // ---- where next
    st.branches ??= [];
    const others = q.stages.filter((x) => x !== st);
    const br = h('div', { class: 'rows' });
    st.branches.forEach((b, k) => {
      b.cond ??= { kind: 'flag', value: '' };
      const valueInput = () => {
        switch (b.cond.kind) {
          case 'flag': case 'notFlag': return flagInput(b.cond.value, (v) => { b.cond.value = v; changed(); });
          case 'has': return h('select', { onchange: (e) => { b.cond.value = e.target.value; changed(); } }, options([['', '(choose an item)'], ...ui.itemOptions()], b.cond.value));
          case 'questDone': return h('select', { onchange: (e) => { b.cond.value = e.target.value; changed(); } }, options([['', '(choose a quest)'], ...P().quests.map((x) => [x.id, x.name])], b.cond.value));
          default: return h('input', { type: 'text', value: b.cond.value ?? '', placeholder: "e.g. party.length >= 2", style: 'width:220px', oninput: (e) => { b.cond.value = e.target.value; changed(); } });
        }
      };
      br.append(h('div', { class: 'row' }, h('b', {}, 'If'),
        h('select', { onchange: (e) => { b.cond.kind = e.target.value; b.cond.value = ''; changed(true); } }, options(Object.entries(BRANCH_CONDITIONS), b.cond.kind)),
        valueInput(), h('b', {}, 'go to'),
        h('select', { class: 'grow', onchange: (e) => { b.to = e.target.value; changed(); } }, options([['', '(choose a stage)'], ...others.map((x) => [x.id, label(x.id)])], b.to)),
        h('button', { class: 'danger', onclick: () => { st.branches.splice(k, 1); changed(true); } }, '✖')));
    });
    const nextDefault = q.stages[i + 1]?.id;
    card.append(h('div', { class: 'sub' }, 'Then'), br,
      h('div', { class: 'row', style: 'background:none;border:0;padding:0' },
        h('button', { onclick: () => { st.branches.push({ cond: { kind: 'flag', value: '' }, to: '' }); changed(true); } }, '+ Add branch'),
        h('span', {}, st.branches.length ? 'otherwise go to' : 'go to'),
        h('select', { class: 'grow', onchange: (e) => { st.next = e.target.value || undefined; changed(); } },
          options([['', nextDefault ? `the next stage (${label(nextDefault)})` : '(nothing: add a stage)'], ...others.map((x) => [x.id, label(x.id)])], st.next ?? ''))));
    return card;
  }

  function objectiveRow(st, ob, k, changed) {
    const def = OBJECTIVE_TYPES[ob.type] ?? OBJECTIVE_TYPES.talk;
    const placed = placedIds();
    const row = h('div', { class: 'row' });
    row.append(h('select', { onchange: (e) => { ob.type = e.target.value; ob.ref = ''; delete ob.map; delete ob.area; delete ob.flag; changed(true); } },
      options(Object.entries(OBJECTIVE_TYPES).map(([id, t]) => [id, t.label]), ob.type)));
    if (def.ref) {
      const pool = def.ref === 'items'
        ? ui.itemOptions().filter(([id]) => id !== 'gold')
        : P()[def.ref].filter((x) => def.ref !== 'characters' || x.role !== 'player').map((x) => [x.id, `${x.name}${def.ref !== 'items' && !placed.has(x.id) ? ' (not on a map yet)' : ''}`]);
      row.append(h('select', { class: 'grow', onchange: (e) => { ob.ref = e.target.value; changed(true); } }, options([['', `(choose ${def.ref === 'items' ? 'an item' : `from ${def.ref}`})`], ...pool], ob.ref)));
      if (ob.ref) row.append(h('button', { title: 'Open it', onclick: () => ui.go(def.ref === 'items' ? (ui.creator().find(ob.ref)?.list ?? 'items') : def.ref, ob.ref) }, '↗'));
    }
    if (def.qty) row.append(h('label', {}, '×'), h('input', { type: 'number', min: 1, style: 'width:64px', value: ob.qty ?? 1, oninput: (e) => { ob.qty = Number(e.target.value) || 1; changed(); } }));
    if (def.place) {
      const m = P().maps.find((x) => x.id === ob.map);
      row.append(
        h('select', { onchange: (e) => { ob.map = e.target.value; ob.area = ''; changed(true); } }, options([['', '(choose a map)'], ...P().maps.map((x) => [x.id, x.name])], ob.map)),
        m ? h('select', { class: 'grow', onchange: (e) => { ob.area = e.target.value; changed(); } },
          options([['', '(anywhere on this map)'], ...(m.areas ?? []).map((a) => [a.id, `area: ${a.name}`])], ob.area)) : null,
        m && !(m.areas ?? []).length ? h('small', { class: 'help', style: 'margin:0' }, 'Tip: mark a "Story area" on this map in World.') : null);
    }
    if (def.flag) row.append(flagInput(ob.flag, (v) => { ob.flag = v; changed(); }));
    row.append(
      h('input', { type: 'text', class: 'grow', placeholder: 'journal line (optional)', value: ob.text ?? '', oninput: (e) => { ob.text = e.target.value; ui.save(); } }),
      h('label', { title: 'Shown in the journal, but not needed to move on' }, h('input', { type: 'checkbox', checked: !!ob.optional, onchange: (e) => { ob.optional = e.target.checked || undefined; changed(); } }), ' optional'),
      h('button', { class: 'danger', onclick: () => { st.objectives.splice(k, 1); changed(true); } }, '✖'));
    return row;
  }

  // ------------------------------------------------------------ quest flow graph (SVG)

  function questGraph(q, onPick) {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs = {}, text) => {
      const e = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      if (text !== undefined) e.textContent = text;
      return e;
    };
    const stages = q.stages;
    const ids = stages.map((s) => s.id);
    const edges = [];
    stages.forEach((st, i) => {
      if (st.end) return;
      for (const b of st.branches ?? []) if (ids.includes(b.to)) edges.push({ from: st.id, to: b.to, label: branchLabel(b.cond), branch: true });
      const next = st.next && ids.includes(st.next) ? st.next : ids[i + 1];
      if (next) edges.push({ from: st.id, to: next, label: (st.branches ?? []).length ? 'otherwise' : '' });
    });
    // layers: longest path from the first stage (cycles are cut by the order)
    const level = Object.fromEntries(ids.map((id) => [id, null]));
    if (ids.length) level[ids[0]] = 0;
    for (let pass = 0; pass < ids.length; pass++) {
      for (const e of edges) {
        if (level[e.from] === null) continue;
        if (ids.indexOf(e.to) <= ids.indexOf(e.from)) continue;
        if (level[e.to] === null || level[e.to] < level[e.from] + 1) level[e.to] = level[e.from] + 1;
      }
    }
    const maxL = Math.max(0, ...Object.values(level).filter((v) => v !== null));
    for (const id of ids) if (level[id] === null) level[id] = maxL + 1; // unreachable: off to the side
    const cols = {};
    for (const id of ids) (cols[level[id]] ??= []).push(id);
    const W = 190; const H = 52; const GX = 70; const GY = 22;
    const pos = {};
    for (const [l, list] of Object.entries(cols)) list.forEach((id, r) => { pos[id] = { x: 10 + Number(l) * (W + GX), y: 10 + r * (H + GY) }; });
    const width = 20 + (Math.max(...Object.keys(cols).map(Number)) + 1) * (W + GX) - GX;
    const height = 20 + Math.max(...Object.values(cols).map((c) => c.length)) * (H + GY) - GY;
    const svg = el('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'qgraph', role: 'img', 'aria-label': `Flow of ${q.name}` });
    const defs = el('defs');
    for (const [id, color] of [['arrow', '#8a7f70'], ['arrowb', '#e0a040']]) {
      const m = el('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
      m.append(el('path', { d: 'M0,0 L10,5 L0,10 z', fill: color }));
      defs.append(m);
    }
    svg.append(defs);
    for (const e of edges) {
      const a = pos[e.from]; const b = pos[e.to];
      const back = b.x <= a.x;
      const x1 = a.x + W; const y1 = a.y + H / 2; const x2 = b.x; const y2 = b.y + H / 2;
      const d = back
        ? `M${a.x + W / 2},${a.y + H} C${a.x + W / 2},${a.y + H + 40} ${b.x + W / 2},${b.y + H + 40} ${b.x + W / 2},${b.y + H}`
        : `M${x1},${y1} C${x1 + GX / 2},${y1} ${x2 - GX / 2},${y2} ${x2},${y2}`;
      svg.append(el('path', { d, fill: 'none', stroke: e.branch ? '#e0a040' : '#8a7f70', 'stroke-width': 1.6, 'stroke-dasharray': e.branch ? '5 4' : '', 'marker-end': `url(#${e.branch ? 'arrowb' : 'arrow'})` }));
      if (e.label) {
        const t = el('text', { x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 5, 'text-anchor': 'middle', class: e.branch ? 'elabel b' : 'elabel' }, e.label.length > 22 ? `${e.label.slice(0, 21)}…` : e.label);
        svg.append(t);
      }
    }
    stages.forEach((st, i) => {
      const p = pos[st.id];
      const g = el('g', { class: `qnode ${st.end ? `end-${st.end}` : ''}`, transform: `translate(${p.x},${p.y})`, tabindex: 0 });
      g.addEventListener('click', () => onPick(st.id));
      g.append(el('rect', { width: W, height: H, rx: 6 }));
      const icon = st.end === 'complete' ? '✔ ' : st.end === 'fail' ? '✖ ' : '';
      g.append(el('text', { x: 10, y: 20, class: 'qtitle' }, `${icon}${i + 1}. ${(st.text || st.id).slice(0, 24)}${(st.text || '').length > 24 ? '…' : ''}`));
      const sub = st.end ? (st.end === 'complete' ? 'completes the quest' : 'fails the quest')
        : (st.objectives ?? []).length ? (st.objectives ?? []).map((o) => `${OBJECTIVE_TYPES[o.type]?.verb ?? o.type} ${o.ref ? nameOf(o.ref) : o.flag ?? ''}`).join(', ') : 'moved on by a topic or enemy';
      g.append(el('text', { x: 10, y: 38, class: 'qsub' }, sub.length > 30 ? `${sub.slice(0, 29)}…` : sub));
      svg.append(g);
    });
    return svg;
  }

  function branchLabel(c) {
    if (!c) return 'if…';
    const v = c.value ?? '';
    switch (c.kind) {
      case 'flag': return `if ${v || '…'}`;
      case 'notFlag': return `if not ${v || '…'}`;
      case 'has': return `if has ${v ? nameOf(v) : '…'}`;
      case 'questDone': return `if ${v ? nameOf(v) : '…'} done`;
      default: return `if ${v || '…'}`;
    }
  }

  // ------------------------------------------------------------ story editor

  function storyEditor() {
    const st = P().story;
    const wrap = h('div', { class: 'quested' });
    const changed = (re = false) => { ui.save(); if (re) ui.render(); };
    wrap.append(h('h2', {}, 'Story'), h('p', { class: 'help' },
      'The big picture: how the game opens, its chapters and its endings. Chapters and endings happen when a quest starts, is completed or fails, ',
      'when the party enters a map, or when a story flag is set by a choice in a conversation.'));

    // opening
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'cardhead' }, h('b', {}, 'Opening'), h('small', { class: 'help', style: 'margin:0' }, ' shown when a new game starts')),
      h('div', { class: 'field' }, h('label', {}, 'Title'), h('input', { type: 'text', value: st.intro.title ?? '', placeholder: P().name, oninput: (e) => { st.intro.title = e.target.value; changed(); } })),
      h('div', { class: 'field' }, h('label', {}, 'Text'), h('textarea', { oninput: (e) => { st.intro.text = e.target.value; changed(); } }, st.intro.text ?? ''))));

    const part = (list, kind, i) => {
      const x = list[i];
      x.when ??= { event: 'questDone' };
      return h('div', { class: `card ${kind === 'ending' ? 'end-complete' : ''}` },
        h('div', { class: 'cardhead' }, h('b', {}, kind === 'ending' ? `Ending ${i + 1}` : `Chapter ${i + 1}`), h('span', { class: 'grow' }),
          h('button', { class: 'danger', onclick: () => { list.splice(i, 1); changed(true); } }, '✖')),
        h('div', { class: 'grid' },
          h('div', { class: 'field' }, h('label', {}, 'Title'), h('input', { type: 'text', value: x.title ?? '', oninput: (e) => { x.title = e.target.value; changed(); } })),
          h('div', { class: 'field wide' }, h('label', {}, 'Happens'), momentEditor(x.when, () => changed())),
          h('div', { class: 'field wide' }, h('label', {}, 'Text'), h('textarea', { oninput: (e) => { x.text = e.target.value; changed(); } }, x.text ?? ''))));
    };
    const uid = (list, base) => { let n = list.length + 1; while (list.some((x) => x.id === `${base}${n}`)) n++; return `${base}${n}`; };
    wrap.append(h('h3', {}, 'Chapters'), h('div', { class: 'rows' }, st.chapters.map((_, i) => part(st.chapters, 'chapter', i))),
      h('p', {}, h('button', { onclick: () => { st.chapters.push({ id: uid(st.chapters, 'c'), title: `Chapter ${st.chapters.length + 1}`, text: '', when: { event: 'questDone' } }); changed(true); } }, '+ Add chapter')));
    wrap.append(h('h3', {}, 'Endings'), h('p', { class: 'help' }, 'When an ending happens the player sees "The End" with your text (and may keep exploring). Different quest outcomes can lead to different endings.'),
      h('div', { class: 'rows' }, st.endings.map((_, i) => part(st.endings, 'ending', i))),
      h('p', {}, h('button', { onclick: () => { st.endings.push({ id: uid(st.endings, 'e'), title: 'The End', text: '', when: { event: 'questDone' } }); changed(true); } }, '+ Add ending')));

    // flags
    const flags = ui.creator().allFlags();
    st.flags ??= [];
    wrap.append(h('h3', {}, 'Story flags'), h('p', { class: 'help' },
      'Flags remember the player\'s choices ("spared the chief"). A conversation topic sets one ("Set a story flag"); quests can branch on them, ',
      'and topics can be shown only when a flag is (or is not) set.'),
      h('div', { class: 'rows' }, flags.map((f) => {
        const setters = ui.creator().flagSetters(f);
        const note = st.flags.find((x) => flagId(x.id ?? x) === f);
        return h('div', { class: 'row' }, h('code', {}, f),
          h('span', { class: 'help grow', style: 'margin:0' }, setters.length ? `set by: ${setters.map((s) => `${s.character.name} ("${s.topic.ask}")`).join(', ')}` : 'nothing sets it yet'),
          note ? h('button', { class: 'danger', onclick: () => { st.flags = st.flags.filter((x) => x !== note); changed(true); } }, '✖') : null);
      })),
      h('div', { class: 'row', style: 'background:none;border:0;padding:0' },
        (() => { let v = ''; const inp = flagInput('', (x) => { v = x; }, 'new flag name'); return [inp, h('button', { onclick: () => { if (v) { st.flags.push({ id: flagId(v) }); changed(true); } } }, '+ Add flag')]; })()));

    // overview
    wrap.append(h('h3', {}, 'Quests at a glance'), h('div', { class: 'rows' }, P().quests.map((q) => {
      const how = q.start?.how ?? 'topic';
      const begins = how === 'topic' ? (q.start?.npc ? `${nameOf(q.start.npc)} gives it` : 'from a conversation topic')
        : how === 'gameStart' ? 'at the start' : how === 'enterMap' ? `on entering ${nameOf(q.start.map)}` : how === 'afterQuest' ? `after ${nameOf(q.start.quest)}` : `when "${q.start.flag}" is set`;
      const endings = (q.stages ?? []).filter((s) => typeof s === 'object' && s.end).length || 1;
      return h('div', { class: 'row' }, h('b', {}, q.name), h('span', { class: 'help grow', style: 'margin:0' }, `begins ${begins} · ${(q.stages ?? []).length} stages · ${endings} ending${endings > 1 ? 's' : ''}`),
        h('button', { onclick: () => ui.go('quests', q.id) }, 'Open'));
    })));
    const hints = warningsFor((w) => /Chapter|Ending|never starts/.test(w));
    if (hints) wrap.append(h('h3', {}, 'Check'), hints);
    return wrap;
  }

  return { questEditor, storyEditor, flagInput, normalizeQuest };
}
