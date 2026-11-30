# crpg: an open, rules-agnostic CRPG engine

A small JavaScript engine for **computer RPGs that play like tabletop games**. The engine core knows nothing about strength, armor class or hit points. **You define the game system as data**, and the engine runs it: dice, checks, character sheets, turn-based tactical combat, maps, dialogue, quests and saving.

![Browser demo: the party in the village of Ashfall Hollow, isometric view](docs/screenshot.png)

- **Bring your own rules, with any dice.** d4, d6, d8, d10, d12, d20, d100, pools, keep-highest, roll-under: a system is plain data. Ships with two original systems, **Heroic d20** (edge and setback, criticals, bleeding out, sustained powers, free strikes, focus-powered spells) and **Dice Pool d6** (roll a pool of d6 and keep the highest, risk & impact, strain, wounds, clocks), plus small d20/2d6 starters. All run on the same core. See [docs/RULESETS.md](docs/RULESETS.md).
- **Modern features:** progress clocks, short/long rests, difficulty settings (story → hard), reactions, rules "packs" that patch content per ruleset.
- **Character & Enemy Studio.** Build looks from parts in a 2.5D preview you can turn and animate (idle, walk, attack, hit): 26 presets, body types, height/width/head/limb sliders, hair, headgear, clothes, gear, wings, tails, horns, spikes and glowing eyes. No image files needed.
- **Object Studio.** Build props from 3D shapes (box, cylinder, ball, cone, pyramid, ramp, flame) with wood, metal, stone, rust, cloth, leaves or glowing surfaces; turn, size and drag them in a live isometric preview. A library of 24 props to start from.
- **World Studio.** Your own tiles (kind, color, 18 surface patterns, height) or whole themes (dungeon, forest, wasteland, city, snow, volcanic); raise and lower the ground (cliffs block walkers, pathfinding goes around); scatter decor; light maps for day, dusk, night, caves or torchlit dungeons.
- **Rules Studio.** Make your own system in the Creator without code: pick the die (d4–d100), roll-over / roll-under / dice pools / strong-partial-miss, name your attributes, write HP and defense formulas, add classes and resources, and check the odds with a dice tester.
- **Easy creation.** A visual **Creator** (`tools/creator/`) to make characters, companions, NPCs, enemies, weapons, armor, items, objects, quests and maps with forms and a map painter, then ▶ Play or export. The same thing is available as a simple API: `new Creator(ruleset).enemy({ name: 'Ogre', tier: 'elite', level: 3 })`. See [docs/CREATOR.md](docs/CREATOR.md).
- **Content is JSON.** Items, monsters, classes, maps, dialogue and quests contain no code, so they can be validated, saved and modded. See the sample adventure in [`examples/adventure/ashfall.json`](examples/adventure/ashfall.json).
- **One language for "something happens":** *effects*. Triggers, dialogue choices, attack results, potions, poison ticks and rewards all run lists like `[{type:'damage', amount:'2d6+self.str_mod'}]`.
- **A safe formula language** for rules: `"1d20 + self.atk_bonus >= target.defense"`, `"4d6kh3"`, `"self.hasTag('undead') ? 2 : 1"`.
- **Isometric or ASCII.** The browser player draws maps in an UnderRail-style isometric view (square tiles as diamonds, placeholder art drawn in code, fog of war, click-to-walk, walls that fade in front of you) or the classic ASCII view; press V to switch.
- **Story & quests.** Quest objectives linked to your characters, enemies, items, objects and map areas; branches on the player's choices; several endings; chapters and an opening. All data, all checked before you play.
- **Headless core.** A terminal UI and a browser UI are included as thin views, and the test suite plays the whole sample adventure with no UI.
- **No dependencies or build step.** It uses plain ES modules and runs in Node ≥ 18 and modern browsers.

