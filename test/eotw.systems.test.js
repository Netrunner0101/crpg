// EndOfTheWorld systems: reputation, persuasion points, funny deaths,
// synergy, shops and recruitment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../games/endoftheworld/index.js';
import { MAX_PARTY, MAX_ACTIVE } from '../games/endoftheworld/systems/recruitment.js';

/** A started game, standing in Bunker 101. */
async function game(seed = 1) {
  const engine = await createGame({ seed });
  engine.newGame();
  return engine;
}

/** Save to JSON and load into a fresh engine. */
async function reload(engine) {
  const saved = JSON.parse(JSON.stringify(engine.save()));
  const again = await createGame({ seed: 99 });
  again.load(saved);
  return again;
}

function recruit(engine, ...ids) {
  return ids.map((id) => {
    const e = engine.entities.get(id) ?? engine.createEntity(id, { id });
    engine.runEffects([{ type: 'joinParty' }], { self: engine.leader, target: e });
    return e;
  });
}

// ------------------------------------------------------------------ reputation
test('reputation: four factions from -10 to +10, standings, effect and formula', async () => {
  const engine = await game();
  const { rep } = engine.eotw;
  assert.deepEqual(rep.all(), { politicians: 0, cinema: 0, influencers: 0, techsoldiers: 0 });
  engine.runEffects([{ type: 'rep', faction: 'cinema', amount: 3 }]);
  assert.equal(engine.eval("rep('cinema')"), 3);
  assert.equal(rep.standing('cinema'), 'neutral');
  rep.add('cinema', 20);
  assert.equal(rep.get('cinema'), 10);
  assert.equal(engine.eval("friendly('cinema')"), true);
  rep.add('influencers', -7);
  assert.equal(rep.standing('influencers'), 'hostile');
  assert.equal(engine.eval("hostile('influencers') && rep('influencers') <= -5"), true);
  rep.add('influencers', -50);
  assert.equal(rep.get('influencers'), -10);
  assert.throws(() => rep.add('scientists', 1), /Unknown faction/);
  const again = await reload(engine);
  assert.equal(again.eotw.rep.get('cinema'), 10);
  assert.equal(again.eotw.rep.get('influencers'), -10);
});

test('reputation: a condition can gate a dialogue option', async () => {
  const engine = await game();
  engine.loadModule({ dialogues: { vip: { start: 'a', nodes: { a: { text: 'Hi.', options: [
    { text: 'VIP entrance', if: "friendly('cinema')" }, { text: 'Bye', end: true }] } } } } });
  engine.dialogue.start('vip', { self: engine.leader });
  assert.equal(engine.dialogue.view().options.length, 1);
  engine.dialogue.end();
  engine.eotw.rep.add('cinema', 5);
  engine.dialogue.start('vip', { self: engine.leader });
  assert.equal(engine.dialogue.view().options.length, 2);
});

// ------------------------------------------------------------------ persuasion points
test('persuasion points: earned, spent for +2 on persuasion or deceit only, separate from coin', async () => {
  const engine = await game(4);
  const { pp } = engine.eotw;
  const coin = engine.leader.count('coin');
  assert.equal(pp.spend(), false, 'nothing to spend');
  engine.runEffects([{ type: 'pp', amount: 2 }]);
  assert.equal(engine.eval('pp()'), 2);
  assert.equal(engine.leader.count('coin'), coin);

  const roll = (id) => engine.check(id, { self: engine.leader, dc: 10 });
  const base = (r) => r.rolls[0].total + engine.leader.stat(r.check);
  engine.runEffects([{ type: 'spendPP' }]);
  assert.equal(pp.count(), 1);
  const tech = roll('tech'); // other checks do not use the bonus
  assert.equal(tech.total, tech.rolls[0].total + engine.leader.stat('tech'));
  const boosted = roll('persuasion');
  assert.equal(boosted.total, base(boosted) + 2);
  const plain = roll('persuasion');
  assert.equal(plain.total, base(plain), 'the bonus is used up');
  pp.spend();
  const deceit = roll('deceit');
  assert.equal(deceit.total, base(deceit) + 2);
  assert.equal(pp.count(), 0);
  pp.add(3);
  const again = await reload(engine);
  assert.equal(again.eotw.pp.count(), 3);
});

