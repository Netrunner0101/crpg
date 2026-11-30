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
| logic | `== != < <= > >=`, `&& \|\| !` (or `and or not`), `cond ? a : b` |
| variables | `self`, `target`, `flags.x`, `quests.q.stage`, `party`, `round`, plus params a check receives |
| entity fields | `self.hp`, `self.hp_max`, `self.str`, `self.ac` (derived), `self.level`, `self.name` |
| entity methods | `self.hasTag('undead')`, `self.hasCondition('poisoned')`, `self.hasItem('key', 1)`, `self.count('gold')`, `self.stat('dex_mod')`, `self.equipped('weapon')` |
| global helpers | `has('rusty_key')` (anyone in the party has it), `chance(25)` |

`{expr}` inside text (dialogue, logs, quest stages) is interpolated: `"Hello {self.name}"`.

An entity's own formulas (ruleset `derived`, resource `max`) may also use bare names: `floor((str - 10) / 2)`.

## Ruleset

```js
{
  id: 'mysystem', name: 'My System',
  attributes: { str: { default: 10 }, ... },        // stored numbers
  derived:    { str_mod: 'floor((str-10)/2)', ac: '10 + dex_mod' },  // formulas
  resources:  { hp: { max: 'max_hp', min: 0, refillOnLevel: true }, mp: {...} },
  damageResource: 'hp',                 // what `damage`/`heal` change
  defeated: 'self.hp <= 0',             // expr: out of the fight?
  damageFormula: 'max(0, amount - target.armor)',   // optional hook (amount, target, damageType)
  slots: ['weapon', 'armor'],           // equipment slots
  distance: 'chebyshev' | 'manhattan' | 'euclidean' | 'diagonal5e10',
  playerFaction: 'party',
  defaultCheck: 'attack',
  checks: { ... },                       // see Checks
  combat: {
    initiative: '1d20 + self.dex_mod',
    initiativeMode: 'individual' | 'side', firstSide: 'party',
    turn: { action: 1, bonus: 1, move: 'self.speed' },   // pools refilled each turn
    movePool: 'move',                    // pool that pays for movement (null = free)
    canAct: "!self.hasTag('incapacitated')",
    onTurnStart: [effects], onRoundStart: [effects],
    removeDefeated: true,
  },
  progression: {
    xpTable: [0, 300, 900],              // or xpForLevel: 'level * 100' (level = level being reached)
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

`engine.check(id, {self, target, ...params})` returns `{ total, natural, outcome, success, margin, rolls }`.
Inside `target`/`critical`/`outcome` expressions you also get `total`, `natural`, `vs`, `margin`.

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
| `startCombat` | `enemies: [templateId \| entityId \| 'target' \| {template,x,y}]`, `allies`, `onVictory`, `onDefeat` |
| `startDialogue` | `dialogue`, `speaker` |
| `teleport` | `map`, `x`, `y` |
| `spawn` | `template`, `id`, `x`, `y` |
| `setTile` | `tile`, `x`, `y` (defaults to the trigger's tile) |
| `joinParty` | `entity` (default: the dialogue/interaction target) |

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
  check: { id: 'save', roller: 'target', stat: 'dex', dc: 'self.spell_dc' },  // roller: 'target' = saving throw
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
  modifiers: { atk_bonus: 1, ac: '1' },   // add to any attribute or derived stat (expr allowed)
  grantsTags: ['resist_fire'],
  actions: ['flame_burst'],      // granted while equipped
  stackable: true, consumable: false, value: 300,
  use: [effects], useIf: expr, useCost: { action: 1 },   // usable items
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
  saveEnds: { check: 'save', stat: 'con', dc: 12 }, saveAt: 'turnEnd',
  immunity: "self.hasTag('undead')",
}
```

## Templates

Creatures, classes, races, NPCs, even chests are templates. Compose them with `extends`:

```js
dwarf:   { attributes: { con: 12 }, tags: ['dwarf'] },
fighter: { attributes: { hd: 10 }, actions: ['second_wind'], equipment: { weapon: 'axe' } },
brokk:   { extends: ['dwarf', 'fighter'], name: 'Brokk', glyph: 'B', color: '#c0a060',
           faction: 'enemy', ai: 'basic', level: 3,
           items: [{ id: 'gold', qty: 10 }], dialogue: 'brokk_talk',
           interact: [effects],        // when the party bumps into or interacts with it
           rewards: [effects],         // when defeated in combat
           meta: { anything: 'you like' } }
```

Merge rules: objects deep-merge, arrays concatenate, scalars are overridden by later layers.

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
}
```

Trigger kinds: `enter`, `exit`, `step`, `bump`, `interact`, plus any you fire yourself with `world.fire(kind, entity, x, y)`.
Tiles (`engine.tiles` / module `tiles`): `passable`, `passableIf` expr, `opaque`, `moveCost`, `glyph`, `color`, `sprite`, `onEnter`.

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

In expressions: `quests.rats.started`, `quests.rats.stage == 'done'`, `quests.rats.done`.

## Events

Subscribe with `engine.events.on(name, fn, {priority})`. Payloads marked ✎ can be edited, and handlers can set `cancel = true` on them.

`log`, `check`, `damage:before` ✎, `damage:after`, `effect:<type>` ✎, `action:before` ✎, `action:after`,
`entity:created`, `entity:defeated`, `entity:levelup`, `entity:equip`, `entity:unequip`, `entity:modifier` ✎ (`total`),
`condition:applied`, `condition:removed`, `item:used`, `party:join`,
`combat:start`, `combat:round`, `combat:turn`, `combat:turnEnd`, `combat:end`,
`move:before` ✎, `move`, `move:blocked`, `interact`, `trigger`, `map:enter`, `map:tile`,
`dialogue:start`, `dialogue:node`, `dialogue:choice`, `dialogue:end`, `quest:stage`,
`game:start`, `game:loaded`, `plugin:installed`, and `*` (everything).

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
| a different renderer | read `engine.world`, `engine.party`, `engine.combat`, and `engine.dialogue.view()`; call `moveParty`, `combat.perform`, `dialogue.choose` |
