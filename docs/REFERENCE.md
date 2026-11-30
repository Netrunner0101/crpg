# Content & API reference

Everything below is plain data (JSON-compatible) unless it says "JS".

- [Expressions](#expressions)
- [Ruleset](#ruleset)
- [Checks](#checks)
- [Effects](#effects)
- [Actions](#actions)
- [Items](#items)
- [Conditions](#conditions)
- [Templates (creatures, classes, races, NPCs)](#templates)
- [Maps, tiles & triggers](#maps)
- [Dialogue](#dialogue)
- [Quests](#quests)
- [Events](#events)
- [Extension points (JS)](#extension-points)

---

## Expressions

Any string field marked *expr* is evaluated by a small, safe language with no `eval`.

| Feature | Example |
|---|---|
| dice | `2d6`, `d20`, `d%`, `4d6kh3` (keep highest 3), `2d20kl1` (keep lowest), `3d6!` (exploding) |
| dice from data | `roll(self.equipped('weapon').damage)`, `dice(self.level, 6)` |
| math | `+ - * / %`, `min max floor ceil round abs clamp(v,lo,hi)` |
| logic | `== != < <= > >=`, `&& \|\| !` (or `and or not`), `cond ? a : b`, `a ?? b` (fallback when undefined/null) |
| lists | `count(dice, 6)`, `sum(list)` |
| variables | `self`, `target`, `flags.x`, `quests.q.stage`, `party`, `round`, plus params a check receives |
| entity fields | `self.hp`, `self.hp_max`, `self.might`, `self.defense` (derived), `self.level`, `self.name` |
| entity methods | `self.hasTag('undead')`, `self.hasCondition('poisoned')`, `self.hasItem('key', 1)`, `self.count('gold')`, `self.stat('agility')`, `self.equipped('weapon')` |
| global helpers | `has('rusty_key')` (anyone in the party has it), `inParty(target)`, `chance(25)`, `clocks.alarm.filled`, `difficulty.enemyHp` |

`{expr}` inside text (dialogue, logs, quest stages) is interpolated: `"Hello {self.name}"`.

An entity's own formulas (ruleset `derived`, resource `max`) may also use bare names: `10 + agility`.

## Ruleset

```js
{
  id: 'mysystem', name: 'My System',
  attributes: { might: { default: 0 }, ... },       // stored numbers
  derived:    { defense: '10 + agility', max_hp: '8 + vigor * level' },  // formulas
  resources:  { hp: { max: 'max_hp', min: 0, refillOnLevel: true, refresh: 'long' },
                strain: { max: '8', start: '0' } },   // start: initial value (default: max)
  damageResource: 'hp',                 // what `damage`/`heal` change
  defeated: 'self.hp <= 0',             // expr: out of the fight?
  damageFormula: 'max(0, amount - target.armor)',   // optional hook (amount, target, damageType)
  slots: ['weapon', 'armor'],           // equipment slots
  distance: 'chebyshev' | 'manhattan' | 'euclidean' | 'alternating',
  playerFaction: 'party',
  defaultCheck: 'attack',
  checks: { ... },                       // see Checks
  combat: {
    initiative: '1d20 + self.agility',
    initiativeMode: 'individual' | 'side', firstSide: 'party',
    turn: { action: 1, bonus: 1, move: 'self.speed' },   // pools refilled each turn
    movePool: 'move',                    // pool that pays for movement (null = free)
    canAct: "!self.hasTag('incapacitated')",
    onTurnStart: [effects], onRoundStart: [effects],
    onDefeatedTurn: [effects],           // a downed combatant's turn (bleeding-out rolls)
    afterCombat: [effects],              // each party member when the fight ends
    targetPriority: 'target.hp',         // AI attacks the lowest score first
    removeDefeated: true,
  },
  rests: { short: { label, effects }, long: { includes: ['short'], effects } },   // engine.rest('long')
  difficulty: { story: { myField: -1 } },  // extra/overridden difficulty fields
  xpShare: 'split',                       // giveXP to the party divides the amount
  defaultAI: 'pool_menace', partyAI: 'basic',
  ui: { bars: [{label, value, max, invert}], stats: [{label, value, if}], hurt: expr },  // for front-ends (src/ui/Sheet.js)
  progression: {
    xpTable: [0, 250, 750],              // or xpForLevel: 'level * 100' (level = level being reached)
    maxLevel: 20, onLevelUp: [effects],
  },
  defaultActions: ['attack'],            // every entity knows these
  outcomeFallbacks: { partial: 'success' },   // extra outcome → fallback mappings
  // A ruleset is also a plugin: it may carry actions, conditions, items, effects... and install(engine).
}
```

## Checks

Two shapes: **target number** or **bands**.

```js
attack: {
  defaults: { bonus: 0 },               // params a caller may omit
  let: { edge: 'self.level >= 5 ? 2 : 0' },   // computed before rolling
  roll: '1d20 + bonus + edge',
  target: 'dc', compare: '>=',          // '>=', '>', '<=', '<' (roll-under)
  critical: 'natural == 20',            // natural = first die rolled by `roll`
  fumble: 'natural == 1',
}
move: {
  roll: '2d6 + self.stat(stat)',
  bands: [ {min: 10, outcome: 'strong', success: true},
           {min: 7,  outcome: 'weak',   success: true},
           {outcome: 'miss'} ],
}
```

`engine.check(id, {self, target, ...params})` returns `{ total, natural, outcome, success, margin, rolls, dice, params, vars }`.
Inside `target`/`critical`/`outcome` expressions you also get `total`, `natural`, `dice` (all dice of the main roll), `kept`, `vs`, `margin`.
Dice pools: `roll: "pool > 0 ? roll(pool + 'd6kh1') : roll('2d6kl1')"`, `outcome: "count(dice, 6) >= 2 ? 'critical' : outcome"`.
Effects after a check can read `check.params.x` and `check.vars.x` (values computed in `let`).

Outcome-keyed effect maps (`on: {success: [...], critical: [...]}`) fall back automatically:
`critical → success`, `fumble → failure`, `strong/weak → success`, `miss → failure`.

Check params written as bare words (`stat: 'dex'`) are passed as strings, unless the word is a known variable.

## Effects

Every effect is `{ type, ...fields }` and may carry `if: expr`. Subjects use `on`: `'target'` (default for harmful effects), `'self'`, `'party'` or an entity id.

| type | fields |
|---|---|
| `damage` | `amount` expr, `damageType`, `resource`, `multiplier` |
| `heal` | `amount`, `resource` |
| `resource` | `resource`, `amount` (negative to spend), `set` |
| `attribute` | `attribute`, `amount`, `set` (permanent change) |
| `applyCondition` / `removeCondition` | `condition`, `duration` |
| `addTag` / `removeTag` | `tag` |
| `giveItem` / `takeItem` | `item`, `qty` expr |
| `giveXP` | `amount` (default subject: whole party) |
| `setFlag` / `incFlag` | `flag`, `value` / `amount` |
| `quest` | `quest`, `stage` |
| `log` | `text` (interpolated), `kind` |
| `emit` | `event`, `data`: fire a custom event for your JS |
| `script` | `script`, `args`: call a named JS function |
| `if` | `cond`, `then`, `else` |
| `chance` | `chance` (percent expr), `do`, `else` |
| `random` | `table: [{weight, do}]` |
| `check` | `check`, `params`, `on: {success, failure, ...}`, `who` (default: target rolls) |
| `startCombat` | `enemies: [templateId \| entityId \| 'target' \| {template,x,y}]`, `allies`, `nearby` (also pull in hostiles within N tiles), `onVictory`, `onDefeat` |
| `despawn` | `entity` (default: the target): remove it from the map (opened door, picked-up object) |
| `startDialogue` | `dialogue`, `speaker` |
| `teleport` | `map`, `x`, `y` |
| `spawn` | `template`, `id`, `x`, `y` |
| `setTile` | `tile`, `x`, `y` (defaults to the trigger's tile) |
| `joinParty` | `entity` (default: the dialogue/interaction target) |
| `clock` | `clock`, `label`, `segments`, `tick` (negative to empty), `onComplete` |
| `rest` | `rest` (`'short'`, `'long'`, any key of `ruleset.rests`) |
| `pool` | `pool`, `amount`: change a combat turn pool (Dash, Action Surge) |

## Actions

```js
fireball: {
  name: 'Fireball',
  target: 'enemy' | 'ally' | 'self' | 'any' | 'none' | 'area',
  range: 8,                          // expr; tiles. LOS required when range > 1 (los: false to skip)
  area: { radius: 2, friendlyFire: false },
  cost: { action: 1, mp: 3 },        // turn pools and/or resources
  requires: 'self.level >= 3',       // usable at all?
  targetIf: 'target.hp < target.hp_max',
  targetDefeated: 'also',            // true = only downed targets, 'also' = downed or standing (healing)
  sustained: true,                   // (Heroic d20) ends the caster's previous sustained power
  pre: [effects],                    // paid before the roll (e.g. 2 strain to dig deep)
  check: { id: 'save', roller: 'target', stat: 'agility', dc: 'self.power_dc' },  // roller: 'target' = the target saves
  on: { failure: [{type:'damage', amount:'8d6', damageType:'fire'}],
        success: [{type:'damage', amount:'4d6', damageType:'fire'}] },
  effects: [ ...always... ],
  ai: { priority: 3, when: 'self.mp >= 3', use: true },
}
```

Entities get actions from `ruleset.defaultActions`, their template's `actions`, and equipped items' `actions`.

## Items

```js
flame_sword: {
  name: 'Flame Sword', slot: 'weapon',
  damage: '1d8',                 // any custom fields are visible via self.equipped('weapon').damage
  modifiers: { atk_bonus: 1, defense: '1' },   // add to any attribute or derived stat (expr allowed)
  grantsTags: ['resist_fire'],
  actions: ['flame_burst'],      // granted while equipped
  stackable: true, consumable: false, value: 300,
  use: [effects], useIf: expr, useCost: { action: 1 },   // usable items
  ai: { when: 'self.hp <= self.hp_max / 3' },              // the basic AI drinks it when true
}
```

## Conditions

```js
poisoned: {
  name: 'poisoned',
  duration: 3, tickOn: 'turnEnd' | 'turnStart',   // null duration = until removed
  modifiers: { atk_bonus: -2 }, tags: ['sickened'],
  stacking: 'refresh' | 'stack' | 'ignore', maxStacks: 5,   // `stacks` is in scope for modifiers
  onApply: [], onRemove: [], onTurnStart: [], onTurnEnd: [],
  saveEnds: { check: 'save', stat: 'vigor', dc: 12 }, saveAt: 'turnEnd',
  immunity: "self.hasTag('undead')",
  endsWithCombat: true, removeOnRest: 'short' | 'long', sustained: true,
}
```

## Templates

Creatures, classes, races, NPCs, even chests are templates. Compose them with `extends`:

```js
dwarf:   { attributes: { vigor: 1 }, tags: ['dwarf'] },
warrior: { attributes: { life_die: 10 }, actions: ['catch_breath'], equipment: { weapon: 'axe' } },
brokk:   { extends: ['dwarf', 'warrior'], name: 'Brokk', glyph: 'B', color: '#c0a060',
           faction: 'enemy', ai: 'basic', level: 3,
           items: [{ id: 'gold', qty: 10 }], dialogue: 'brokk_talk',
           interact: [effects],        // when the party bumps into or interacts with it
           aggro: 4,                   // enemies: start a fight when the party comes within 4 tiles (with line of sight)
           rewards: [effects],         // when defeated in combat
           meta: { anything: 'you like' } }
```

Merge rules: objects deep-merge, arrays concatenate, scalars are overridden by later layers. `null` clears an inherited equipment slot.

**Rules packs.** A module with `"patch": true` deep-merges into existing definitions instead of replacing them. That lets one ruleset-neutral story module get stats from a per-ruleset pack (see `examples/adventure/`).

### Appearance (`look`)

Any character, NPC or enemy template may carry a `look`. The isometric view draws it with canvas shapes, so no image files are needed. Every field is optional:

```json
"look": {
  "body": "humanoid",    // humanoid | small | large | beast | critter | insect | blob | skeleton
  "build": "normal",     // slim | normal | broad
  "skin": "#e0b48a",     // skin, fur, scales or slime
  "hair": "#7a2e1e", "hairStyle": "spiky",   // none | short | long | ponytail | spiky | mohawk
  "beard": false,
  "headgear": "none",    // none | hood | helmet | crown | horns | hat | bandana
                         // wasteland: gasmask | goggles | beanie | facewrap
  "outfit": "#3a6ea5", "trim": "#c0392b", "cape": true,
  "gear": ["pads", "backpack"],   // pads | vest | bandolier | backpack
  "grime": false,        // dirt, a patch and a torn hem
  "ears": "round",       // round | pointy
  "eyes": "#1b1b1b"
}
```

Without a `look` (or for missing fields) the engine guesses from the name and creature-type tags (`beast`, `undead`, `ooze`, `vermin`, `giant`): a "Wolf" is a beast, a "Goblin" is small with pointy ears and green skin, a "Skeleton" is bones, and the old `color` becomes the outfit or fur. The equipped weapon (sword, dagger, axe, mace, staff, bow, and for modern or post-apocalyptic games pistol, rifle or pipe, recognised from the item's id or name) and a shield are shown in the figure's hands. Figures turn to face the way they walk.

**Post-apocalyptic.** Names also pick wasteland defaults: a *Raider* gets a mohawk, spiked scrap pads and grime; a *Scavenger* goggles and a backpack; a *Survivor* a beanie; a *Soldier* or *Guard* a helmet and vest; a *Stalker* or *Cultist* a gas mask and bandolier; a *Ghoul* sickly skin and rags; a *Mutant* is large. *Radroach*, *Giant Ant* and other bugs get an insect body, a *Rad Dog* a beast body. Example:

```json
"raider_boss": { "name": "Raider Boss", "look": { "hairStyle": "mohawk", "hair": "#c0392b", "beard": true,
  "build": "broad", "gear": ["pads", "bandolier"], "grime": true, "outfit": "#3d2b22", "trim": "#8a3324" } }
``` The logic is in `src/render/look.js` and the drawing in `src/render/figure.js`.

## Maps

```js
village: {
  name: 'Oakvale',
  layout: ['#####', '#@.E#', '#####'],
  legend: {
    '#': 'wall', '.': 'floor',
    '@': { tile: 'floor', start: true },
    'E': { tile: 'floor', spawn: { template: 'elder', id: 'elder' } },
    '>': { tile: 'stairs', trigger: { on: 'enter', do: [{ type: 'teleport', map: 'cave', x: 1, y: 1 }] } },
  },
  spawns: [{ template: 'rat', x: 3, y: 1 }],
  triggers: [{ id: 'ambush', on: 'step', area: {x,y,w,h} | at: [x,y] | entity: 'id',
               who: 'party' | 'any' | entityId, once: true, if: expr, chance: 10, do: [effects] }],
  onEnter: [effects],
  areas: { well: { name: 'Old Well', x: 8, y: 1, w: 2, h: 2 } },   // named places for quest objectives
  fog: true, sight: 9,                                              // isometric view: fog of war and sight radius
  heights: ['00000', '00120', '00000'],                             // optional ground levels 0-9 (cliffs: steps > climb)
  climb: 1,                                                         // how many levels a walker can step up or down
  decor: [{ x: 1, y: 1, k: 'flowers' }],                            // ground decor, looks only (see DECOR in src/world/terrain.js)
  light: 'night',                                                   // day | dusk | night | cave | dungeon | toxic | storm
}
```

Trigger kinds: `enter`, `exit`, `step`, `bump`, `interact`, plus any you fire yourself with `world.fire(kind, entity, x, y)`.
Tiles (`engine.tiles` / module `tiles`): `passable`, `passableIf` expr, `opaque`, `moveCost`, `glyph`, `color`, `sprite`, `onEnter`, `iso: { kind: 'flat'|'block'|'water'|'tree'|'doorway', pattern, height, depth }`, `glow`. `customTileDef(spec)` builds one from a Creator tile (`{ kind, color, pattern, height }`).

## Dialogue

```js
smith: {
  start: 'hello',
  nodes: {
    hello: {
      speaker: 'Smith', text: 'Need a blade, {self.name}?', do: [effects],
      options: [
        { text: 'Buy (10g)', disabledIf: "!self.hasItem('gold',10)", showDisabled: true,
          do: [{type:'takeItem', item:'gold', qty:10}, {type:'giveItem', item:'sword'}], goto: 'thanks' },
        { text: '[Intimidate]', if: 'self.str >= 14',
          check: { id: 'skill', stat: 'str', dc: 15 }, outcomes: { success: 'free', failure: 'angry' } },
        { text: 'Bye', end: true } ] },
    router: { route: [{ if: 'flags.angry', goto: 'angry' }, { goto: 'hello' }] },
    thanks: { text: 'Pleasure.', next: 'hello' },
  }
}
```

API: `dialogue.start(id, ctx)`, `view()`, `choose(index)`, `continue()`, `end()`.

## Quests

```js
rats: { name: 'Rat Problem', stages: {
  started: { text: 'Clear the cellar.' },
  done:    { text: 'Cellar cleared.', complete: true, do: [{ type: 'giveXP', amount: 100 }] },
  failed:  { text: 'The inn burned down.', failed: true } } }
```

In expressions: `quests.rats.started`, `quests.rats.stage == 'done'`, `quests.rats.done`, `quests.rats.failed`.

### Objectives and branches

A stage can list **objectives**; when the required ones are met the quest moves on by itself, to the first **branch** whose `if` is true, else `next`, else the following stage. Progress is saved.

```js
find: { text: 'Find the idol.',
  objectives: [
    { type: 'defeat',  ref: 'bandit', qty: 3 },          // template or entity id
    { type: 'collect', ref: 'idol' },                     // the party carries it
    { type: 'talk',    ref: 'mayor' },                    // talk to / bump into
    { type: 'use',     ref: 'altar' },                    // interact with an object
    { type: 'reach',   map: 'camp', area: 'well' },       // a named area of a map (or area: {x,y,w,h})
    { type: 'flag',    flag: 'spared_chief' },
    { type: 'expr',    if: 'party.length >= 2', text: 'Find a companion', optional: true } ],
  branches: [{ if: 'flags.spared_chief', to: 'peace' }],
  next: 'war' },
```

`engine.story.objectives(questId)` → `[{ text, count, need, done, optional }]` for a journal.

### Story beats

```js
story: { beats: [
  { id: 'intro', when: { event: 'start' }, title: 'Prologue', text: '...' },
  { id: 'ch2',   when: { event: 'questDone', quest: 'idol' }, title: 'Chapter 2', do: [effects] },
  { id: 'end',   when: { event: 'questFailed', quest: 'idol' }, if: 'flags.x', ending: true, text: '...' } ] }
```

`when.event`: `start`, `questStarted`, `questDone`, `questFailed`, `questStage` (+ `stage`), `enterMap` (+ `map`), `flag` (+ `flag`). Each beat fires once (`once: false` to repeat); `engine.state.story` records what fired and which ending was reached.

## Events

Subscribe with `engine.events.on(name, fn, {priority})`. Payloads marked ✎ can be edited, and handlers can set `cancel = true` on them.

`log`, `check`, `damage:before` ✎, `damage:after`, `effect:<type>` ✎, `action:before` ✎, `action:after`,
`entity:created`, `entity:defeated`, `entity:levelup`, `entity:equip`, `entity:unequip`, `entity:modifier` ✎ (`total`),
`condition:applied`, `condition:removed`, `item:used`, `party:join`,
`combat:start`, `combat:round`, `combat:turn`, `combat:turnEnd`, `combat:end`,
`move:before` ✎, `move`, `move:blocked`, `interact`, `trigger`, `map:enter`, `map:tile`,
`dialogue:start`, `dialogue:node`, `dialogue:choice`, `dialogue:end`, `quest:stage`, `quest:objective`,
`story:beat`, `story:end`, `inventory:change`, `effects:after`,
`heal`, `clock:tick`, `clock:complete`, `rest`, `settings:difficulty`,
`game:start`, `game:loaded`, `plugin:installed`, and `*` (everything).

## Rendering

`src/render/` (import `crpg-engine/render`) holds the browser views. Both draw a *scene*: plain data built by `sceneFromEngine(engine)` (or `sceneFromMapSpec(creator, map)` in the Creator).

```js
import { IsoRenderer, AsciiRenderer, sceneFromEngine } from 'crpg-engine/render';
const view = new IsoRenderer(canvas, { height: 560 });   // or new AsciiRenderer(canvas)
view.setScene(sceneFromEngine(engine, { targets, path }));
view.pick(ev.clientX, ev.clientY);                       // → { x, y }
```

The isometric view draws square tiles as 2:1 diamonds with placeholder art from each tile's `color` (walls, trees, water, doorways are recognised by id or by `passable`/`opaque`; set `iso: {...}` on a tile to override), sorts back to front, glides creatures between tiles, fades walls in front of the party and keeps a fog of war. The math lives in `src/render/iso.js` and has no DOM.

- **Figures** (`src/render/figure.js`, `look.js`): `drawFigure(ctx, resolveLook(who), x, y, { facing, back, anim: 'idle'|'walk'|'attack'|'hit', time, weapon, shield })`. A `look` may set body, build, height, width, head, limbs, colors, hair, headgear, gear, `extras` (wings, tail, spikes, horns, tusks, glow) and `accent`. `LOOK_PRESETS`, `randomLook()`.
- **Object models** (`src/render/model.js`): an entity or template `model` is a list of shapes `{ type: 'box'|'cylinder'|'sphere'|'cone'|'pyramid'|'wedge'|'flame', x, y, z, w, d, h, turn, color, pattern }`; `drawModel(ctx, model, cx, cy, { rot, time, scale })`. `MODEL_PRESETS`.
- **Terrain** (`src/world/terrain.js`): map `heights` lift tiles and draw cliff faces; `decor` is drawn on the ground; `light` darkens the view with light around the party, flames, glowing models and glowing tiles.

## Extension points

| You want… | Do this (JS) |
|---|---|
| a new game system | write a ruleset object (copy `rulesets/d20.js`) |
| a new effect | `engine.effects.define('knockback', (engine, fx, ctx) => {...})` |
| custom one-off logic | `engine.scripts.define('openVault', (engine, ctx, args) => {...})` → `{type:'script', script:'openVault'}` |
| a new function in expressions | `engine.functions.d = (n) => ...` or a module's `functions` key |
| a new AI | `engine.ai.define('coward', (engine, combat, actor) => {...})` → template `ai: 'coward'` |
| rule tweaks without forking | listen to `damage:before`, `entity:modifier`, `action:before`… and edit the payload |
| a bundle of all of the above | a plugin: `{ id, install(engine) {...}, items: {...}, actions: {...} }` → `engine.use(plugin)` |
| out-of-turn actions | `combat.react(reactor, actionId, target)` (pays `reaction`) |
| progress clocks | `engine.tickClock(id, n, {segments, label, onComplete})` |
| difficulty | `new Engine({ difficulty })`, `engine.setDifficulty('story')`, `engine.difficulty` |
| a different renderer | read `engine.world`, `engine.party`, `engine.combat`, and `engine.dialogue.view()`; call `moveParty`, `combat.perform`, `dialogue.choose` |