// ------------------------------------------------------------------ funny deaths
test('funny deaths: a line for the cause, 30 lines, enemies quip about 20% of the time', async () => {
  const engine = await game(5);
  const shown = [];
  engine.events.on('eotw:deathline', (d) => shown.push(d));
  const rat = engine.createEntity('bunker_rat');
  engine.runEffects([{ type: 'damage', amount: '99', damageType: 'fire' }], { target: rat });
  assert.equal(shown.length, 1);
  assert.equal(shown[0].cause, 'fire');
  assert.ok(shown[0].line.includes('Bunker Rat'), shown[0].line);

  const robot = engine.createEntity('security_drone');
  engine.runEffects([{ type: 'damage', amount: '200', damageType: 'energy' }], { target: robot });
  assert.equal(shown[1].cause, 'generic', 'energy has no lines of its own');

  // the hero bleeds out
  const hero = engine.leader;
  hero.resources.hp = 0;
  hero.attributes.bleed = 3;
  engine.scripts.get('eotw.bleedCheck')(engine, { self: hero });
  assert.equal(shown[2].cause, 'bleeding_out');
  assert.equal(shown[2].quip, null, 'heroes do not quip');

  let quips = 0;
  for (let i = 0; i < 400; i++) {
    const t = engine.createEntity('political_thug');
    engine.runEffects([{ type: 'damage', amount: '999', damageType: 'ballistic' }], { target: t });
  }
  for (const d of shown.slice(3)) if (d.quip) quips += 1;
  assert.ok(quips > 50 && quips < 120, `quipped ${quips}/400`);
});

// ------------------------------------------------------------------ synergy
test('synergy: adjacent partners +1 to hit, bonded pairs get edge', async () => {
  const engine = await game(6);
  const [dex, rex, skyler] = recruit(engine, 'dex', 'rex', 'skyler');
  const fight = engine.startCombat({ enemies: [{ template: 'political_thug', x: 5, y: 12 }] });
  const thug = fight.sides.enemy[0];
  // dex and rex share 'military' and are each other's support partners
  engine.world.place(dex, 3, 12); engine.world.place(rex, 3, 13); engine.world.place(skyler, 1, 9);
  engine.world.place(engine.leader, 5, 9);
  const base = dex.stat('atk_bonus') - 1;
  assert.equal(dex.stat('atk_bonus'), base + 1);
  engine.world.place(rex, 6, 9);
  assert.equal(dex.stat('atk_bonus'), base, 'no partner adjacent');
  // skyler (fame, tech) is a partner of dex (tech) but not bonded
  engine.world.place(skyler, 3, 13);
  assert.equal(dex.stat('atk_bonus'), base + 1);
  assert.equal(engine.eotw.synergy.bondedNear(dex), null);
  engine.world.place(skyler, 1, 9);
  engine.world.place(rex, 3, 13);
  assert.equal(engine.eotw.synergy.bondedNear(dex), rex);
  // the bonded pair attacks with edge
  const checks = [];
  engine.events.on('check', (c) => checks.push(c));
  engine.world.place(dex, 4, 12);
  fight.order.splice(fight.order.indexOf(dex), 1);
  fight.order.splice(fight.index, 0, dex);
  fight.refillPools(dex);
  fight.perform(dex, 'attack', thug);
  assert.ok(checks.at(-1).vars.edge >= 1, 'edge from the bonded partner');
  assert.ok(!dex.tags.has('edge_attacks'), 'the edge is only lent for one attack');
});

test('synergy: support ranks C, B, A after shared fights; A unlocks Combo Strike; ranks are saved', async () => {
  const engine = await game(7);
  const [dex, rex] = recruit(engine, 'dex', 'rex');
  const { synergy } = engine.eotw;
  assert.equal(synergy.rank('dex', 'rex'), null);
  const win = () => {
    const f = engine.startCombat({ enemies: ['bunker_rat'] });
    for (const e of f.sides.enemy) e.resources.hp = 0;
    f.checkEnd();
  };
  win();
  assert.equal(synergy.rank(dex, rex), 'C');
  win(); win();
  assert.equal(synergy.rank('rex', 'dex'), 'B');
  for (let i = 0; i < 3; i++) win();
  assert.equal(engine.eval("supportRank('dex', 'rex')"), 'A');

  const f = engine.startCombat({ enemies: [{ template: 'political_thug', x: 5, y: 12 }] });
  engine.world.place(dex, 4, 12); engine.world.place(rex, 4, 13);
  f.order.splice(f.order.indexOf(dex), 1);
  f.order.splice(f.index, 0, dex);
  f.refillPools(dex);
  assert.ok(f.actionsFor(dex).find((a) => a.id === 'combo_strike').usable);
  f.perform(dex, 'combo_strike', f.sides.enemy[0]);
  assert.ok(!engine.eval('comboReady(self)', { self: dex }), 'once per fight');

  const again = await reload(engine);
  assert.equal(again.eotw.synergy.rank('dex', 'rex'), 'A');
});

