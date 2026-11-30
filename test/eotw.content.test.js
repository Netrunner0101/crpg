// EndOfTheWorld content checklist: what the design document asks for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame } from '../games/endoftheworld/index.js';

const COMPANIONS = ['dex', 'roxy', 'candy', 'rex', 'skyler', 'gerald'];
const engineP = createGame({ seed: 1 });

test('six companions: 2 synergy tags, a support partner, a personal quest and 8-10 banter lines each', async () => {
  const engine = await engineP;
  for (const id of COMPANIONS) {
    const t = engine.resolveTemplate(id);
    assert.equal(t.meta.synergyTags.length, 2, id);
    assert.ok(COMPANIONS.includes(t.meta.supportPartner), `${id} partner`);
    assert.ok(engine.quests.has(t.meta.personalQuest), `${id} personal quest`);
    assert.ok(t.meta.banter.length >= 8 && t.meta.banter.length <= 10, `${id}: ${t.meta.banter.length} banter lines`);
  }
  const classes = COMPANIONS.map((id) => ['techsoldier', 'smoothblade', 'medic', 'hypecaster'].find((c) => engine.resolveTemplate(id).tags.includes(c)));
  assert.deepEqual(classes, ['techsoldier', 'smoothblade', 'medic', 'techsoldier', 'hypecaster', 'medic']);
});

test('30 death lines tagged by cause, and 20+ jokey flavor items', async () => {
  const engine = await engineP;
  const lines = JSON.parse(readFileSync(new URL('../games/endoftheworld/content/death_lines.json', import.meta.url), 'utf8')).lines;
  assert.equal(lines.length, 30);
  assert.deepEqual([...new Set(lines.map((l) => l.cause))], ['ballistic', 'fire', 'radiation', 'embarrassment', 'bleeding_out', 'generic']);
  const flavor = engine.items.all().filter((i) => i.description && !i.slot && !i.use && !i.clue && i.value !== undefined && i.stackable);
  assert.ok(flavor.length >= 20, `${flavor.length} flavor items`);
  for (const id of ['energy_drink', 'canned_beans', 'mystery_meat', 'pipe_pistol', 'scrap_rifle', 'tactical_baton', 'prop_sword', 'flame_prop', 'riot_gear', 'costume_armor']) assert.ok(engine.items.has(id), id);
  assert.equal(engine.items.all().filter((i) => i.clue).length, 4, 'four scientist clues');
});

test('enemies by tier and the five bosses, with level, HP, attack and resist/weak tags', async () => {
  const engine = await engineP;
  const tiers = [['bunker_rat', 'malfunctioning_turret', 'rabid_fanboy'],
    ['political_thug', 'stuntman_gone_wrong', 'troll_swarm', 'fort_bytes_recruit'],
    ['mutant_subscriber', 'security_drone', 'tech_sergeant'],
    ['blustermans_bodyguard', 'cutts_director_bot', 'kayleighs_mutant_mob', 'general_hack', 'last_scientist']];
  for (const list of tiers) for (const id of list) {
    const t = engine.resolveTemplate(id);
    assert.ok(t.level >= 1 && t.attributes.fixed_hp > 0 && t.equipment.weapon, id);
  }
  for (const id of ['malfunctioning_turret', 'security_drone', 'cutts_director_bot']) assert.ok(engine.resolveTemplate(id).tags.includes('weak_energy'), `${id}: robots are weak to energy`);
  assert.equal(engine.items.get(engine.resolveTemplate('troll_swarm').equipment.weapon).damageType, 'embarrassment');
});

test('seven maps at the sizes and lights of the design, each with spawns, exits, triggers and props', async () => {
  const engine = await engineP;
  const want = { bunker101: [20, 16, 'dungeon'], podium: [40, 30, 'day'], reelsville: [36, 28, 'dusk'], clickburg: [32, 24, 'night'],
    fortbytes: [36, 28, 'dungeon'], lab: [30, 24, 'cave'], facility: [36, 28, 'storm'] };
  for (const [id, [w, h, light]] of Object.entries(want)) {
    const m = engine.maps.get(id);
    assert.equal(m.layout.length, h, `${id} height`);
    assert.ok(m.layout.every((r) => r.length === w), `${id} width`);
    assert.equal(m.light, light, `${id} light`);
    const legend = Object.values(m.legend);
    assert.ok(legend.some((e) => e?.start), `${id} spawn point`);
    assert.ok(legend.some((e) => e?.spawn?.template === 'prop_travel_post'), `${id} exit (bus stop)`);
    assert.ok((m.triggers ?? []).length + legend.filter((e) => e?.trigger).length > 0, `${id} triggers`);
    assert.ok(legend.some((e) => String(e?.spawn?.template ?? e?.spawn ?? '').startsWith('prop_')), `${id} props`);
  }
});
