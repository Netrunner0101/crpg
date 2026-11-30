/**
 * Shops and barter.
 *
 * A vendor is an entity whose template has meta.shop:
 *   { "items": [{ "id": "riot_gear", "qty": 1 }, { "id": "coin", "qty": 200 }],
 *     "meta": { "shop": { "buyMult": 1.25, "sellMult": 0.4, "faction": "politicians" } } }
 * Its stock is its own inventory (so it is saved with the game); its coins pay
 * for what you sell. Prices start from the item's `value`:
 *   buy  = value × buyMult  × charm (−5% per point of the party's best charm, down to −30%)
 *                           × reputation (friendly: −20%)
 *   sell = value × sellMult × charm (+5% per point) × reputation (friendly: +20%), never above buy − 1
 * A vendor whose faction is hostile (reputation <= -5) will not trade.
 *
 *   effects:  { "type": "openShop" }                    emits shop:open { vendor } for a UI
 *             { "type": "buy", "item": "riot_gear" }     buy from the dialogue's vendor
 *   formulas: price(target, 'riot_gear'), canBuy(target, 'riot_gear')
 *   JS:       engine.eotw.shops.buy(vendor, itemId), .sell(vendor, itemId), .barter(vendor, give, take)
 * Every call returns { ok, reason?, price? }; reasons: hostile, not_a_vendor, out_of_stock,
 * insufficient_funds, vendor_broke, not_yours, equipped, no_value, uneven.
 */
import { api } from './state.js';

export const CURRENCY = 'coin';