// ------------------------------------------------------------------ shops
async function shopGame(seed = 8) {
  const engine = await game(seed);
  engine.loadModule({ templates: { test_vendor: { name: 'Vendor', faction: 'neutral', ai: 'passive',
    items: [{ id: 'riot_gear', qty: 1 }, { id: 'energy_drink', qty: 5 }, { id: 'coin', qty: 40 }],
    meta: { shop: { buyMult: 1.5, sellMult: 0.5, faction: 'cinema' } } } } });
  const vendor = engine.createEntity('test_vendor', { id: 'vendor' });
  return { engine, vendor, shops: engine.eotw.shops };
}

test('shops: prices from value, buyMult, sellMult, charm and reputation', async () => {
  const { engine, vendor, shops } = await shopGame();
  const hero = engine.leader;
  hero.attributes.charm = 0;
  assert.equal(shops.buyPrice(vendor, 'riot_gear'), Math.ceil(160 * 1.5));
  assert.equal(shops.sellPrice(vendor, 'riot_gear'), 80);
  hero.attributes.charm = 4; // −20% to buy, +20% to sell
  assert.equal(shops.buyPrice(vendor, 'riot_gear'), Math.ceil(160 * 1.5 * 0.8));
  assert.equal(shops.sellPrice(vendor, 'riot_gear'), Math.floor(160 * 0.5 * 1.2));
  engine.eotw.rep.add('cinema', 5); // friendly: another −20% / +20%
  assert.equal(shops.buyPrice(vendor, 'riot_gear'), Math.ceil(160 * 1.5 * 0.8 * 0.8));
  assert.equal(engine.eval("price(target, 'riot_gear')", { target: vendor }), shops.buyPrice(vendor, 'riot_gear'));
  hero.attributes.charm = 20; // charm caps at −30%, and selling never pays more than buying
  assert.equal(shops.buyPrice(vendor, 'energy_drink'), Math.ceil(25 * 1.5 * 0.7 * 0.8));
  assert.ok(shops.sellPrice(vendor, 'energy_drink') < shops.buyPrice(vendor, 'energy_drink'));
});

test('shops: buying, insufficient funds, out of stock, hostile vendors', async () => {
  const { engine, vendor, shops } = await shopGame(9);
  const hero = engine.leader;
  hero.attributes.charm = 0;
  hero.removeItem('coin', hero.count('coin'));
  hero.addItem('coin', 100);
  const drinks = hero.count('energy_drink');
  assert.deepEqual(shops.buy(vendor, 'riot_gear'), { ok: false, reason: 'insufficient_funds', price: 240 });
  assert.equal(hero.count('coin'), 100);
  const r = shops.buy(vendor, 'energy_drink');
  assert.deepEqual(r, { ok: true, price: 38 });
  assert.equal(hero.count('coin'), 62);
  assert.equal(hero.count('energy_drink'), drinks + 1);
  assert.equal(vendor.count('energy_drink'), 4);
  assert.equal(vendor.count('coin'), 78);
  assert.equal(shops.buy(vendor, 'scrap_rifle').reason, 'out_of_stock');
  engine.eotw.rep.add('cinema', -5);
  assert.equal(shops.buy(vendor, 'energy_drink').reason, 'hostile');
  assert.equal(engine.eval("canBuy(target, 'energy_drink')", { target: vendor }), false);
});

test('shops: selling, equipped gear, broke vendors and barter', async () => {
  const { engine, vendor, shops } = await shopGame(10);
  const hero = engine.leader;
  hero.attributes.charm = 0;
  hero.addItem('nft_printout', 1);
  assert.equal(shops.sell(vendor, 'nft_printout').reason, 'no_value', 'worth 1 coin: half of nothing');
  hero.addItem('vhs_tape', 1);
  assert.deepEqual(shops.sell(vendor, 'vhs_tape'), { ok: true, price: 5 });
  assert.equal(shops.sell(vendor, hero.equipment.armor).reason, 'equipped');
  hero.addItem('power_suit', 1);
  assert.equal(shops.sell(vendor, 'power_suit').reason, 'vendor_broke');
  // barter: a power suit (sells for 200) for the riot gear (costs 240)? Not enough.
  assert.equal(shops.barter(vendor, ['power_suit'], ['riot_gear']).reason, 'uneven');
  hero.addItem('oscar_knockoff', 4);
  // 200 + 3 × 12 = 236 < 240; a fourth statuette makes it 248
  assert.equal(shops.barter(vendor, ['power_suit', 'oscar_knockoff', 'oscar_knockoff', 'oscar_knockoff'], ['riot_gear']).offered, 236);
  const r = shops.barter(vendor, ['power_suit', 'oscar_knockoff', 'oscar_knockoff', 'oscar_knockoff', 'oscar_knockoff'], ['riot_gear']);
  assert.equal(r.ok, true);
  assert.ok(hero.hasItem('riot_gear'));
  assert.ok(!hero.hasItem('power_suit'));
  assert.ok(vendor.hasItem('power_suit'));
});

