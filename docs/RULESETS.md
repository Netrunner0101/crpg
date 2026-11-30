# Bundled game systems

| id | File | Style | License of the source rules |
|---|---|---|---|
| `srd5e` | [`rulesets/srd5e.js`](../rulesets/srd5e.js) | Fifth-edition d20 fantasy (SRD 5.1) | CC-BY-4.0 |
| `fitd` | [`rulesets/fitd.js`](../rulesets/fitd.js) | Forged in the Dark (Blades in the Dark SRD) | CC-BY-3.0 |
| `d20` | [`rulesets/d20.js`](../rulesets/d20.js) | Minimal d20 example (~150 lines) | original |
| `2d6` | [`rulesets/2d6.js`](../rulesets/2d6.js) | Minimal 2d6 example | original |

```js
import { Engine } from './src/index.js';
import { rulesets } from './rulesets/index.js';
const engine = new Engine({ ruleset: rulesets.srd5e, difficulty: 'normal' }); // or rulesets.fitd
```

Both big rulesets are ordinary data objects plus an `install(engine)` hook for the parts that are easier in JavaScript (death saves, concentration, harm). Copy either file to start your own system.

---

## 5e SRD (`srd5e`)

| Rule | How it is modelled |
|---|---|
| Abilities, modifiers, proficiency | attributes `str…cha`; derived `str_mod`, `prof` (`2 + floor((level-1)/4)`, or `prof_bonus` for monsters) |
| Skills & saves | derived `athletics`, `persuasion`, … and `save_str`, … Proficiency via tags `prof_<skill>`, `expert_<skill>`, `save_<ability>` |
| Armor Class | `armorBase` + DEX capped by `maxDex` on the armor item, + shield `armorBonus`; monsters may use `fixed_ac` |
| Hit points | `hd` + per-level average + CON; monsters use `fixed_hp` (SRD stat-block HP) |
| Advantage / disadvantage | every d20 check computes `advantage`/`disadvantage` counts → `2d20kh1` / `2d20kl1` / `1d20` |
| Sources of (dis)advantage | tags: `adv_attacks`, `dis_attacks`, `attackers_adv`, `attackers_dis`, `attackers_adv_melee`, `attackers_dis_ranged`, `dis_checks`, `adv_dex_saves`; Pack Tactics (`pack_tactics`); ranged attack with an enemy adjacent |
| Criticals | natural 20 (or `crit_range`) doubles weapon/spell dice; natural 1 always misses; melee vs paralyzed/unconscious auto-crits |
| Turn economy | `action`, `bonus`, `move` (speed in 5-ft squares), `reaction` |
| Standard actions | Attack, Dash, Disengage, Dodge; opportunity attacks when leaving reach (not when Disengaged) |
| Conditions | blinded, frightened, grappled, incapacitated, invisible, paralyzed, poisoned, prone (stand up = half move), restrained, stunned, unconscious |
| Damage types | `resist_<type>`, `vuln_<type>`, `immune_<type>` tags |
| Dying | PCs at 0 HP make death saves on their turn (20 → 1 HP, 1 → two failures); damage while down = failure; massive damage kills. Monsters die at 0. |
| Concentration | actions with `concentration: true`; conditions with `concentration: true`; CON save DC max(10, dmg/2) when hit; new concentration spell ends the old one |
| Spellcasting | tags `caster_int/wis/cha` + `full_caster`; `spell_attack`, `spell_dc`; `slot_1`, `slot_2` resources |
| Spells included | Fire Bolt, Sacred Flame, Magic Missile, Burning Hands, Cure Wounds, Healing Word, Bless |
| Class features | Fighter: Second Wind, Action Surge · Rogue: Sneak Attack, Cunning Action |
| Rests | short: spend hit dice; long: full HP, slots, half hit dice back |
| XP | SRD level table, XP split across the party (`xpShare: 'split'`) |

Building a class: tags + attributes + actions, e.g.

```js
cleric: { attributes: { hd: 8, wis: 16 }, tags: ['caster_wis', 'full_caster', 'save_wis', 'save_cha', 'prof_medicine'],
          actions: ['sacred_flame', 'cure_wounds', 'healing_word', 'bless'],
          equipment: { weapon: 'mace', armor: 'scale_mail', shield: 'shield' } }
```

