/**
 * Banter: companions carry 8-10 lines in their template's meta.banter.
 *   formula: randomBanter(target)   a random line (used by the "chat" dialogue nodes)
 * When the party enters a map, an active companion may say one (35%).
 */
export const BANTER_CHANCE = 35;

export function plugin() {
  return {
    id: 'eotw.banter',
    install(engine) {
      const lines = (e) => e?.meta?.banter ?? [];
      const random = (e) => {
        const l = lines(e);
        return l.length ? l[Math.floor(engine.rng.next() * l.length)] : `${e?.name ?? 'They'} has nothing to say.`;
      };
      engine.functions.randomBanter = random;
      engine.events.on('map:enter', () => {
        const talkers = engine.party.filter((p) => p.position && !p.hasTag('dead') && lines(p).length);
        if (!talkers.length || engine.rng.next() * 100 >= BANTER_CHANCE) return;
        const who = talkers[Math.floor(engine.rng.next() * talkers.length)];
        engine.log(random(who), 'banter');
      });
    },
  };
}
