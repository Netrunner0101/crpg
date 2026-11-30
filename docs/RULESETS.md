# Bundled game systems

Every bundled system is **original** and free to copy, change and ship. They are starting points: the engine reads a ruleset as plain data, so you can make your own with any dice (d4, d6, d8, d10, d12, d20, d100, `d%`, pools, keep-highest, roll-under…).

| id | File | Dice | Style |
|---|---|---|---|
| `heroic` | [`rulesets/heroic.js`](../rulesets/heroic.js) | d20 (+ d4–d12 damage) | Tactical heroic fantasy: roll d20 + bonus against a target number |
| `pool` | [`rulesets/pool.js`](../rulesets/pool.js) | pool of d6 | Narrative: roll several d6, keep the highest, success often has a cost |
| `d20` | [`rulesets/d20.js`](../rulesets/d20.js) | d20 | Smallest useful d20 system (~140 lines): copy it to start your own |
| `2d6` | [`rulesets/2d6.js`](../rulesets/2d6.js) | 2d6 | Smallest 2d6 system: 10+ strong hit, 7–9 weak hit, 6− miss |

```js
import { Engine } from './src/index.js';
import { rulesets } from './rulesets/index.js';
const engine = new Engine({ ruleset: rulesets.heroic, difficulty: 'normal' }); // or rulesets.pool
```

Both big systems are ordinary data objects plus an `install(engine)` hook for the parts that are easier in JavaScript (bleeding out, sustained powers, wounds). Copy either file to start your own.

**Without code:** the Creator's **Rules Studio** builds a system from a JSON description: any die from d4 to d100, roll-over, roll-under, hit-counting pools, keep-highest pools or strong/partial/miss bands, your own attributes, formulas, classes and resources. See [CREATOR.md](CREATOR.md#the-rules-studio) and [`rulesets/custom.js`](../rulesets/custom.js):

```js
import { buildRuleset, RULE_PRESETS } from './rulesets/index.js';
const ruleset = buildRuleset({ ...RULE_PRESETS.d10_pool.rules, name: 'Neon Pool', hitOn: 8 });
```

Projects made with the two earlier bundled systems open automatically with these ones (`srd5e` → `heroic`, `fitd` → `pool`; classes, weapons and damage types are renamed; see `src/create/migrate.js`).

---

## Heroic d20 (`heroic`)

| Rule | How it is modelled |
|---|---|
| Attributes | `might`, `agility`, `vigor`, `wits`, `will`, `charm`. The attribute **is** the bonus (usually −1 to +5) |
| Training | derived `training` = `2 + floor((level-1)/4)`, or `training_bonus` for enemies |
| Skills & saves | derived `athletics`, `stealth`, `persuade`, `notice`, … and `save_might`, … Tags `trained_<skill>`, `expert_<skill>`, `save_<attribute>` |
| Defense | 10 + armor `guard` + agility capped by the armor's `maxAgility`, + shield `guard`; enemies may use `fixed_defense` |
| Hit points | `life_die` + per-level average + vigor per level; enemies may use `fixed_hp` |
| Edge / setback | every d20 check counts `edge` and `setback` → `2d20kh1` / `2d20kl1` / `1d20` (one of each cancels) |
| Sources of edge / setback | tags `edge_attacks`, `setback_attacks`, `foes_have_edge`, `foes_have_setback`, `foes_have_edge_melee`, `foes_have_setback_ranged`, `setback_checks`, `edge_agility_saves`; `pack_hunter` (an ally next to the target); a ranged attack with a foe adjacent |
| Criticals | natural 20 (or `crit_range`) rolls the weapon dice twice; natural 1 always misses; melee against a `helpless` target crits |
| Turn | `action`, `bonus` (quick action), `move` (tiles), `reaction` |
| Standard actions | Attack, Sprint, Withdraw, Guard; a **free strike** when you leave an enemy's reach (not while Withdrawing) |
| Conditions | blinded, frightened, held, incapacitated, hidden, paralyzed, poisoned, knocked down (getting up costs half your move), entangled, stunned, unconscious |
| Damage types | slashing, piercing, crushing, fire, cold, shock, acid, poison, light, shadow, arcane, mind; tags `resist_<type>`, `weak_<type>`, `immune_<type>` |
| Bleeding out | heroes at 0 HP roll `1d20 + vigor` each turn: natural 20 → up with 1 HP, 15+ → stable, under 10 → a bleed mark; 3 marks = dead. Being hit while down = a mark (2 on a crit). Overkill (leftover damage ≥ max HP) kills. Foes die at 0 HP |
| Sustained powers | actions/conditions with `sustained: true`; one at a time; a will save (DC max(10, damage/2)) when hurt |
| Spells | tags `caster` + `power_wits` / `power_will` / `power_charm`; derived `power_attack`, `power_dc`; `focus` points = 1 + level + power bonus |
| Spells included | Spark, Sunlance, Arcane Darts, Flame Wave, Mend Wounds, Soothing Word, Inspire |
| Class features | Warrior: Catch Breath, Adrenaline · Scout: Ambush (extra d6s), Quick Step |
| Rests | short: spend recovery dice; long: full HP and focus, half the recovery dice back |
| XP | own level table, XP split across the party (`xpShare: 'split'`) |

