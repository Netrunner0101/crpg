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

1. **Choose the rules system** (top bar): Heroic d20, Dice Pool d6, or **My own rules**. You can switch later; classes, tiers and gear are re-interpreted by the new rules.
   - **⚙ Rules** (top of the sidebar) is the **Rules Studio**: make your own system without code (see [below](#the-rules-studio)).
2. **Characters**: set the *role*:
   - **Player character**: starts in your party (the game starts where you place them).
   - **Companion**: can be recruited (free, or for a price; a Persuade option is added automatically).
   - **NPC**: talks. Give them a *greeting* and *topics*. Each topic can start or complete a quest, give an item (once), let the party rest, join the party, or start a fight.
   - **🎨 Look** (on every character and enemy): the **Character Studio**. See [below](#the-character--enemy-studio).
3. **Enemies**: pick a **tier** (minion / normal / elite / boss) and **level**. The rules system works out HP, defense, attack bonus and XP (Heroic d20), or wound threshold, threat and clocks (Dice Pool d6). Set *notices you within N tiles* to make them attack on sight.
4. **Weapons / Armor / Items**: describe them simply (light/medium/heavy/ranged, magic bonus). Each rules system also has a standard armory of weapons and armor.
5. **Objects**: chests (loot), doors (optionally locked by a key item), signs, rest spots (bed, campfire, shrine), levers (open a wall), traps (hidden), decorations.
   - **🧱 Model** (on every object except traps): the **Object Studio**. See [below](#the-object-studio).
6. **Quests**: stages with **objectives** linked to things in your game (talk to *Mayor Edda*, defeat ×3 *Bandit*, carry the *Iron Key*, use the *Strongbox*, reach the *Old Well* area, a story flag). When the objectives are done the quest moves on by itself. **Branches** send it different ways ("if the flag *spared the chief* is set, go to *Mercy*"), and a quest can have several endings that complete or fail it, each with its own reward. Choose **how it starts**: a quest giver (the conversation topic is made for you), at the start of the game, on entering a map, after another quest, or when a flag is set. The **Quest flow** graph shows the whole quest; click a box to jump to that stage.
7. **Story** (top of the sidebar): the opening text, chapters and endings (each happens when a quest starts / is completed / fails, a map is entered or a flag is set), and the story flags. Conversation topics can **set a flag** and can be shown only when a flag is (or isn't) set, which is how the player's choices steer the story.
8. **🧱 Tiles** (top of the sidebar) and the map tools of the **World Studio**: your own tiles and themes, ground height, decor and lighting. See [below](#the-world-studio).
9. **World**: a new map asks for a **size** (tiny 12×10 up to huge 64×48, or custom up to 128×96) and a starting ground (room, outdoors, cave, open, empty); maps can be resized later from a corner or the center. Paint terrain with the brush, rectangle, **room** (floor with walls around) or fill tools (Ctrl+Z undoes). The **Place** palette lists your characters, enemies and objects; quick buttons create a new NPC, companion, minion, boss, chest, door, campfire, trap, barrel… and put it in your hand. Add **exits** to other maps, drag **encounter zones** for random fights and **story areas** for quests. Switch between the **top-down** and the **isometric** view; both can be painted (in isometric, right-drag pans and the wheel zooms). The *Inspect* tool shows what stands on a tile and which quests use it.

Every character, enemy, item and object shows **Used by**: the maps, quests and conversations it is linked to. The status bar lists what must be fixed before playing and, separately, **hints** such as "Quest X never starts" or "Ghoul is not on any map yet".

The status bar always says what is still missing ("Place your player character on a map…"). When it says **✔ Ready to play**, press **▶ Play**.

- Work is **autosaved**: in the browser, or in Supabase when the server is configured for it (the badge in the top bar says which). **Open project…** lists your saved projects. **Save project** downloads a `*.project.json` file as a backup.
- **▶ Play** publishes the game and opens it. With Supabase, the status bar shows a **share link** anyone can open.
- **Export game** downloads the playable module (`*.json`). Play it with `node examples/cli.js --module my-game.json`, or load it in your own front-end with `engine.loadModule(module); engine.newGame()`.
- Each form has a **Preview** showing exactly what the engine receives.

## The Character & Enemy Studio

![The Character Studio: a dragonkin attacking, with presets, body sliders and colors](character-studio.png)

Every character and enemy has a **🎨 Look** panel. It is a small 2.5D model builder: no drawing skills, no image files.

- **Preview**: a large isometric view, animated. **⟲ ⟳** (or drag) turns the figure (front right, front left, back left, back right); the mouse wheel zooms; **Idle / Walk / Attack / Hit** play the animations. The small box shows the size on the map. The held weapon and shield come from the character's gear.
- **Start from** one of 26 presets: people (hero, knight, mage, rogue, ranger, healer, noble, dwarf), wasteland (raider, scavenger, soldier, stalker), monsters (goblin, orc brute, skeleton, ghoul, demon, dragonkin) and creatures (wolf, bear, hellhound, giant rat, giant bat, giant bug, giant wasp, slime). **🎲 Randomize** keeps the body type; **🎲 Surprise me** picks anything; **↺ Automatic** goes back to the look guessed from the name.
- **Body**: person, small person, big brute, skeleton, beast, critter, bug or blob; slim / normal / broad; sliders for **height, width, head size, arms & legs**; skin (or fur, scales, slime) and eye colors.
- **Head**: hair style and color, headgear (hood, helmet, crown, horned helm, wizard hat, bandana, gas mask, goggles, beanie, face wrap), ears, beard.
- **Clothes & gear**: clothes and trim colors, cape, dirty and patched, shoulder pads, armored vest, bandolier, backpack.
- **Extras**: wings, tail, spikes, horns, tusks, glowing eyes, with a color for wings and tail.

Choices with a dashed border are automatic; click one to make it yours. The look is saved as `look` on the character or enemy and drawn the same way in the game. In the game, a figure walking up the screen shows its back.

![All the presets, from the front and the back, with attack and hit frames](looks.png)

## The World Studio

![A dungeon made with the World Studio: themed tiles, lava, a raised platform, candles and torchlight](world-studio.png)

**🧱 Tiles** (top of the sidebar) is where you make terrain of your own:

- **Add a theme** in one click: Dungeon (flagstones, dungeon wall, iron bars, dark water, rubble), Forest (moss, dirt path, bush, pine, mud), Wasteland (cracked earth, sand, asphalt, rusted wall, rubble pile, toxic pool), City (cobblestones, brick wall, wood floor, tile floor, carpet, fence), Snow (snow, ice, frozen rock, snowy pine, frozen lake) and Volcanic (basalt, ash, lava, obsidian wall). Or start from **+ Empty tile**.
- Each tile has a **kind** that decides how it plays: floor (walk on it), wall (blocks movement and sight), low obstacle (blocks movement, not sight), shallow water or mud (slow), deep water / lava / chasm (cannot cross), tree, doorway. Then a **color**, a **surface pattern** (grass, dirt, moss, sand, snow, ice, cobblestones, flagstones, tiles, wood planks, carpet, cracked, rough rock, metal plates, bricks, lava and toxic that glow) and, for walls and obstacles, a **height**.
- A preview shows every tile in the isometric view. Tiles get a free map character automatically; they appear in every map's **Terrain** palette after the built-in ones (**+ Tiles…** jumps back here).

![Your tiles, with a preview](tiles.png)

On each map:

- **Height**: **▲ Raise**, **▼ Lower**, **⇵ Set level** (0–9) and **▭ Flatten**, with a 1×1, 3×3 or 5×5 brush. Raised ground gets cliff faces; characters stand on top. Walkers can climb one level per step; higher steps are cliffs they walk around (the engine's pathfinding knows). The top-down view shows the level in each tile's corner.
- **Decor**: grass tufts, flowers, pebbles, rocks, debris, bones, mushrooms, fallen leaves, puddles, cracks, stains and candles (they glow), scattered with a brush and a density; **⌫ Erase decor** removes them. Decor is only for looks.
- **Lighting** (in the map's form): day, dusk, night, cave, dungeon (warm torchlight), toxic haze or storm. The party carries a light; flames, glowing models, lava, toxic pools and candles light their surroundings. **💡 Lighting** turns the preview off while you paint.

Saved on the map spec as `heights` (one digit per tile), `decor` (`[{ x, y, k }]`) and `light`; tiles as `project.tiles`. See [`src/world/terrain.js`](../src/world/terrain.js).

## The Object Studio

![The Object Studio: a well built from cylinders, boxes and a pyramid roof](object-studio.png)

Every object (except hidden traps) has a **🧱 Model** panel: build how it looks from simple 3D shapes. What it *does* (chest, door, sign, rest spot, lever…) is still chosen in the form above, so the look and the behavior are separate.

- **Start from** a library of 24 props: chest, barrel, crate, door, iron gate, campfire, bed, lever, signpost, statue, pillar, tree, pine, rock, table, altar, well, lamp post, cauldron, throne, terminal, car wreck, fence, bone pile.
- **Add a shape**: box, cylinder, ball, cone, pyramid, ramp or flame (animated, it glows).
- **Each shape** has a color, a surface pattern (plain, wood, metal, stone, rust, cloth, leaves, glow), a position on the tile (X, Y and Lift), a size (width, depth, height) and a turn in degrees. **⧉** duplicates it, **🗑** deletes it.
- **Preview**: the tile and its neighbours in the isometric view. Turn the view with the slider or **⟲ ⟳** to check every side; the mouse wheel zooms. Click a shape to select it (it is outlined), **drag to move it**, hold **Shift** while dragging to lift it.
- **↺ Simple look** removes the model; the object is then drawn as before from its kind and color.

One tile spans X and Y from −16 to 16; a wall is 40 high. The model is saved as `model` on the object (a list of shapes, see [`src/render/model.js`](../src/render/model.js)) and drawn the same way in the Creator's map view and in the game.

![The model library](models.png)

## The Rules Studio

![The Rules Studio: dice, attributes and formulas](rules-studio.png)

Open **⚙ Rules** in the sidebar and press **Create my rules** (or pick *My own rules* in the top bar). Start from a preset and change anything:

| Preset | The roll |
|---|---|
| d20 + bonus vs target | `1d20 + bonus ≥ target`, natural 20 critical, natural 1 fumble |
| d100 roll-under | `1d100 ≤ skill − difficulty`, 5 or less critical, 96+ fumble |
| 3d6 roll-under | `3d6 ≤ skill` |
| d6 pool, count 5s and 6s | skill × d6, every 5+ is a hit |
| d10 pool, count 7+ | skill × d10, every 7+ is a hit |
| d6 pool, keep the highest | 6 strong, 4–5 partial (half damage), else a miss |
| 2d6 + bonus | 10+ strong, 7–9 partial, 6− miss |
| d12 / d8 + bonus | smaller dice, smaller numbers |

What you can change:

- **Dice**: how a roll works (roll-over, roll-under, count hits, keep highest, strong/partial/miss), the die (**d4, d6, d8, d10, d12, d20, d100**), how many dice and whether to add them or keep the highest/lowest, criticals, fumbles, the usual difficulty.
- **Attributes**: add, rename or remove them and set their starting values. Choose which attribute melee, ranged, talking and dodging use. Renaming updates formulas and classes.
- **Formulas**: hit points, defense, damage bonus, speed and initiative, written with your attribute ids (`8 + vigor * 2 + (level - 1) * 4`). A table shows what each class and a sample boss get, live.
- **Turns, weapons and armor**: actions and quick actions per turn, weapon damage dice per kind, whether armor makes you harder to hit or **soaks** damage, XP per level, the name of your money, and how much enemy tiers add.
- **Extra resources**: mana, stamina, sanity, ammo… with a maximum formula.
- **Classes**: starting attributes, weapon and armor.
- **Dice tester**: rolls the attack 2,000 times and shows the chance of each outcome, plus a success table for nearby difficulties. *Roll once* shows the dice.

![The dice tester](rules-tester.png)

The rules are saved in the project (`project.rules`) and in the exported game (`module.rules`), so the web player and `node examples/cli.js --module my-game.json` play them as they are. The status bar reports broken formulas ("Hit points formula: Unknown variable…") before you play.

From code: `buildRuleset(rules)` in [`rulesets/custom.js`](../rulesets/custom.js) turns the same JSON into a ruleset; `RULE_PRESETS` holds the presets.

## The Creator API

```js
import { Engine, Creator } from './src/index.js';
import { rulesets } from './rulesets/index.js';

const c = new Creator(rulesets.heroic, { name: 'Crypt of Bones' });

c.weapon({ name: 'Moon Blade', kind: 'medium', damageType: 'light', bonus: 1 });
c.potion({ name: 'Healing Draught' });
c.item({ name: 'Crypt Key', kind: 'key' });
c.quest({ name: 'Lay Them to Rest', stages: ['Enter the crypt.', 'Destroy the Bone Lord.', 'Return to the priest.'], reward: { xp: 300, gold: 50 } });

c.player({ name: 'Mara', class: 'mender', weapon: 'moon_blade', items: [{ item: 'healing_draught', qty: 2 }] });
c.companion({ name: 'Finn', class: 'scout', cost: 15, greeting: 'Crypts? I love crypts.' });
c.npc({ name: 'Father Aldo', greeting: 'The dead walk, child.', topics: [
  { ask: 'How can I help?', answer: 'Destroy the Bone Lord.', action: 'startQuest', quest: 'lay_them_to_rest' },
  { ask: 'It is done.', answer: 'Bless you!', action: 'completeQuest', quest: 'lay_them_to_rest', needStage: 2 },
  { ask: 'May we rest?', answer: 'The chapel is yours.', action: 'rest' },
] });

c.enemy({ name: 'Skeleton', tier: 'minion', weapon: 'shortsword', tags: 'weak_crushing', aggro: 4 });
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
const engine = new Engine({ ruleset: rulesets.heroic });
engine.loadModule(c.build());
engine.newGame();
```

Ids are made from names (`'Father Aldo'` → `father_aldo`). `c.rename(id, newName)` changes an id and updates every reference to it.

### What each description accepts

| Adder | Fields |
|---|---|
| `player / companion / npc` | `name, class, level, glyph, color, weapon, armor, gold, items:[{item,qty}], greeting, topics, cost` (companion), `tags`, `look` |
| `look` | `body, build, height, width, head, limbs, skin, eyes, hair, hairStyle, beard, ears, headgear, outfit, trim, cape, grime, gear:[...], extras:[wings, tail, spikes, horns, tusks, glow], accent` (all optional; see `src/render/look.js`, presets in `LOOK_PRESETS`) |
| topic | `ask, answer, action: none \| startQuest \| setQuestStage \| completeQuest \| giveItem \| setFlag \| rest \| join \| fight, quest, stage, needStage, item, qty, flag, needFlag ('name' or '!name'), if` |
| `enemy` | `name, tier: minion \| normal \| elite \| boss, level, weapon, armor, aggro, gold ('1d6'), xp, loot, onDefeat:{quest, stage}, tags, glyph, color` |
| `weapon` | `name, kind: light \| medium \| heavy \| ranged, damage, damageType, range, bonus, value` |
| `armor` | `name, weight: light \| medium \| heavy \| shield, bonus, value` |
| `potion / item` | `name, heal` (potion), `kind: key \| treasure \| misc`, `value` |
| `object` | `model: [{type, x, y, z, w, d, h, turn, color, pattern}], name, kind: chest \| door \| sign \| shrine \| lever \| trap \| decoration, text, gold, loot, key, rest, opensX, opensY, damage` |
| `quest` | `name, description, start: {how: topic \| gameStart \| enterMap \| afterQuest \| flag, npc, ask, answer, map, quest, flag}, stages: [text \| {id, text, objectives, branches: [{cond: {kind, value}, to}], next, end: complete \| fail, reward}], reward: {xp, gold, item}` |
| `map` | `heights: ['0012'…], decor: [{x, y, k}], light, name, rows: [...]` or `size: 'medium' \| {w,h}, ground: 'room' \| 'outdoors' \| 'cave' \| 'open' \| 'empty'`; `placements:[{ref,x,y}], exits:[{x,y,to,tx,ty}], encounters:[{x,y,w,h,chance,enemies,text}], areas:[{id,name,x,y,w,h}], intro` |
| `prop` | `c.prop('chest' \| 'door' \| 'campfire' \| 'bed' \| 'lever' \| 'trap' \| 'barrel' \| 'statue' …, extra)` |
| story | `c.project.story = { intro: {title, text}, chapters: [{id, title, text, when}], endings: [{id, title, text, when}], flags }` with `when: {event: questStarted \| questDone \| questFailed \| enterMap \| flag, quest, map, flag}` |

Map tile characters: `#` wall, `.` floor, `,` grass, `:` road, `~` water (slow), `W` deep water, `T` tree, `+` doorway, `=` bridge, `X` cave wall, `_` cave floor, space = nothing.

### Teaching a new ruleset to the Creator

The Creator asks the ruleset's `create` kit to translate descriptions. To support your own system, add a `create` object to it (see the creation kit in `rulesets/heroic.js` or `rulesets/pool.js`):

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
  labels: { class: 'Class', weaponBonus: 'Magic bonus', armorBonus: '…', heal: '…', trapDamage: '…', tagsHint: '…' }, // form words
  features: { damageDice: true, enemyArmor: true, ranges: true }, // which form fields make sense in this system
}
```

### Difficulty of generated enemies

Tier numbers are deliberately gentle. On *Normal*, a simple bot party beats the example's boss about 95% of the time with either ruleset, and almost always on *Story*. In Heroic d20 a level-1 *boss* has 16 HP and defense 13. Players can pick the difficulty (`?difficulty=story` in the web player, `--difficulty` in the terminal).
