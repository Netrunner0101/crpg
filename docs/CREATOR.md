# Making games: the Creator

There are two ways to make content, and both produce the same thing: a JSON **game module** the engine plays.

| | For | Where |
|---|---|---|
| **Visual Creator** | everyone: forms, a map painter, a ▶ Play button | `tools/creator/` in a browser |
| **Creator API** | code / generated content | `import { Creator } from './src/index.js'` |

![The visual Creator: map painter with characters, enemies, exits and an encounter zone](creator.png)

## The visual Creator

```bash
npm start
```

Open <http://localhost:8080/tools/creator/> (or your Railway domain + `/tools/creator/`). It starts with an example game, *The Bandit Camp*, to explore and change.

1. **Choose the rules system** (top bar): 5e SRD or Forged in the Dark. You can switch later; classes, tiers and gear are re-interpreted by the new rules.
2. **Characters**: set the *role*:
   - **Player character**: starts in your party (the game starts where you place them).
   - **Companion**: can be recruited (free, or for a price; a Persuade option is added automatically).
   - **NPC**: talks. Give them a *greeting* and *topics*. Each topic can start or complete a quest, give an item (once), let the party rest, join the party, or start a fight.
3. **Enemies**: pick a **tier** (minion / normal / elite / boss) and **level**. The rules system works out HP, AC, attack bonus and XP (5e), or harm threshold, threat and clocks (Blades). Set *notices you within N tiles* to make them attack on sight.
4. **Weapons / Armor / Items**: describe them simply (light/medium/heavy/ranged, magic bonus). Each rules system also has a full standard armory (SRD weapons and armor for 5e).
5. **Objects**: chests (loot), doors (optionally locked by a key item), signs, rest spots (bed, campfire, shrine), levers (open a wall), traps (hidden), decorations.
6. **Quests**: a list of stages; the last stage pays the reward. NPC topics and defeated enemies move quests along.
7. **World**: paint tiles by click-and-drag, choose a thing from *Place* and click to put it on the map, add **exits** to other maps, and drag **encounter zones** for random fights.

The status bar always says what is still missing ("Place your player character on a map…"). When it says **✔ Ready to play**, press **▶ Play**.

- Work is **autosaved**: in the browser, or in Supabase when the server is configured for it (the badge in the top bar says which). **Open project…** lists your saved projects. **Save project** downloads a `*.project.json` file as a backup.
- **▶ Play** publishes the game and opens it. With Supabase, the status bar shows a **share link** anyone can open.
- **Export game** downloads the playable module (`*.json`). Play it with `node examples/cli.js --module my-game.json`, or load it in your own front-end with `engine.loadModule(module); engine.newGame()`.
- Each form has a **Preview** showing exactly what the engine receives.

## The Creator API

```js
import { Engine, Creator } from './src/index.js';
import { rulesets } from './rulesets/index.js';

const c = new Creator(rulesets.srd5e, { name: 'Crypt of Bones' });

c.weapon({ name: 'Moon Blade', kind: 'medium', damageType: 'radiant', bonus: 1 });
c.potion({ name: 'Healing Draught' });
c.item({ name: 'Crypt Key', kind: 'key' });
c.quest({ name: 'Lay Them to Rest', stages: ['Enter the crypt.', 'Destroy the Bone Lord.', 'Return to the priest.'], reward: { xp: 300, gold: 50 } });

c.player({ name: 'Mara', class: 'cleric', weapon: 'moon_blade', items: [{ item: 'healing_draught', qty: 2 }] });
c.companion({ name: 'Finn', class: 'rogue', cost: 15, greeting: 'Crypts? I love crypts.' });
c.npc({ name: 'Father Aldo', greeting: 'The dead walk, child.', topics: [
  { ask: 'How can I help?', answer: 'Destroy the Bone Lord.', action: 'startQuest', quest: 'lay_them_to_rest' },
  { ask: 'It is done.', answer: 'Bless you!', action: 'completeQuest', quest: 'lay_them_to_rest', needStage: 2 },
  { ask: 'May we rest?', answer: 'The chapel is yours.', action: 'rest' },
] });

c.enemy({ name: 'Skeleton', tier: 'minion', weapon: 'shortsword', tags: 'vuln_bludgeoning', aggro: 4 });
c.enemy({ name: 'Bone Lord', tier: 'boss', level: 2, weapon: 'greatsword', onDefeat: { quest: 'lay_them_to_rest', stage: 3 } });
c.object({ name: 'Crypt Door', kind: 'door', key: 'crypt_key' });
c.object({ name: 'Ossuary Chest', kind: 'chest', gold: 40, loot: [{ item: 'crypt_key' }] });

c.map({
  name: 'Chapel', intro: 'Candles flicker in the old chapel.',
  rows: ['##########', '#........#', '#........#', '####.#####'],
  placements: [{ ref: 'mara', x: 1, y: 1 }, { ref: 'father_aldo', x: 5, y: 1 }, { ref: 'finn', x: 7, y: 2 }],
  exits: [{ x: 4, y: 3, to: 'crypt', tx: 1, ty: 1 }],
});
c.map({ name: 'Crypt', rows: ['XXXXXXXX', 'X______X', 'X______X', 'XXXXXXXX'],
  placements: [{ ref: 'skeleton', x: 4, y: 1 }, { ref: 'bone_lord', x: 6, y: 2 }, { ref: 'ossuary_chest', x: 6, y: 1 }] });

console.log(c.validate());            // [] when ready
const engine = new Engine({ ruleset: rulesets.srd5e });
engine.loadModule(c.build());
engine.newGame();
```