export function plugin() {
  return {
    id: 'eotw.shops',
    install(engine) {
      const ent = (v) => (typeof v === 'string' ? engine.entity(v) : v);
      const spec = (vendor) => ent(vendor)?.meta?.shop ?? null;
      const charm = () => Math.max(0, ...engine.party.filter((p) => !p.hasTag('dead')).map((p) => p.stat('charm')));
      const standing = (s) => (s.faction && engine.eotw?.rep ? engine.eotw.rep.standing(s.faction) : 'neutral');
      const coins = (e) => e.count(CURRENCY);
      const wallet = () => engine.party.reduce((n, p) => n + coins(p), 0);
      const pay = (amount) => { // take coins from the party, richest first
        let left = amount;
        for (const p of [...engine.party].sort((a, b) => coins(b) - coins(a))) left -= p.removeItem(CURRENCY, Math.min(left, coins(p)));
      };

      const shops = {
        isVendor: (v) => !!spec(v),
        /** What the vendor charges for one `itemId`. */
        buyPrice(vendor, itemId) {
          const s = spec(vendor);
          const base = engine.items.get(itemId).value ?? 0;
          const c = Math.max(0.7, 1 - 0.05 * charm());
          const r = standing(s) === 'friendly' ? 0.8 : 1;
          return Math.max(1, Math.ceil(base * (s.buyMult ?? 1) * c * r));
        },
        /** What the vendor pays for one `itemId`. */
        sellPrice(vendor, itemId) {
          const s = spec(vendor);
          const base = engine.items.get(itemId).value ?? 0;
          const c = 1 + 0.05 * charm();
          const r = standing(s) === 'friendly' ? 1.2 : 1;
          return Math.max(0, Math.min(shops.buyPrice(vendor, itemId) - 1, Math.floor(base * (s.sellMult ?? 0.5) * c * r)));
        },
        /** The vendor's stock with prices: [{ id, name, qty, price }]. */
        stock(vendor) {
          return ent(vendor).inventory.filter((s) => s.id !== CURRENCY)
            .map((s) => ({ id: s.id, name: engine.items.get(s.id).name, qty: s.qty, price: shops.buyPrice(vendor, s.id) }));
        },
        refuse(vendor) {
          const s = spec(vendor);
          if (!s) return 'not_a_vendor';
          if (standing(s) === 'hostile') return 'hostile';
          return null;
        },
        canBuy(vendor, itemId) {
          const v = ent(vendor);
          return !shops.refuse(v) && v.hasItem(itemId) && wallet() >= shops.buyPrice(v, itemId);
        },
        buy(vendor, itemId, buyer = engine.leader) {
          const v = ent(vendor);
          const no = shops.refuse(v);
          if (no) return fail(no);
          if (!v.hasItem(itemId)) return fail('out_of_stock');
          const price = shops.buyPrice(v, itemId);
          if (wallet() < price) return fail('insufficient_funds', price);
          pay(price);
          v.removeItem(itemId, 1);
          v.addItem(CURRENCY, price);
          buyer.addItem(itemId, 1);
          engine.log(`${buyer.name} buys ${engine.items.get(itemId).name} for ${price} coin.`, 'shop');
          engine.events.emit('shop:buy', { vendor: v, item: itemId, price, buyer });
          return { ok: true, price };
        },
        sell(vendor, itemId, seller = engine.party.find((p) => p.hasItem(itemId)) ?? engine.leader) {
          const v = ent(vendor);
          const no = shops.refuse(v);
          if (no) return fail(no);
          if (!seller.hasItem(itemId)) return fail('not_yours');
          if (Object.values(seller.equipment).includes(itemId) && seller.count(itemId) <= 1) return fail('equipped');
          const price = shops.sellPrice(v, itemId);
          if (price <= 0) return fail('no_value');
          if (coins(v) < price) return fail('vendor_broke', price);
          seller.removeItem(itemId, 1);
          v.removeItem(CURRENCY, price);
          v.addItem(itemId, 1);
          seller.addItem(CURRENCY, price);
          engine.log(`${seller.name} sells ${engine.items.get(itemId).name} for ${price} coin.`, 'shop');
          engine.events.emit('shop:sell', { vendor: v, item: itemId, price, seller });
          return { ok: true, price };
        },
        /** Swap items, no coins: what you give must be worth at least what you take. */
        barter(vendor, give = [], take = []) {
          const v = ent(vendor);
          const no = shops.refuse(v);
          if (no) return fail(no);
          const holder = (itemId) => engine.party.find((p) => p.hasItem(itemId) && !(Object.values(p.equipment).includes(itemId) && p.count(itemId) <= 1));
          for (const g of give) if (!holder(g)) return fail('not_yours');
          for (const t of take) if (!v.hasItem(t, take.filter((x) => x === t).length)) return fail('out_of_stock');
          const offered = give.reduce((n, g) => n + shops.sellPrice(v, g), 0);
          const asked = take.reduce((n, t) => n + shops.buyPrice(v, t), 0);
          if (offered < asked) return { ok: false, reason: 'uneven', offered, asked };
          for (const g of give) { holder(g).removeItem(g, 1); v.addItem(g, 1); }
          for (const t of take) { v.removeItem(t, 1); engine.leader.addItem(t, 1); }
          engine.log(`Barter with ${v.name}: ${give.length} item(s) for ${take.map((t) => engine.items.get(t).name).join(', ')}.`, 'shop');
          engine.events.emit('shop:barter', { vendor: v, give, take });
          return { ok: true, offered, asked };
        },
        wallet,
      };
      function fail(reason, price) { return price === undefined ? { ok: false, reason } : { ok: false, reason, price }; }
      api(engine).shops = shops;

      const WHY = {
        hostile: '"Your kind isn\'t welcome here." (Reputation too low.)', out_of_stock: '"Sold out."',
        insufficient_funds: '"Come back with more coin."', not_a_vendor: '"I don\'t sell anything."',
      };
      engine.effects.define('openShop', (eng, fx, ctx) => eng.events.emit('shop:open', { vendor: ctx.target }));
      engine.effects.define('buy', (eng, fx, ctx) => {
        const r = shops.buy(ctx.target, fx.item, ctx.self);
        if (!r.ok) eng.log(WHY[r.reason] ?? `(${r.reason})`, 'shop');
        return r;
      });
      engine.functions.price = (vendor, itemId) => shops.buyPrice(vendor, itemId);
      engine.functions.canBuy = (vendor, itemId) => shops.canBuy(vendor, itemId);
    },
  };
}
