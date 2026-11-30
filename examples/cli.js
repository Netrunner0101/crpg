#!/usr/bin/env node
/**
 * Terminal front-end for the sample adventure.
 *
 *   node examples/cli.js              play
 *   node examples/cli.js --seed 42    reproducible dice
 *   node examples/cli.js --ruleset pool --difficulty story
 *   node examples/cli.js --module my-game.json     (a game exported from the Creator)
 *       rulesets: heroic (default), pool · difficulty: story, easy, normal, hard
 *
 * This file is only a *view*. All game logic lives in the engine and in
 * examples/adventure/ashfall.json, and the browser demo uses the same engine.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, argv } from 'node:process';
import { Engine, validateModule, sheet } from '../src/index.js';
import { rulesets, rulesetFor } from '../rulesets/index.js';
import { rulesetId as rulesetAlias } from '../src/create/migrate.js';
import { loadAdventure, SUPPORTED } from './adventure/index.js';

const seedArg = argv.indexOf('--seed');
const seed = seedArg > 0 ? Number(argv[seedArg + 1]) : undefined;
const arg = (name, dflt) => (argv.indexOf(name) > 0 ? argv[argv.indexOf(name) + 1] : dflt);
// --module my-game.json plays a module exported from the Creator (tools/creator)
const modulePath = arg('--module', null);
const customModule = modulePath ? JSON.parse(readFileSync(modulePath, 'utf8')) : null;
const rulesetId = rulesetAlias(customModule?.ruleset ?? arg('--ruleset', 'heroic'));
const difficulty = arg('--difficulty', 'normal');
if (!customModule && !SUPPORTED.includes(rulesetId)) {
  console.error(`Unknown ruleset "${rulesetId}". Choose one of: ${SUPPORTED.join(', ')}`);
  process.exit(1);
}
const SAVE_FILE = `crpg-save-${customModule ? customModule.id : rulesetId}.json`;

const engine = new Engine({ ruleset: customModule ? rulesetFor(customModule) : rulesets[rulesetId], seed, difficulty });
if (customModule) engine.loadModule(customModule);
else await loadAdventure(engine, (f) => JSON.parse(readFileSync(new URL(`./adventure/${f}`, import.meta.url), 'utf8')));
const problems = validateModule(engine);
if (problems.length) {
  console.error('Content problems:\n  ' + problems.join('\n  '));
  process.exit(1);
}

const log = [];
engine.events.on('log', ({ text, kind }) => log.push({ text, kind }));
engine.newGame();

// ------------------------------------------------------------ rendering
const C = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m',
  hex(h) {
    const n = parseInt(h.slice(1), 16);
    return `\x1b[38;2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}m`;
  },
};
const KIND_COLOR = { damage: '#e74c3c', heal: '#2ecc71', roll: '#7f8c8d', quest: '#f1c40f', loot: '#f5b041', xp: '#af7ac5', level: '#af7ac5', combat: '#ec7063', condition: '#5dade2' };

function renderMap() {
  const w = engine.world;
  if (!w.map) return '';
  const rows = [];
  for (let y = 0; y < w.height; y++) {
    let line = '';
    for (let x = 0; x < w.width; x++) {
      const ents = w.entitiesOnMap(x, y).filter((e) => !e.isDefeated);
      const ent = ents.find((e) => e === engine.leader) ?? ents[0];
      if (ent) {
        const cur = engine.combat?.current === ent;
        line += (ent.color ? C.hex(ent.color) : '') + (cur ? C.bold + '\x1b[4m' : '') + ent.glyph + C.reset;
      } else {
        const t = w.tileAt(x, y);
        line += (t.color ? C.hex(t.color) : C.dim) + (t.glyph ?? '?') + C.reset;
      }
    }
    rows.push(line);
  }
  return `${C.bold}${w.map.name}${C.reset}\n${rows.join('\n')}`;
}

function bar(cur, max, width = 10) {
  const n = Math.max(0, Math.round((cur / Math.max(1, max)) * width));
  return '█'.repeat(n) + '░'.repeat(width - n);
}

function renderParty() {
  return engine.party.map((p) => {
    const cond = p.conditions.length ? ` [${p.conditions.map((c) => c.id).join(', ')}]` : '';
    const sh = sheet(engine, p);
    const bars = sh.bars.map((b) => `${b.label} ${bar(b.value, b.max)} ${b.value}/${b.max}`).join('  ');
    const stats = sh.stats.map((st) => `${st.label} ${st.value}`).join('  ');
    return `${C.bold}${p.name}${C.reset} L${p.level}  ${bars}  ${stats}${cond}`;
  }).join('\n');
}

function renderLog(n = 8) {
  return log.slice(-n).map((l) => (KIND_COLOR[l.kind] ? C.hex(KIND_COLOR[l.kind]) : '') + l.text + C.reset).join('\n');
}

function screen(extra = '') {
  stdout.write('\x1b[2J\x1b[H');
  console.log(renderMap());
  console.log(`\n${C.dim}${engine.ruleset.name} · ${engine.difficulty.label}${C.reset}\n` + renderParty());
  const clocks = Object.values(engine.state.clocks ?? {}).filter((c) => !c.done);
  if (clocks.length) console.log(clocks.map((c) => `◔ ${c.label} ${'■'.repeat(c.filled)}${'□'.repeat(c.segments - c.filled)}`).join('   '));
  console.log(`\n${C.dim}─── log ───${C.reset}\n${renderLog()}`);
  if (extra) console.log('\n' + extra);
}

// ------------------------------------------------------------ input
const rl = createInterface({ input: stdin, output: stdout });
const DIRS = { w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], q: [-1, -1], e: [1, -1], z: [-1, 1], c: [1, 1] };

const lines = rl[Symbol.asyncIterator](); // buffered, so pasted/piped input isn't lost
async function ask(prompt) {
  stdout.write(`${C.bold}> ${C.reset}${prompt}`);
  const { value, done } = await lines.next();
  if (done) { rl.close(); process.exit(0); }
  return value.trim().toLowerCase();
}

async function dialogueTurn() {
  const v = engine.dialogue.view();
  const lines = [`${C.hex('#f5cba7')}${v.speaker}:${C.reset} ${v.text}`];
  v.options.forEach((o, i) => lines.push(`  ${o.disabled ? C.dim : ''}${i + 1}. ${o.text}${C.reset}`));
  screen(lines.join('\n'));
  if (!v.options.length) {
    await ask('(enter to continue) ');
    engine.dialogue.continue();
    return;
  }
  const n = Number(await ask('choose: ')) - 1;
  const opt = v.options[n];
  if (opt && !opt.disabled) engine.dialogue.choose(opt.index);
}

async function combatTurn() {
  const combat = engine.combat;
  combat.runAI(); // let monsters (and anyone not player-controlled) act
  if (!engine.combat) return;
  const actor = combat.current;
  const pools = Object.entries(combat.pool(actor)).map(([k, v]) => `${k}:${v}`).join(' ');
  const acts = combat.actionsFor(actor);
  const lines = [
    `${C.bold}Round ${combat.round}: ${actor.name}'s turn${C.reset}  (${pools})`,
    ...acts.map((a, i) => `  ${a.usable ? '' : C.dim}${i + 1}. ${a.def.name}${a.usable ? '' : ` (${a.reason})`}${C.reset}`),
    `  wasd/qezc: step   i: use item   auto: let AI play this turn   end: end turn`,
  ];
  screen(lines.join('\n'));
  const cmd = await ask('');
  try {
    if (cmd === 'end' || cmd === '') return combat.endTurn();
    if (cmd === 'auto') {
      const brain = engine.ai.get(actor.ai ?? 'basic');
      brain(engine, combat, actor);
      if (engine.combat && combat.current === actor) combat.endTurn();
      return;
    }
    if (DIRS[cmd]) {
      const [dx, dy] = DIRS[cmd];
      return void combat.moveTo(actor, actor.position.x + dx, actor.position.y + dy);
    }
    if (cmd === 'i') {
      const usable = actor.inventory.filter((s) => engine.items.get(s.id).use);
      if (!usable.length) return log.push({ text: 'Nothing usable.' });
      screen(usable.map((s, i) => `  ${i + 1}. ${engine.items.get(s.id).name} ×${s.qty}`).join('\n'));
      const n = Number(await ask('item: ')) - 1;
      if (usable[n]) combat.useItem(actor, usable[n].id, actor);
      return;
    }
    const a = acts[Number(cmd) - 1];
    if (!a) return;
    if (!a.usable) return log.push({ text: `Can't: ${a.reason}` });
    let target = null;
    if (!['self', 'none'].includes(a.def.target ?? 'enemy')) {
      const targets = combat.targetsFor(actor, a.def);
      if (targets.length === 1) target = targets[0];
      else {
        screen(targets.map((t, i) => `  ${i + 1}. ${t.name} (${sheet(engine, t).stats.map((st) => `${st.label} ${st.value}`).join(', ')})`).join('\n'));
        target = targets[Number(await ask('target: ')) - 1];
        if (!target) return;
      }
    }
    combat.perform(actor, a.id, target);
  } catch (err) {
    log.push({ text: `⚠ ${err.message}` });
  }
}

async function exploreTurn() {
  screen(`${C.dim}wasd/qezc: move   i: inventory   j: journal   save / load   x: quit${C.reset}`);
  const cmd = await ask('');
  if (DIRS[cmd]) return void engine.world.moveParty(...DIRS[cmd]);
  if (cmd === 'x' || cmd === 'quit') return 'quit';
  if (cmd === 'save') {
    writeFileSync(SAVE_FILE, JSON.stringify(engine.save()));
    return log.push({ text: `Saved to ${SAVE_FILE}` });
  }
  if (cmd === 'load' && existsSync(SAVE_FILE)) {
    engine.load(JSON.parse(readFileSync(SAVE_FILE, 'utf8')));
    return log.push({ text: 'Loaded.' });
  }
  if (cmd === 'j') {
    const lines = Object.entries(engine.state.quests).map(([id, q]) => {
      const def = engine.quests.get(id);
      return `${q.done ? '✔' : '•'} ${def.name}: ${def.stages[q.stage].text}`;
    });
    screen(lines.join('\n') || 'No quests yet.');
    return ask('(enter) ');
  }
  if (cmd === 'i') {
    const stacks = engine.party.flatMap((p) => p.inventory.map((s) => ({ p, s })));
    screen(stacks.map(({ p, s }, i) => {
      const def = engine.items.get(s.id);
      const eq = Object.values(p.equipment).includes(s.id) ? ' (equipped)' : '';
      return `  ${i + 1}. ${p.name}: ${def.name} ×${s.qty}${eq}${def.use ? '  [usable]' : ''}`;
    }).join('\n') + '\nNumber to use or equip, enter to close.');
    const pick = stacks[Number(await ask('')) - 1];
    if (!pick) return;
    const def = engine.items.get(pick.s.id);
    try {
      if (def.use) engine.useItem(pick.p, pick.s.id, pick.p);
      else if (def.slot) { pick.p.equip(pick.s.id); log.push({ text: `${pick.p.name} equips ${def.name}.` }); }
    } catch (err) { log.push({ text: `⚠ ${err.message}` }); }
  }
}

// ------------------------------------------------------------ main loop
for (;;) {
  if (engine.party.every((p) => p.isDefeated)) {
    screen(`${C.hex('#e74c3c')}${C.bold}Your party has fallen. Game over.${C.reset}`);
    break;
  }
  let r;
  if (engine.dialogue.active) await dialogueTurn();
  else if (engine.combat) await combatTurn();
  else r = await exploreTurn();
  if (r === 'quit') break;
}
rl.close();