Ids are made from names (`'Father Aldo'` → `father_aldo`). `c.rename(id, newName)` changes an id and updates every reference to it.

### What each description accepts

| Adder | Fields |
|---|---|
| `player / companion / npc` | `name, class, level, glyph, color, weapon, armor, gold, items:[{item,qty}], greeting, topics, cost` (companion), `tags` |
| topic | `ask, answer, action: none \| startQuest \| setQuestStage \| completeQuest \| giveItem \| rest \| join \| fight, quest, stage, needStage, item, qty, if` |
| `enemy` | `name, tier: minion \| normal \| elite \| boss, level, weapon, armor, aggro, gold ('1d6'), xp, loot, onDefeat:{quest, stage}, tags, glyph, color` |
| `weapon` | `name, kind: light \| medium \| heavy \| ranged, damage, damageType, range, bonus, value` |
| `armor` | `name, weight: light \| medium \| heavy \| shield, bonus, value` |
| `potion / item` | `name, heal` (potion), `kind: key \| treasure \| misc`, `value` |
| `object` | `name, kind: chest \| door \| sign \| shrine \| lever \| trap \| decoration, text, gold, loot, key, rest, opensX, opensY, damage` |
| `quest` | `name, stages: [text...], reward: {xp, gold, item}` |
| `map` | `name, rows: [...], placements:[{ref,x,y}], exits:[{x,y,to,tx,ty}], encounters:[{x,y,w,h,chance,enemies,text}], intro` |

Map tile characters: `#` wall, `.` floor, `,` grass, `:` road, `~` water (slow), `W` deep water, `T` tree, `+` doorway, `=` bridge, `X` cave wall, `_` cave floor, space = nothing.

### Teaching a new ruleset to the Creator

The Creator asks the ruleset's `create` kit to translate descriptions. To support your own system, add a `create` object to it (see the end of `rulesets/srd5e.js` or `rulesets/fitd.js`):

```js
create: {
  classes: { knight: 'Knight', witch: 'Witch' },           // shown in the Class dropdown
  tiers: { minion: 'Minion', normal: 'Normal', elite: 'Elite', boss: 'Boss' },
  weaponKinds: { light: 'Light', medium: 'Medium', heavy: 'Heavy', ranged: 'Ranged' },
  armorWeights: { light: 'Light', heavy: 'Heavy', shield: 'Shield' },
  currency: 'gold',
  armory: () => ({ /* standard items by id */ }),
  character: (spec) => ({ attributes: {...}, actions: [...], equipment: {...} }),
  enemy: (spec) => ({ attributes: {...}, rewards: [...] }),
  weapon: (spec) => ({ slot: 'weapon', ... }),
  armor: (spec) => ({ slot: 'armor', ... }),
  potion: (spec) => ({ consumable: true, use: [...] }),
  trap: (spec) => [/* effects on the one who springs it */],
  persuadeCheck: { roll: '...', target: 'dc' },            // used by generated Persuade options
}
```

### Difficulty of generated enemies

Tier numbers are deliberately gentle. On *Normal*, a simple bot party beats the example's boss about 95% of the time with either ruleset, and almost always on *Story*. In 5e a level-1 *boss* has 16 HP and AC 13. Players can pick the difficulty (`?difficulty=story` in the web player, `--difficulty` in the terminal).