A class is tags + attributes + actions:

```js
mender: { attributes: { life_die: 8, will: 3, vigor: 2 }, tags: ['caster', 'power_will', 'save_will', 'trained_medicine'],
          actions: ['sunlance', 'mend_wounds', 'soothing_word', 'inspire'],
          equipment: { weapon: 'mace', armor: 'scale', shield: 'shield' } }
```

Weapons and armor are items with rules fields:

```js
longsword:   { slot: 'weapon', damage: '1d8', damageType: 'slashing' },
rapier:      { slot: 'weapon', damage: '1d8', damageType: 'piercing', light: true },
shortbow:    { slot: 'weapon', damage: '1d6', damageType: 'piercing', ranged: true, range: 16 },
chain_shirt: { slot: 'armor', guard: 3, maxAgility: 2 },
shield:      { slot: 'shield', guard: 2 },
```

CRPG conveniences you may want to change: downed (not dead) heroes get up with 1 HP after a won fight (`heroic.afterCombat`), and the AI doesn't attack heroes already at 0 HP.

---

## Dice Pool d6 (`pool`)

| Rule | How it is modelled |
|---|---|
| Skills | 12 attributes rated 0–4: Body `fight shoot sneak smash`, Mind `notice study tinker channel`, Heart `lead charm trick bond`; derived `body`, `mind`, `heart` count rated skills |
| The roll | `action` check: pool of d6 = skill + bonus + help − serious wounds; keep the highest. 6 strong, 4–5 partial, 1–3 miss, two 6s critical; 0 dice → 2d6 keep lowest |
| Risk & impact | check params `risk` (1 safe, 2 risky, 3 dire) and `impact` (0–4). Risk = foe `threat`, +1 per extra adjacent foe, −1 at range. Impact = 2 + `potency` − foe `tier` − light-wound penalty |
| Costs | a partial or a miss wounds *you*, as badly as the risk |
| Foes don't roll | enemies (`defaultAI: 'pool_menace'`) only close in; all danger comes from your rolls |
| Dig deep | “Fight (dig deep)”: +1 die for 2 strain |
| Help | 1 strain; the ally gets +1 die on their next roll |
| Strain & scars | 8 strain boxes; overflowing → a scar, strain cleared, out of the fight; 4 scars retire the character |
| Wounds | light ×2, serious ×2, critical ×1, mortal; full rows overflow upward. Light: −1 impact. Serious: −1 die |
| Armor & enduring | armor boxes soak one row; then an automatic endure roll (`autoEndure`) with Body/Mind/Heart: strain = 6 − highest, a critical clears 1 |
| Foes | mooks (`out_at: 1`, tag `mook`, can be scared off with Intimidate); tougher foes have higher `out_at`; bosses can be a **progress clock** (`meta: { clock: 6 }`) |
| Recovery (long rest) | ticks a 4-segment healing clock; unwinding clears strain (roll your lowest group) |
| XP & advances | 1 XP per dire roll; every 5 XP an advance raises a favored skill (`meta.favored`) |

Role templates:

```js
brawler: { attributes: { fight: 2, smash: 1, lead: 1, charm: 1, sneak: 1, notice: 1 },
           actions: ['smash', 'intimidate'], equipment: { weapon: 'heavy_blade', armor: 'armor' },
           meta: { favored: ['fight', 'smash', 'lead'] } },
thug:    { faction: 'enemy', attributes: { out_at: 1, threat: 2 }, tags: ['mook'] },
captain: { faction: 'enemy', attributes: { threat: 3 }, meta: { clock: 8 } },
```

---

## Difficulty

`new Engine({ difficulty: 'story' | 'easy' | 'normal' | 'hard' })` or `engine.setDifficulty(id)`.

| | story | easy | normal | hard |
|---|---|---|---|---|
| HP systems (Heroic d20, d20 Basic): enemy HP | ×0.6 | ×0.8 | ×1 | ×1.3 |
| HP systems: damage to the party | ×0.5 | ×0.75 | ×1 | ×1.25 |
| Dice Pool d6: wounds to the party | −1 row | −1 row | — | +1 row |
| Dice Pool d6: foe toughness (`out_at`) | −1 | — | — | +1 |

A ruleset adds its own fields under `difficulty: { story: {...} }`; formulas can read them as `difficulty.<field>`.
