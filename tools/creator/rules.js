// Rules Studio for the visual Creator: build your own rules system with any
// dice (d4 … d100), your own attributes, formulas, classes, and a dice tester.
//
// It edits project.rules (plain JSON, see rulesets/custom.js). creator.js
// rebuilds the ruleset from it after every change.
import { Engine, slug } from '../../src/index.js';
import {
  rulesets, buildRuleset, normalizeRules, RULE_PRESETS, STYLES, DICE, KEEP, ARMOR_MODES,
  describeRoll, rulesProblems, simulate, validAttributeId,
} from '../../rulesets/index.js';

const STYLE_HELP = {
  over: 'Roll the dice, add the bonus, and meet or beat the target number (defense or difficulty).',
  under: 'Roll the dice and get your skill or less. Defense and difficulty lower the skill you roll against.',
  pool: 'Roll one die per point of skill. Every die showing the hit number or more is a hit; you need as many hits as the defense or difficulty.',
  highest: 'Roll one die per point of skill and keep the highest: high is a strong hit, middle is a partial hit (half damage), low is a miss. Defense removes dice.',
  bands: 'Roll the dice and add the bonus: a high total is a strong hit, a middle total a partial hit (half damage), else a miss.',
};

/**
 * @param {object} ui  { h, options, P, creator, changed(rerender), useRules(spec), render }
 */