Weapons and armor are items with rules fields:

```js
longsword:  { slot: 'weapon', damage: '1d8', damageType: 'slashing' },
rapier:     { slot: 'weapon', damage: '1d8', damageType: 'piercing', finesse: true },
shortbow:   { slot: 'weapon', damage: '1d6', damageType: 'piercing', ranged: true, range: 16 },
chain_shirt:{ slot: 'armor', armorBase: 13, maxDex: 2 },
shield:     { slot: 'shield', armorBonus: 2 },
```

CRPG conveniences you may want to change: downed (not dead) PCs wake with 1 HP after a won fight (`srd5e.afterCombat`), and the AI doesn't attack characters already at 0 HP.

---

## Forged in the Dark (`fitd`)

| Rule | How it is modelled |
|---|---|
| Action ratings | 12 attributes `hunt … sway` (0–4); derived `insight`, `prowess`, `resolve` count rated actions |
| Action roll | `action` check: pool of d6 = rating + bonus + assist − harm; highest die. 6 full, 4–5 partial, 1–3 bad, two 6s critical; 0 dice → 2d6 keep lowest |
| Position & effect | passed as check params (`position` 1–3, `effect` 0–4). Position = foe `threat`, +1 per extra adjacent foe, −1 at range. Effect = 2 + `potency` − foe `tier` − lesser-harm penalty |
| Consequences | partial/bad outcomes deal harm to *you* equal to the position (lesser / moderate / severe) |
| The GM never rolls | enemies (`defaultAI: 'fitd_menace'`) only close in; all danger comes from your rolls |
| Push yourself | “Skirmish (push)”: +1d for 2 stress |
| Assist | 1 stress; ally gets +1d on their next roll |
| Stress & trauma | 9 stress boxes; overflowing → +1 trauma, stress cleared, taken out of the fight; 4 trauma retires the character |
| Harm | lesser ×2, moderate ×2, severe ×1, fatal; full levels overflow upward. Lesser: reduced effect. Moderate: −1d. |
| Armor & resistance | armor boxes absorb one level; then auto-resist (`autoResist` expression) rolls Prowess/Insight/Resolve: stress = 6 − highest, crit clears 1 |
| Foes | mooks (`out_at: 1`, tag `mook`, can be scared off with Command), tougher foes have higher `out_at`, bosses can be a **progress clock** (`meta: { clock: 6 }`) |
| Downtime (long rest) | recovery ticks a 4-segment healing clock; vice indulgence clears stress (lowest attribute pool) |
| XP & advances | 1 XP per desperate roll; every 6 XP an advance raises a favored action (`meta.favored`) |

Playbook-style templates:

```js
cutter:  { attributes: { skirmish: 2, wreck: 1, command: 1, sway: 1, prowl: 1, survey: 1 },
           actions: ['wreck', 'command'], equipment: { weapon: 'heavy_blade', armor: 'armor' },
           meta: { favored: ['skirmish', 'wreck', 'command'] } },
thug:    { faction: 'enemy', attributes: { out_at: 1, threat: 2 }, tags: ['mook'] },
captain: { faction: 'enemy', attributes: { threat: 3 }, meta: { clock: 8 } },
```

---

## Difficulty

`new Engine({ difficulty: 'story' | 'easy' | 'normal' | 'hard' })` or `engine.setDifficulty(id)`.

| | story | easy | normal | hard |
|---|---|---|---|---|
| 5e: monster HP | ×0.6 | ×0.8 | ×1 | ×1.3 |
| 5e: damage to the party | ×0.5 | ×0.75 | ×1 | ×1.25 |
| FitD: harm to the party | −1 level | −1 level | — | +1 level |
| FitD: foe toughness (`out_at`) | −1 | — | — | +1 |

A ruleset adds its own fields under `difficulty: { story: {...} }`; formulas can read them as `difficulty.<field>`.

---

## Attribution

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

This work is based on Blades in the Dark (found at http://www.bladesinthedark.com/), product of One Seven Design, developed and authored by John Harper, and licensed for our use under the Creative Commons Attribution 3.0 Unported license (http://creativecommons.org/licenses/by/3.0/).
