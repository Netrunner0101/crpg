/**
 * Funny deaths: on `entity:died` (announced by the eotw ruleset) show a random
 * line from content/death_lines.json matching the cause (ballistic, fire,
 * radiation, embarrassment, bleeding_out, or generic for anything else).
 * Enemies quip before they go 20% of the time: their template's meta.quips,
 * or a generic quip.
 *
 * Event: `eotw:deathline` { entity, cause, line, quip }
 */
export const QUIP_CHANCE = 20;
export const CAUSES = ['ballistic', 'fire', 'radiation', 'embarrassment', 'bleeding_out', 'generic'];

export function plugin(data) {
  const book = data['death_lines.json'] ?? { lines: [], quips: [] };
  return {
    id: 'eotw.deaths',
    install(engine) {
      const pick = (list) => list[Math.floor(engine.rng.next() * list.length)];
      engine.events.on('entity:died', ({ entity, cause }) => {
        const key = CAUSES.includes(cause) ? cause : 'generic';
        const lines = book.lines.filter((l) => l.cause === key);
        const pool = lines.length ? lines : book.lines.filter((l) => l.cause === 'generic');
        let quip = null;
        if (entity.controller !== 'player' && engine.rng.next() * 100 < QUIP_CHANCE) {
          const own = entity.meta?.quips ?? [];
          quip = pick(own.length ? own : book.quips);
          if (quip) engine.log(`${entity.name}: "${quip}"`, 'quip');
        }
        const line = pool.length ? engine.interpolate(pick(pool).text, { self: entity }) : null;
        if (line) engine.log(line, 'death');
        engine.events.emit('eotw:deathline', { entity, cause: key, line, quip });
      });
    },
  };
}