export function rulesUI(ui) {
  const { h, options } = ui;
  const P = () => ui.P();
  const R = () => P().rules;

  // ------------------------------------------------------------ small inputs
  const field = (label, input, { wide = false, help } = {}) =>
    h('div', { class: `field${wide ? ' wide' : ''}` }, h('label', {}, label), input, help ? h('small', { class: 'dim' }, help) : null);

  /** Text/number input bound to R()[key] (or a getter/setter pair). */
  function bound(get, set, { type = 'text', min, max, width, rerender = false, placeholder } = {}) {
    return h('input', {
      type, min, max, placeholder, value: get() ?? '', style: width ? `width:${width}` : undefined,
      oninput: (e) => { set(type === 'number' ? (e.target.value === '' ? 0 : Number(e.target.value)) : e.target.value); ui.changed(false); refreshLive(); },
      onchange: () => { if (rerender) ui.changed(true); },
    });
  }
  const num = (key, opts = {}) => bound(() => R()[key], (v) => { R()[key] = v; }, { type: 'number', width: '90px', ...opts });
  const text = (key, opts = {}) => bound(() => R()[key], (v) => { R()[key] = v; }, opts);
  const select = (entries, get, set) => h('select', { onchange: (e) => { set(e.target.value); ui.changed(true); } }, options(entries, get()));

  const attrEntries = () => R().attributes.map((a) => [a.id, a.label || a.id]);

  // live parts of the page, refreshed while typing (no full re-render, so focus stays)
  const live = { roll: null, problems: null, classes: null, tester: null };
  const tester = { bonus: null, dc: null };

  function refreshLive() {
    if (live.roll) live.roll.textContent = describeRoll(R());
    if (live.problems) live.problems.replaceChildren(...problemsView());
    if (live.classes) live.classes.replaceChildren(classPreview());
    if (live.tester) live.tester.replaceChildren(testerResults());
  }

  // ------------------------------------------------------------ page
  function rulesEditor() {
    const wrap = h('div', {});
    if (P().ruleset !== 'custom') {
      wrap.append(builtinPage());
      return wrap;
    }
    const r = R();
    wrap.append(
      h('h2', {}, '⚙ Rules: ', r.name || 'My Rules'),
      h('p', { class: 'help' }, 'Your own game system. Pick the dice and how a roll succeeds, name your attributes, write the formulas, and test the odds. Everything is saved with the project and travels with the game when you play or export it.'),
    );
    live.problems = h('div', { class: 'hints' }, ...problemsView());
    wrap.append(live.problems);

    wrap.append(h('div', { class: 'grid' },
      field('Name of your rules system', text('name', { rerender: false })),
      field('Start again from a preset', h('select', {
        onchange: (e) => {
          const id = e.target.value; e.target.value = '';
          if (!id || !confirm(`Replace your rules with "${RULE_PRESETS[id].label}"? Your characters, maps and story are kept.`)) return;
          ui.useRules(normalizeRules(RULE_PRESETS[id].rules));
        },
      }, h('option', { value: '' }, '(choose a preset…)'), options(Object.entries(RULE_PRESETS).map(([k, v]) => [k, v.label]), ''))),
    ));

    wrap.append(diceSection(), attributesSection(), formulasSection(), combatSection(), resourcesSection(), classesSection(), testerSection(), previewSection());
    return wrap;
  }

  // ------------------------------------------------------------ built-in rules
  function builtinPage() {
    const rs = rulesets[P().ruleset];
    const out = h('div', {},
      h('h2', {}, '⚙ Rules: ', rs?.name ?? P().ruleset),
      h('p', { class: 'help' }, rs?.description ?? ''),
      h('p', {}, `This project uses a bundled rules system. You can keep it, or make your own with any dice: d4, d6, d8, d10, d12, d20 or d100; roll over or under; dice pools; strong / partial / miss.`),
    );
    const pick = h('select', {}, options(Object.entries(RULE_PRESETS).map(([k, v]) => [k, v.label]), 'd20_over'));
    out.append(h('div', { class: 'card' },
      h('div', { class: 'sub' }, 'Make my own rules'),
      h('div', { class: 'inline' }, 'Start from ', pick,
        h('button', { class: 'primary', onclick: () => {
          if (!confirm('Switch this project to your own rules? Classes, tiers and weapons are re-interpreted; your story, maps and characters are kept.')) return;
          ui.useRules(normalizeRules(RULE_PRESETS[pick.value].rules));
        } }, 'Create my rules')),
      h('small', { class: 'dim' }, 'Presets: ', Object.values(RULE_PRESETS).map((p) => p.label).join(' · '))));
    return out;
  }

  // ------------------------------------------------------------ dice
  function diceSection() {
    const r = R();
    const sec = section('🎲 Dice', STYLE_HELP[r.style]);
    const dieRow = h('div', { class: 'inline' }, ...DICE.map((d) => h('button', {
      class: `chip tool${r.die === d ? ' sel' : ''}`,
      onclick: () => { R().die = d; adaptToDie(d); ui.changed(true); },
    }, `d${d}`)));
    const grid = h('div', { class: 'grid' },
      field('How a roll works', select(Object.entries(STYLES), () => r.style, (v) => { R().style = v; adaptToStyle(v); })),
      field('Die', dieRow, { wide: false }),
    );
    if (['over', 'under', 'bands'].includes(r.style)) {
      grid.append(field('How many dice', num('count', { min: 1, max: 10, rerender: true })));
      if (r.count > 1) grid.append(field('With several dice', select(Object.entries(KEEP), () => r.keep, (v) => { R().keep = v; })));
    }
    if (r.style === 'over') {
      grid.append(
        field('Critical on a natural … or more (0 = never)', num('crit', { min: 0 })),
        field('Fumble on a natural … or less (0 = never)', num('fumble', { min: 0 })),
        field('Usual target number (difficulty)', num('dc')));
    }
    if (r.style === 'under') {
      grid.append(
        field('Critical on … or less (0 = never)', num('crit', { min: 0 })),
        field('Fumble on … or more (0 = never)', num('fumble', { min: 0 })),
        field('Usual difficulty (taken off the skill)', num('dc')));
    }
    if (r.style === 'pool') {
      grid.append(
        field(`A die is a hit on … or more (1-${r.die})`, num('hitOn', { min: 1, max: r.die })),
        field('Critical with … extra hits (0 = never)', num('crit', { min: 0 })),
        field('Usual hits needed', num('dc', { min: 1 })));
    }
    if (r.style === 'highest' || r.style === 'bands') {
      grid.append(
        field('Strong hit on … or more', num('strong')),
        field('Partial hit on … or more', num('partial')),
        field('Usual difficulty (taken off the roll or the dice)', num('dc', { min: 0 })));
      if (r.style === 'bands') grid.append(field('Critical on a natural … or more (0 = never)', num('crit', { min: 0 })));
    }
    live.roll = h('b', {}, describeRoll(r));
    sec.append(grid, h('p', {}, 'The roll: ', live.roll));
    return sec;
  }

  /** Sensible numbers when the die changes (keep what still makes sense). */
  function adaptToDie(d) {
    const r = R();
    if (r.style === 'over' || r.style === 'bands') { if (r.crit) r.crit = r.count * d; }
    if (r.style === 'under') {
      const top = r.count * d;
      if (d === 100) { r.crit = 5; r.fumble = 96; } else { r.crit = r.crit ? r.count : 0; r.fumble = r.fumble ? top : 0; }
    }
    if (r.style === 'pool') r.hitOn = Math.min(r.hitOn, d);
    if (r.style === 'highest') { r.strong = d; r.partial = Math.ceil(d * 2 / 3); }
  }
  function adaptToStyle(style) {
    const r = R();
    if (style === 'over') { r.crit = r.die * r.count; r.fumble = 1; r.dc = r.die >= 20 ? 12 : Math.ceil(r.die * 0.75); }
    if (style === 'under') { r.crit = r.die === 100 ? 5 : 1; r.fumble = r.die === 100 ? 96 : 0; r.dc = 0; }
    if (style === 'pool') { r.hitOn = Math.ceil(r.die * 0.7); r.crit = 2; r.fumble = 0; r.dc = 1; }
    if (style === 'highest') { r.strong = r.die; r.partial = Math.ceil(r.die * 2 / 3); r.crit = 0; r.fumble = 0; r.dc = 0; }
    if (style === 'bands') { r.count = 2; r.die = 6; r.strong = 10; r.partial = 7; r.crit = 0; r.fumble = 0; r.dc = 0; }
  }

  // ------------------------------------------------------------ attributes
  function attributesSection() {
    const r = R();
    const sec = section('💪 Attributes', 'The numbers on a character sheet. Their ids are what formulas use (e.g. "vigor * 2").');
    const rows = h('div', { class: 'rows' });
    r.attributes.forEach((a, i) => {
      rows.append(h('div', { class: 'row' },
        h('input', { type: 'text', value: a.label, placeholder: 'Name', class: 'grow',
          oninput: (e) => { R().attributes[i].label = e.target.value; ui.changed(false); },
          onchange: (e) => { renameAttr(i, e.target.value); } }),
        h('code', { title: 'id used in formulas' }, a.id),
        h('label', { class: 'dim' }, 'starts at '),
        bound(() => R().attributes[i].default, (v) => { R().attributes[i].default = v; }, { type: 'number', width: '80px' }),
        h('button', { class: 'danger', disabled: r.attributes.length <= 1, onclick: () => {
          const id = R().attributes[i].id;
          R().attributes.splice(i, 1);
          for (const c of R().classes) delete c.attributes?.[id];
          ui.changed(true);
        } }, 'Remove')));
    });
    rows.append(h('div', {}, h('button', { onclick: () => {
      const id = uniqueAttrId('new attribute');
      R().attributes.push({ id, label: 'New attribute', default: R().attributes[0]?.default ?? 0 });
      ui.changed(true);
    } }, '+ Add attribute')));
    sec.append(rows, h('div', { class: 'grid' },
      field('Melee attacks use', select(attrEntries(), () => r.attack, (v) => { R().attack = v; })),
      field('Ranged attacks use', select(attrEntries(), () => r.ranged, (v) => { R().ranged = v; })),
      field('Talking (persuade) uses', select(attrEntries(), () => r.social, (v) => { R().social = v; })),
      field('Dodging traps uses', select(attrEntries(), () => r.save, (v) => { R().save = v; })),
    ));
    return sec;
  }

  function uniqueAttrId(label, skip = -1) {
    let base = slug(label, 'attr');
    if (!validAttributeId(base)) base = `a_${base}`;
    const taken = new Set([...R().attributes.filter((_, j) => j !== skip).map((a) => a.id), ...R().resources.map((x) => x.id)]);
    let id = base;
    for (let n = 2; taken.has(id) || !validAttributeId(id); n++) id = `${base}_${n}`;
    return id;
  }

  /** A new name gives a new id; formulas, classes and choices follow. */
  function renameAttr(i, label) {
    const r = R();
    const old = r.attributes[i].id;
    const id = uniqueAttrId(label || old, i);
    if (id === old) return;
    r.attributes[i].id = id;
    const re = new RegExp(`(^|[^.\\w])${old}(?![\\w])`, 'g');
    for (const k of ['hp', 'defense', 'damageBonus', 'speed', 'initiative']) r[k] = String(r[k]).replace(re, `$1${id}`);
    for (const x of r.resources) x.max = String(x.max).replace(re, `$1${id}`);
    for (const k of ['attack', 'ranged', 'social', 'save']) if (r[k] === old) r[k] = id;
    for (const c of r.classes) if (c.attributes && old in c.attributes) { c.attributes[id] = c.attributes[old]; delete c.attributes[old]; }
    ui.changed(true);
  }

  // ------------------------------------------------------------ formulas
  function formulasSection() {
    const ids = R().attributes.map((a) => a.id).join(', ');
    const sec = section('🧮 Formulas', `Use attribute ids (${ids}), level, numbers and + − * / ( ), floor(), min(), max(). Dice like 1d6 work in initiative.`);
    sec.append(h('div', { class: 'grid' },
      field('Hit points', text('hp'), { help: 'e.g. 8 + vigor * 2 + (level - 1) * 4' }),
      field(R().style === 'pool' ? 'Defense (hits an attacker needs)' : R().style === 'over' ? 'Defense (target number to hit)' : 'Defense (taken off the attacker)', text('defense')),
      field('Damage bonus', text('damageBonus'), { help: 'added to weapon damage' }),
      field('Speed (tiles per turn)', text('speed')),
      field('Initiative (who acts first)', text('initiative'), { help: 'e.g. 1d20 + agility' }),
    ));
    live.classes = h('div', {}, classPreview());
    sec.append(h('div', { class: 'sub' }, 'What your classes and a level-3 boss get'), live.classes);
    return sec;
  }

  function classPreview() {
    try {
      const rs = buildRuleset(R());
      const e = new Engine({ ruleset: rs, seed: 1 });
      const templates = {};
      for (const c of rs.rules.classes) templates[`c_${c.id}`] = { name: c.label, ...rs.create.character({ class: c.id }) };
      for (const t of ['normal', 'boss']) templates[`e_${t}`] = { name: `Enemy (${t}, level ${t === 'boss' ? 3 : 1})`, faction: 'enemy', ...rs.create.enemy({ tier: t, level: t === 'boss' ? 3 : 1 }) };
      e.loadModule({ items: rs.create.armory(), templates });
      const rows = Object.keys(templates).map((id) => {
        const who = e.createEntity(id);
        const cell = (f) => { try { const v = f(); return Number.isFinite(v) ? String(v) : '⚠'; } catch { return '⚠'; } };
        return h('tr', {}, h('td', {}, who.name), h('td', {}, cell(() => who.resourceMax('hp'))), h('td', {}, cell(() => who.stat('defense'))),
          h('td', {}, cell(() => who.stat('atk_bonus'))), h('td', {}, cell(() => who.stat('dmg_bonus'))), h('td', {}, cell(() => who.stat('speed'))),
          h('td', {}, String(who.equipped('weapon')?.name ?? '—')));
      });
      return h('table', { class: 'stats' }, h('tr', {}, ...['', 'HP', 'Defense', 'Attack', 'Damage +', 'Speed', 'Weapon'].map((t) => h('th', {}, t))), ...rows);
    } catch (err) {
      return h('p', { class: 'err' }, `⚠ ${err.message}`);
    }
  }

  // ------------------------------------------------------------ combat, gear, progression
  function combatSection() {
    const r = R();
    const sec = section('⚔ Turns, weapons and armor', 'How much you can do in a turn, how hard weapons hit, and what armor does.');
    sec.append(h('div', { class: 'grid' },
      field('Actions per turn', num('actions', { min: 1, max: 4 })),
      field('Quick actions per turn', num('quick', { min: 0, max: 3 })),
      field('Armor', select(Object.entries(ARMOR_MODES), () => r.armor, (v) => { R().armor = v; })),
      field('Guard action adds', num('guardBonus', { min: 0 })),
    ));
    const dice = h('div', { class: 'grid' });
    for (const [k, label] of [['light', 'Light weapon'], ['medium', 'Medium weapon'], ['heavy', 'Heavy weapon'], ['ranged', 'Ranged weapon']]) {
      dice.append(field(`${label} damage`, bound(() => R().weapons[k], (v) => { R().weapons[k] = v; }, { width: '110px', placeholder: '1d6' })));
    }
    const guard = h('div', { class: 'grid' });
    for (const [k, label] of [['light', 'Light armor'], ['medium', 'Medium armor'], ['heavy', 'Heavy armor'], ['shield', 'Shield']]) {
      guard.append(field(`${label} ${r.armor === 'soak' ? 'soaks' : 'adds'}`, bound(() => R().guard[k], (v) => { R().guard[k] = v; }, { type: 'number', width: '90px' })));
    }
    sec.append(dice, guard, h('div', { class: 'grid' },
      field('XP for each level', num('xpPerLevel', { min: 1 })),
      field('Money is called', text('currency')),
      field('Enemy tiers add to attributes', bound(() => R().enemy.attrStep, (v) => { R().enemy.attrStep = v; }, { type: 'number', width: '90px' })),
      field('Enemy tiers add to defense', bound(() => R().enemy.defenseStep, (v) => { R().enemy.defenseStep = v; }, { type: 'number', width: '90px' })),
    ));
    return sec;
  }

  function resourcesSection() {
    const sec = section('🔋 Extra resources', 'Pools besides hit points: mana, stamina, sanity, ammo… Their maximum is a formula. They refill on a long rest.');
    const rows = h('div', { class: 'rows' });
    R().resources.forEach((x, i) => {
      rows.append(h('div', { class: 'row' },
        h('input', { type: 'text', value: x.label, placeholder: 'Name', class: 'grow',
          oninput: (e) => { R().resources[i].label = e.target.value; ui.changed(false); } }),
        h('code', {}, x.id),
        h('label', { class: 'dim' }, 'max '),
        bound(() => R().resources[i].max, (v) => { R().resources[i].max = v; }, { width: '200px', placeholder: 'wits * 2 + level' }),
        h('button', { class: 'danger', onclick: () => { R().resources.splice(i, 1); ui.changed(true); } }, 'Remove')));
    });
    rows.append(h('div', {}, h('button', { onclick: () => {
      const name = prompt('Name of the resource (e.g. Mana):', 'Mana');
      if (!name) return;
      const id = uniqueAttrId(name);
      R().resources.push({ id, label: name, max: `${R().attributes[0].id} + level` });
      ui.changed(true);
    } }, '+ Add resource')));
    sec.append(rows);
    return sec;
  }

  // ------------------------------------------------------------ classes
  function classesSection() {
    const sec = section('🧑 Classes', 'Starting attributes and gear for player characters, companions and NPCs. Attributes left blank use the starting value.');
    const armory = buildRuleset(R()).create.armory();
    const weapons = [['', '(none)'], ...Object.entries(armory).filter(([, v]) => v.slot === 'weapon').map(([k, v]) => [k, v.name])];
    const armors = [['', '(none)'], ...Object.entries(armory).filter(([, v]) => v.slot === 'armor').map(([k, v]) => [k, v.name])];
    const list = h('div', {});
    R().classes.forEach((c, i) => {
      const card = h('div', { class: 'card' });
      card.append(h('div', { class: 'cardhead' },
        h('input', { type: 'text', value: c.label, class: 'grow', placeholder: 'Class name',
          oninput: (e) => { R().classes[i].label = e.target.value; ui.changed(false); } }),
        h('code', {}, c.id),
        h('label', { class: 'dim' }, 'weapon '), select(weapons, () => c.weapon ?? '', (v) => { R().classes[i].weapon = v || undefined; }),
        h('label', { class: 'dim' }, 'armor '), select(armors, () => c.armor ?? '', (v) => { R().classes[i].armor = v || undefined; }),
        h('button', { class: 'danger', disabled: R().classes.length <= 1, onclick: () => {
          if (!confirm(`Remove the class "${c.label}"? Characters using it get the first class.`)) return;
          R().classes.splice(i, 1); ui.changed(true);
        } }, 'Remove')));
      const attrs = h('div', { class: 'inline' });
      for (const a of R().attributes) {
        attrs.append(h('label', { class: 'dim' }, a.label),
          h('input', { type: 'number', style: 'width:72px', value: c.attributes?.[a.id] ?? '', placeholder: String(a.default),
            oninput: (e) => {
              const cl = R().classes[i];
              cl.attributes ??= {};
              if (e.target.value === '') delete cl.attributes[a.id]; else cl.attributes[a.id] = Number(e.target.value);
              ui.changed(false); refreshLive();
            } }));
      }
      card.append(attrs);
      list.append(card);
    });
    list.append(h('button', { onclick: () => {
      const name = prompt('Name of the class:', 'Ranger');
      if (!name) return;
      let id = slug(name, 'class');
      for (let n = 2; R().classes.some((c) => c.id === id); n++) id = `${slug(name, 'class')}_${n}`;
      R().classes.push({ id, label: name, attributes: {} });
      ui.changed(true);
    } }, '+ Add class'));
    sec.append(list);
    return sec;
  }

  // ------------------------------------------------------------ dice tester
  function testerSection() {
    const r = R();
    tester.bonus ??= r.style === 'under' ? (r.attributes[0]?.default ?? 10) : r.style === 'pool' || r.style === 'highest' ? 3 : 2;
    tester.dc ??= r.dc;
    const sec = section('🎯 Dice tester', 'Rolls the attack 2,000 times to show the odds. Change the numbers to see how bonuses and difficulty matter.');
    const skillLabel = r.style === 'under' ? 'Skill' : r.style === 'pool' || r.style === 'highest' ? 'Dice in the pool' : 'Bonus';
    const dcLabel = r.style === 'over' ? 'Target number' : r.style === 'pool' ? 'Hits needed' : 'Difficulty';
    const once = h('span', { class: 'dim' });
    sec.append(h('div', { class: 'inline' },
      h('label', {}, skillLabel), h('input', { type: 'number', style: 'width:80px', value: tester.bonus, oninput: (e) => { tester.bonus = Number(e.target.value); refreshLive(); } }),
      h('label', {}, dcLabel), h('input', { type: 'number', style: 'width:80px', value: tester.dc, oninput: (e) => { tester.dc = Number(e.target.value); refreshLive(); } }),
      h('button', { onclick: () => {
        try {
          const e = new Engine({ ruleset: buildRuleset(R()) });
          const res = e.check('attack', { bonus: tester.bonus, dc: tester.dc });
          once.textContent = `${res.rolls.map((x) => `${x.expr} → [${x.dice.join(', ')}]`).join(' ')} = ${res.total} → ${res.outcome}`;
        } catch (err) { once.textContent = `⚠ ${err.message}`; }
      } }, '🎲 Roll once'), once));
    live.tester = h('div', {}, testerResults());
    sec.append(live.tester);
    return sec;
  }

  function testerResults() {
    try {
      const r = normalizeRules(R());
      const res = simulate(r, Engine, { bonus: tester.bonus ?? 0, dc: tester.dc ?? r.dc });
      const order = ['critical', 'strong', 'success', 'partial', 'failure', 'miss', 'fumble'];
      const colors = { critical: '#5cc46a', strong: '#5cc46a', success: '#8fbf6a', partial: '#e0c070', failure: '#c07a5a', miss: '#c07a5a', fumble: '#e05a4a' };
      const bars = order.filter((o) => res.outcomes[o]).map((o) => h('div', { class: 'barrow' },
        h('span', { class: 'barlabel' }, o), h('span', { class: 'bar', style: `width:${Math.max(1, res.outcomes[o] * 100) * 3}px;background:${colors[o]}` }),
        h('span', {}, `${(res.outcomes[o] * 100).toFixed(1)}%`)));
      // chance of success for nearby difficulties
      const step = r.die >= 100 && r.style === 'under' ? 10 : 1;
      const dcs = [-3, -2, -1, 0, 1, 2, 3].map((d) => (tester.dc ?? r.dc) + d * step).filter((d) => d >= 0);
      const row = dcs.map((dc) => {
        const s = simulate(r, Engine, { bonus: tester.bonus ?? 0, dc, times: 600 });
        return h('td', { class: dc === tester.dc ? 'cur' : '' }, `${Math.round(s.success * 100)}%`);
      });
      return h('div', {},
        h('p', {}, h('b', {}, `${(res.success * 100).toFixed(1)}%`), ' succeed (any hit)'),
        ...bars,
        h('table', { class: 'stats' }, h('tr', {}, h('th', {}, 'Difficulty'), ...dcs.map((dc) => h('th', { class: dc === tester.dc ? 'cur' : '' }, String(dc)))),
          h('tr', {}, h('th', {}, 'Success'), ...row)));
    } catch (err) {
      return h('p', { class: 'err' }, `⚠ ${err.message}`);
    }
  }

  // ------------------------------------------------------------ preview & problems
  function previewSection() {
    return h('details', {}, h('summary', {}, 'Preview: the rules data saved with your game'),
      h('div', { class: 'preview' }, JSON.stringify(normalizeRules(R()), null, 2)));
  }

  function problemsView() {
    const list = rulesProblems(R(), Engine);
    if (!list.length) return [h('div', { class: 'ok' }, '✔ These rules work.')];
    return list.map((p) => h('div', { class: 'err' }, `⚠ ${p}`));
  }

  function section(title, help) {
    return h('section', { class: 'rulesec' }, h('h3', {}, title), help ? h('p', { class: 'help' }, help) : null);
  }

  return { rulesEditor, reset: () => { tester.bonus = null; tester.dc = null; } };
}
