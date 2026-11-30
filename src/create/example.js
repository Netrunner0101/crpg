import { Creator } from './Creator.js';
import { MODEL_PRESETS } from '../render/model.js';

const M = (id) => structuredClone(MODEL_PRESETS[id].model);

/**
 * A small but complete example project, "The Bandit Camp", built with the
 * Creator API for any ruleset that has a creation kit. It's the starting
 * template of the visual Creator and a good reference for the API.
 */
export function exampleProject(ruleset) {
  const kit = ruleset.create ?? {};
  const classes = Object.keys(kit.classes ?? {});
  const pick = (...prefs) => prefs.find((x) => classes.includes(x)) ?? classes[0];
  const armory = kit.armory?.() ?? {};
  // pool-style systems count wounds and XP in small numbers
  const small = kit.features?.damageDice === false;

  const c = new Creator(ruleset, {
    name: 'The Bandit Camp', description: 'Bandits have made camp east of Riverside. Drive them out.',
    story: {
      intro: { title: 'The Bandit Camp', text: 'Riverside has been robbed three times this month. The mayor is looking for help.' },
      chapters: [{ id: 'camp', title: 'Into the Camp', text: 'The bandit camp lies ahead. Mind the tripwires.', when: { event: 'enterMap', map: 'bandit_camp' } }],
      endings: [{ id: 'safe', title: 'The End', text: 'With the bandits gone, Riverside sleeps soundly again. (You can keep exploring.)', when: { event: 'questDone', quest: 'bandits' } }],
      flags: [],
    },
  });

  // ---- gear
  c.weapon({ name: 'Bandit Cleaver', kind: 'medium', value: 5 });
  c.weapon({ name: 'Old Bow', kind: 'ranged', value: 8 });
  c.armor({ name: 'Padded Coat', weight: 'light', value: 5 });
  c.potion({ name: 'Healing Potion', value: 25 });
  c.item({ name: 'Iron Key', kind: 'key' });

  // ---- story
  c.quest({
    name: 'Bandits',
    description: 'Bandits camp east of town. Drive them out and the mayor will pay you.',
    stages: [
      // objectives move the quest along by themselves
      { id: 's1', text: 'Drive the bandits out of their camp east of town.', objectives: [{ type: 'defeat', ref: 'bandit_leader' }] },
      // this one is finished by a conversation topic (Mayor Edda: "The bandits are dealt with.")
      { id: 's2', text: 'The bandit leader is beaten. Tell the mayor.' },
      { id: 's3', text: 'Riverside is safe again.', end: 'complete' },
    ],
    reward: { xp: small ? 2 : 300, gold: 30 },
  });
  c.quest({
    name: 'The Strongbox',
    description: 'The bandits keep their loot locked away.',
    start: { how: 'enterMap', map: 'bandit_camp' },
    stages: [
      { id: 'key', text: 'The bandit loot is behind a locked door. Find the key.', objectives: [{ type: 'collect', ref: 'iron_key' }] },
      { id: 'open', text: 'You have the key. Open the strongbox.', objectives: [{ type: 'use', ref: 'bandit_strongbox' }] },
      { id: 'done', text: 'The strongbox is yours.', end: 'complete', reward: { xp: small ? 1 : 50 } },
    ],
  });

  // ---- people
  c.player({ name: 'Rowan', class: pick('warrior', 'brawler'), gold: 10, items: [{ item: 'healing_potion', qty: 2 }] });
  c.companion({
    name: 'Isolde', class: pick('mender', 'adept'), glyph: 'I', color: '#c39bd3', cost: 5,
    greeting: 'Off to fight the bandits? I could help, for a small fee.',
    topics: [{ ask: 'What do you do?', answer: 'I keep people alive. Mostly.' }],
  });
  c.npc({
    name: 'Mayor Edda', glyph: 'E', color: '#f5cba7',
    greeting: 'Welcome to Riverside, traveller. These are hard times.',
    topics: [
      { ask: 'Any work?', answer: 'Bandits camp east of town. Drive them out and I will pay you.', action: 'startQuest', quest: 'bandits' },
      { ask: 'The bandits are dealt with.', answer: 'Wonderful! Here is your reward.', action: 'completeQuest', quest: 'bandits', needStage: 2 },
      { ask: 'Can we rest here?', answer: 'Of course. Sleep well.', action: 'rest' },
      { ask: 'Who are you?', answer: 'Mayor of Riverside, for my sins.' },
    ],
  });

  // ---- enemies
  c.enemy({ name: 'Bandit', tier: 'normal', level: 1, weapon: 'bandit_cleaver', gold: '1d6', aggro: 4, glyph: 'b' });
  c.enemy({ name: 'Bandit Archer', tier: 'minion', level: 1, weapon: 'old_bow', aggro: 5, glyph: 'a' });
  c.enemy({
    name: 'Bandit Leader', tier: 'boss', level: 1, weapon: 'bandit_cleaver', armor: 'padded_coat', glyph: 'B', aggro: 3,
    gold: '3d6', loot: [{ item: 'iron_key' }],
  });
  c.enemy({ name: 'Wolf', tier: 'minion', level: 1, weapon: armory.bite ? 'bite' : undefined, glyph: 'w', color: '#aab7b8', aggro: 0 });

  // ---- objects
  c.object({ name: 'Bed', kind: 'shrine', glyph: '&', text: 'You sleep in the mayor\'s spare bed.', model: M('bed') });
  c.object({ name: 'Warning Sign', kind: 'sign', text: 'KEEP OUT. Bandit territory.', model: M('sign') });
  c.object({ name: 'Campfire', kind: 'shrine', rest: 'short', glyph: '*', color: '#f39c12', text: 'You catch your breath by the dying campfire. (short rest)', model: M('campfire') });
  c.object({ name: 'Strongbox Door', kind: 'door', key: 'iron_key', model: M('iron_door') });
  c.object({ name: 'Bandit Strongbox', kind: 'chest', gold: 25, loot: [{ item: 'healing_potion', qty: 2 }], model: M('chest') });
  c.object({ name: 'Tripwire', kind: 'trap', damage: small ? 1 : '1d6', text: 'You stumble over a tripwire!' });

  // ---- world
  c.map({
    name: 'Riverside',
    intro: 'Riverside. The mayor\'s house is to the north-west. (Walk into people to talk.)',
    rows: [
      'TTTTTTTTTTTTTTTTTTTTTTTT',
      'T,,,,,,,,,,,,,,,,,,,,,,T',
      'T,#####,,,,,,,,,,,,,,,,T',
      'T,#...#,,,,,,,,,TTT,,,,T',
      'T,#...#,,,,,,,,,TTT,,,,T',
      'T,##+##,,,,,,,,,,,,,,,,T',
      'T,,,:,,,,,,,,,,,,,,,,,,T',
      'T,,,::::::::::::::::::::',
      'T,,,,,~~~~=~~~~,,,,,,,,T',
      'T,,,,,~~~~=~~~~,,,,,,,,T',
      'T,,,,,,,,,,,,,,,,,,,,,,T',
      'TTTTTTTTTTTTTTTTTTTTTTTT',
    ],
    placements: [
      { ref: 'rowan', x: 4, y: 7 },
      { ref: 'mayor_edda', x: 3, y: 3 },
      { ref: 'bed', x: 5, y: 4 },
      { ref: 'isolde', x: 11, y: 10 },
    ],
    exits: [{ x: 23, y: 7, to: 'bandit_camp', tx: 1, ty: 5 }],
    encounters: [{ x: 16, y: 8, w: 7, h: 3, chance: 8, enemies: ['wolf', 'wolf'], text: 'Wolves leap out of the grass!' }],
  });
  c.map({
    name: 'Bandit Camp',
    intro: 'Smoke from a campfire. Somewhere ahead, bandits laugh.',
    rows: [
      'XXXXXXXXXXXXXXXXXXXX',
      'X__________X_______X',
      'X__________X_______X',
      'X__________+_______X',
      'X__________X_______X',
      '___________X_______X',
      'X__________XXXX_XXXX',
      'X__________X_______X',
      'X__________X_______X',
      'XXXXXXXXXXXXXXXXXXXX',
    ],
    placements: [
      { ref: 'warning_sign', x: 2, y: 3 },
      { ref: 'campfire', x: 9, y: 4 },
      { ref: 'bandit', x: 7, y: 2 },
      { ref: 'bandit', x: 8, y: 7 },
      { ref: 'tripwire', x: 5, y: 5 },
      { ref: 'bandit_archer', x: 17, y: 4 },
      { ref: 'bandit_leader', x: 15, y: 2 },
      { ref: 'strongbox_door', x: 15, y: 6 },
      { ref: 'bandit_strongbox', x: 16, y: 8 },
    ],
    exits: [{ x: 0, y: 5, to: 'riverside', tx: 22, ty: 7 }],
  });
  return c.project;
}