This design grew out of an analysis of [GemRPG](https://github.com/reedpa/GemRPG). See [docs/GEMRPG_ANALYSIS.md](docs/GEMRPG_ANALYSIS.md) for what was kept and what was redesigned.

## Try it

```bash
npm test
```

```bash
node examples/cli.js --ruleset heroic
```

```bash
node examples/cli.js --ruleset pool --difficulty story
```

Web app: landing page, Creator and player (the same server Railway runs):

```bash
npm start
```

Then open <http://localhost:8080>: the **Creator** is at <http://localhost:8080/tools/creator/> to make your own game, or play the sample at <http://localhost:8080/examples/web/?ruleset=heroic> (or `?ruleset=pool&difficulty=easy`).

## 30-second tour

```js
import { Engine } from './src/index.js';
import d20 from './rulesets/d20.js';

const engine = new Engine({ ruleset: d20, seed: 42 });
engine.loadModule({
  items:     { axe: { name: 'Axe', slot: 'weapon', damage: '1d12' } },
  templates: {
    barbarian: { name: 'Korga', attributes: { might: 3, vigor: 3, life_die: 12 }, equipment: { weapon: 'axe' } },
    ogre:      { name: 'Ogre', faction: 'enemy', attributes: { might: 4, life_die: 10 }, level: 4,
                 rewards: [{ type: 'giveXP', amount: 450 }] },
  },
});

const korga = engine.createEntity('barbarian');
engine.addToParty(korga);
engine.events.on('log', ({ text }) => console.log(text));

const fight = engine.startCombat({ enemies: ['ogre'] });
fight.runAI();                       // monsters act until it's your turn
fight.perform(korga, 'attack', fight.sides.enemy[0]);
fight.endTurn();
```

## Hosting

Ready for **Railway**: `npm start`, a `/health` check and `railway.json` are included. There are no dependencies and no build step. Optional **Supabase** storage keeps Creator projects, published games (share links) and saves in Postgres with Row Level Security; set `SUPABASE_URL` and `SUPABASE_ANON_KEY`. See [docs/DEPLOY.md](docs/DEPLOY.md).

## Make your own game system

A ruleset is a plain object. Here is a complete, working percentile system:

```js
export default {
  id: 'd100',
  attributes: { skill: { default: 40 }, body: { default: 10 } },
  resources:  { hp: { max: 'body' } },
  checks: {
    percentile: { roll: 'd%', target: 'self.skill + bonus', compare: '<=', defaults: { bonus: 0 },
                  critical: 'natural <= floor(self.skill / 5)', fumble: 'natural >= 96' },
  },
  combat:  { initiative: 'self.skill', turn: { action: 1 } },
  actions: { punch: { name: 'Punch', target: 'enemy', cost: { action: 1 }, check: { id: 'percentile' },
                      on: { success: [{ type: 'damage', amount: '1d3' }], critical: [{ type: 'damage', amount: '6' }] } } },
  defaultActions: ['punch'],
};
```

What a ruleset can define:

| Concept | Ruleset key | Examples |
|---|---|---|
| Character sheet | `attributes`, `derived` | `might: {default: 0}`, `defense: '10 + agility'` |
| Pools | `resources` | HP, MP, stress, sanity, hope… with `max` formulas |
| Dice mechanics | `checks` | roll ≥ DC, roll-under, PbtA bands, advantage `2d20kh1`, dice pools |
| Turn economy | `combat.turn` | `{action:1, bonus:1, move:'self.speed'}` or `{ap: 'self.ap'}` |
| Initiative | `combat.initiative`, `initiativeMode` | per-creature or side-by-side |
| Damage pipeline | `damageFormula`, events | armor soak, resistances, criticals |
| Progression | `progression` | XP tables or formulas, level-up effects |
| Map geometry | `distance` | chebyshev, manhattan, euclidean, alternating (every second diagonal costs 2) |

Included game systems (details in [docs/RULESETS.md](docs/RULESETS.md)):

- [`rulesets/heroic.js`](rulesets/heroic.js): **Heroic d20**: attributes as bonuses, training, skills, saves, edge/setback, criticals, bleeding out, sustained powers, free strikes, conditions, damage types, focus points, rests, Warrior/Scout/Mender/Mystic.
- [`rulesets/pool.js`](rulesets/pool.js): **Dice Pool d6**: d6 pools keep-highest, risk & impact, dig deep, help, strain & scars, wound rows, armor & enduring, clocks, recovery.
- [`rulesets/d20.js`](rulesets/d20.js) and [`rulesets/2d6.js`](rulesets/2d6.js): small examples to learn from.

## Architecture

```
            ┌──────────── your game ────────────┐
            │ ruleset.js   module.json   plugins │
            └──────┬────────────┬───────────┬────┘
                   ▼            ▼           ▼
┌──────────────────────────── Engine ─────────────────────────────┐
│ Registries: effects · actions · items · conditions · templates  │
│             maps · tiles · dialogues · quests · checks · ai     │
│ Expression language (dice, formulas)     EventBus     Random    │
│ ┌──────────┐ ┌──────────┐ ┌───────────┐ ┌──────────┐ ┌────────┐ │
│ │ Entities │ │  World   │ │  Combat   │ │ Dialogue │ │ Quests │ │
│ │ stats,   │ │ grid, A*,│ │ initiative│ │ branches,│ │ stages │ │
│ │ gear,    │ │ LOS,     │ │ pools,    │ │ checks,  │ │        │ │
│ │ conds    │ │ triggers │ │ AI        │ │ routing  │ │        │ │
│ └──────────┘ └──────────┘ └───────────┘ └──────────┘ └────────┘ │
│ save() / load(): all mutable state as JSON                      │
└─────────────────────────────┬───────────────────────────────────┘
                              ▼  (read state, call methods, listen to events)
               examples/cli.js      examples/web/      your renderer
```

| Path | What it is |
|---|---|
| `src/core/Engine.js` | hub: registries, checks, effects runner, conditions, XP, quests, save/load |
| `src/core/Expression.js` | tokenizer, Pratt parser and evaluator for dice and formulas |
| `src/core/Validate.js` | finds broken references and bad expressions in content |
| `src/world/Entity.js` | stat resolution (attributes → derived → modifiers), inventory, equipment |
| `src/world/Effects.js` | built-in effect types |
| `src/world/World.js` | grid maps, movement, triggers, A* pathfinding, line of sight |
| `src/combat/Combat.js` | turn order, action economy, targeting, action resolution, AI |
| `src/narrative/Dialogue.js` | branching dialogue runner |
| `rulesets/` | game systems: `heroic`, `pool`, `d20`, `2d6` |
| `src/narrative/Story.js` | quest objectives, branches and story beats (opening, chapters, endings) |
| `src/render/` | browser views: isometric and ASCII renderers drawing a plain-data scene |
| `src/ui/Sheet.js` | ruleset-driven character summary for any front-end |
| `src/create/` | the Creator API: simple descriptions → game module; example project |
| `tools/creator/` | the visual Creator (browser) |
| `src/storage/` | storage for projects, games and saves: browser or Supabase |
| `server.js`, `railway.json` | production web server and Railway settings |
| `supabase/migrations/` | database tables and Row Level Security policies |
| `examples/` | sample adventure (ruleset-neutral story + one rules pack per system), terminal UI, browser UI |
| `test/` | unit tests plus a bot that plays the whole adventure |

## Extending without forking

```js
// A new effect type every content file can use
engine.effects.define('knockback', (engine, fx, ctx) => { /* move ctx.target away from ctx.self */ });

// A house rule: undead take double light damage
engine.events.on('damage:before', (p) => {
  if (p.damageType === 'light' && p.target.hasTag('undead')) p.amount *= 2;
});

// Custom logic referenced from JSON as {type:'script', script:'openVault'}
engine.scripts.define('openVault', (engine, ctx) => engine.world.setTile(9, 4, 'floor'));

// A new AI personality
engine.ai.define('coward', (engine, combat, me) => { /* flee when hurt */ });

// Package it all up
engine.use({ id: 'my-house-rules', install(engine) { /* ... */ }, items: { /* ... */ } });
```

The full list of fields, effects and events is in **[docs/REFERENCE.md](docs/REFERENCE.md)**.

## Roadmap ideas

- Sprite sheets for the isometric view (the `sprite` field is already carried on entities, tiles and scenes)
- Shops and merchants, crafting, a rest/time-of-day system (all doable today as effects and plugins)
- Reactions and opportunity attacks via `move:before` and `action:before` hooks
- A visual content editor that writes module JSON, with `validateModule` as its linter

## License

MIT. All bundled rules systems are original.