test('shops: stock and wallets survive save/load', async () => {
  const { engine, vendor, shops } = await shopGame(11);
  engine.world.place(vendor, 5, 10);
  engine.leader.addItem('coin', 100);
  assert.equal(shops.buy(vendor, 'energy_drink').ok, true);
  const coins = engine.leader.count('coin');
  const again = await reload(engine);
  const v2 = again.entity('vendor');
  assert.equal(v2.count('energy_drink'), 4);
  assert.equal(again.leader.count('coin'), coins);
  assert.equal(again.eotw.shops.buy(v2, 'energy_drink').ok, true);
  assert.equal(v2.count('energy_drink'), 3);
});

// ------------------------------------------------------------------ recruitment
test('recruitment: 8 slots, the first 4 active, the 9th refused', async () => {
  const engine = await game(12);
  const ids = ['dex', 'roxy', 'candy', 'rex', 'skyler', 'gerald', 'bg_guy'];
  recruit(engine, ...ids);
  assert.equal(engine.party.length, MAX_PARTY);
  const { party } = engine.eotw;
  assert.deepEqual(party.active().map((p) => p.id), ['hero', 'dex', 'roxy', 'candy']);
  assert.deepEqual(party.reserve().map((p) => p.id), ['rex', 'skyler', 'gerald', 'bg_guy']);
  for (const r of party.reserve()) assert.equal(r.position, null, `${r.id} waits off the map`);
  for (const a of party.active()) assert.ok(a.position, `${a.id} is on the map`);
  const full = [];
  engine.events.on('party:full', (p) => full.push(p.entity.id));
  const ninth = engine.createEntity('bg_guy', { id: 'bg_guy_2' });
  engine.runEffects([{ type: 'joinParty' }], { self: engine.leader, target: ninth });
  assert.equal(engine.party.length, MAX_PARTY);
  assert.deepEqual(full, ['bg_guy_2']);
  assert.equal(engine.eval('partySize()'), 8);
  assert.equal(engine.eval('activeCount()'), MAX_ACTIVE);
});

test('recruitment: joining on Hard does not keep the enemy HP bonus', async () => {
  const engine = await game(14);
  assert.equal(engine.leader.resources.hp, engine.leader.resourceMax('hp'));
  const [rex] = recruit(engine, 'rex');
  assert.equal(rex.resources.hp, rex.resourceMax('hp'));
});

test('recruitment: only active members fight; activate, bench and swap', async () => {
  const engine = await game(13);
  recruit(engine, 'dex', 'roxy', 'candy', 'rex', 'skyler');
  const { party } = engine.eotw;
  const fight = engine.startCombat({ enemies: ['bunker_rat'] });
  assert.deepEqual(fight.sides.party.map((p) => p.id).sort(), ['candy', 'dex', 'hero', 'roxy']);
  assert.ok(!fight.order.some((e) => e.id === 'rex' || e.id === 'skyler'));
  while (engine.combat) engine.combat.runAI({ includePlayers: true });

  party.activate('skyler');
  assert.deepEqual(party.active().map((p) => p.id), ['hero', 'dex', 'roxy', 'skyler']);
  assert.ok(engine.entity('skyler').position);
  assert.equal(engine.entity('candy').position, null);
  party.swap('dex', 'rex');
  assert.deepEqual(party.active().map((p) => p.id), ['hero', 'rex', 'roxy', 'skyler']);
  assert.equal(party.bench('hero'), false, 'the hero always leads');
  party.bench('roxy');
  assert.equal(party.reserve().at(-1).id, 'roxy');
  const again = await reload(engine);
  assert.deepEqual(again.eotw.party.active().map((p) => p.id), party.active().map((p) => p.id));
});
