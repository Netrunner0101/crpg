# Analysis of GemRPG and what this engine takes from it

Source: [reedpa/GemRPG](https://github.com/reedpa/GemRPG), "An RPG using the gemmagic engine".
It is about 5,800 lines of vanilla JavaScript drawing on a 360×640 HTML5 canvas, with no build step and no dependencies.

## How GemRPG is put together

| Part | Files | What it does |
|---|---|---|
| Boot | `main.js`, `default.html` | Creates global singletons `ai`, `graphics`, `physics`, `audio`, `interaction`. All assets are hidden `<img>`/`<audio>` tags looked up by DOM id. |
| Loop | `engine/MainLoop.js` | `setTimeout` loop at about 33 fps: `ai.doActions()` → `physics.moveObjects()` → `graphics.draw()`. |
| "Systems" | `engine/AI.js`, `Graphics.js`, `Physics.js` | Each is a list of objects. Anything with `doActions()` / `draw()` / `topLeft…` is registered with the matching list. This is a duck-typed proto-ECS. |
| Input | `engine/Interaction.js` | Mouse and touch go into global flags (`mouseCameDown`, `mouseX`) that are cleared every frame. |
| State | `engine/DataStore.js` | One global object (`xp`, `gold`, characters, bestiary, settings). |
| Content | `data/MainMap.js` (1,600 lines), `data/StarterParty.js` | Weapons, characters, monsters, encounters and map regions as JS object literals. |
| Overworld | `entities/walkabout/*` | Free-moving player and followers. `Region`s are rectangles that can trigger random encounters, conversations, loot, gold, XP or a new party member. |
| Battle | `entities/battleboard/*` | **Match-3 board.** Matching gems "infuses" party members of that colour. Characters auto-attack on an action timer, and clicking a character spends the infusion. |
| UI | `entities/inventory/*`, `entities/settings/*` | Inventory, bestiary and settings screens drawn by hand on the canvas. |

## What works well (and is kept)

1. **Content as object literals.** Weapons, monsters and regions are mostly data (`damageModifier`, `speedModifier`, `spriteProps`, `encounters`). This is the right instinct for a moddable RPG.
2. **Regions as triggers.** Map rectangles that fire encounters, conversations or loot are the core of exploration design.
3. **A uniform object protocol.** Anything with `doActions()`/`draw()` plugs into the loop. That loose coupling is a good idea.
4. **Followers and party.** The party walks together and joins via map events.
5. **Conversations as sequences.** Lines are indexed, with optional `character`, `location` and `action` hooks.

## What blocks customization (and is fixed)

| GemRPG | Problem | This engine |
|---|---|---|
| `basicDamage = 10`, `basicSpeed = 32`, infusion maths inside `Character.js` | The **game system is hard-coded**, so changing rules means editing the engine | Rules live in a **ruleset** (data): attributes, derived formulas, resources, checks, turn economy. `d20`, `2d6` and an inline `d100` ruleset all run on the same core. |
| `Region.doActions()` is one long `if (regionData.encounters) … if (regionData.loot) … if (regionData.gold) …` chain | Every new trigger type means editing the engine | Triggers run **effects** looked up in a registry (`engine.effects.define('myEffect', fn)`). Trigger kinds are open too (`world.fire('myKind', …)`). |
| `action: function() {…}` inside conversation data | Content can't be JSON, can't be saved, can't be validated | Conditions and formulas are **safe expression strings** (`"self.str >= 14 && !flags.gate_open"`). Custom logic goes in named scripts (`{type:'script', script:'myFn'}`). |
| Globals everywhere (`player`, `gameBoard`, `conversing`, `dataStore`) | Can't run two games, can't unit test, can't save cleanly | A single `Engine` instance owns everything; `engine.save()` / `engine.load()` round-trip all state as JSON. |
| Logic and drawing in the same object (`draw()` next to `doActions()`) | Can't swap the renderer, and can't run headless | The core is **headless**. The CLI and the browser canvas are thin views on the same engine, and the tests play the whole game with no UI. |
| `Math.random()` | Not reproducible | Seeded RNG; every die roll is traced for the combat log. |
| Pixel-rectangle physics, `setTimeout` loop | Fine for an action game, awkward for tabletop rules | Grid world, A* pathfinding, line of sight, configurable distance metric, turn-based combat. |
| Real-time match-3 battles | A single fixed combat style | Combat flow comes from the ruleset (initiative, action pools, `canAct`, bands vs DC checks). Real-time or puzzle combat can still be added as a plugin that drives the same effects. |

## The design principle carried over

GemRPG's best idea is that **a region is data that causes things to happen**. This engine generalizes it so that *everything* causing change speaks one language, **effects**:

```
trigger / dialogue choice / action outcome / item use / condition tick / reward
        └──────────────► [ {type:'damage', …}, {type:'setFlag', …}, … ] ──► effect registry
```

Add an effect once, and every content type can use it.
