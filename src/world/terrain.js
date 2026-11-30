/**
 * World building data shared by the engine, the renderers and the Creator:
 * custom tile kinds and surface patterns, ready-made tile themes, decor that
 * can be scattered on the ground, and lighting presets.
 *
 * A custom tile (Creator: project.tiles) is plain data:
 *   { id: 'moss', char: 'm', name: 'Moss', kind: 'floor', color: '#4f6b3a', pattern: 'moss', height: 1 }
 * customTileDef() turns it into an engine tile ({ passable, opaque, moveCost, iso }).
 *
 * Maps may also carry:
 *   heights: ['0001', '0012', ...]   one digit per tile (0-9): raised ground and cliffs
 *   decor:   [{ x, y, k: 'flowers' }] small things drawn on the ground (no effect on play)
 *   light:   'night'                  a lighting preset (see LIGHTS)
 */

/** What a tile is, which decides how it plays. */
export const TILE_KINDS = {
  floor: { label: 'Floor (walk on it)', passable: true, style: 'flat' },
  wall: { label: 'Wall (blocks movement and sight)', passable: false, opaque: true, style: 'block' },
  low: { label: 'Low obstacle (blocks movement, not sight)', passable: false, style: 'block' },
  water: { label: 'Shallow water / mud (slow)', passable: true, moveCost: 2, style: 'water' },
  deep: { label: 'Deep water, lava, chasm (cannot cross)', passable: false, style: 'water' },
  tree: { label: 'Tree / tall plant (blocks)', passable: false, opaque: true, style: 'tree' },
  doorway: { label: 'Doorway / arch (walk through)', passable: true, style: 'doorway' },
};

/** Surface patterns, drawn in the isometric view. */
export const TILE_PATTERNS = {
  plain: 'Plain', grass: 'Grass', dirt: 'Dirt', moss: 'Moss', sand: 'Sand', snow: 'Snow', ice: 'Ice',
  stone: 'Cobblestones', flagstone: 'Flagstones', tiles: 'Tiles', planks: 'Wood planks', carpet: 'Carpet',
  cracks: 'Cracked', rock: 'Rough rock', metal: 'Metal plates', bricks: 'Bricks', lava: 'Lava (glows)', toxic: 'Toxic (glows)',
};

/** How high one height level is drawn, in pixels. */
export const LEVEL_H = 12;

/** Characters free for custom tiles (the built-in palette uses # . , : ~ W T + = X _ and space). */
export const FREE_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSUVYZ0123456789!$%&*?<>{}[]|;@^`"\'/\\()-'.split('');

/** Ready-made sets of tiles: add a whole theme to a project in one click. */
export const TILE_THEMES = {
  dungeon: { label: 'Dungeon', tiles: [
    { name: 'Flagstones', kind: 'floor', color: '#6b6258', pattern: 'flagstone' },
    { name: 'Dungeon Wall', kind: 'wall', color: '#5a524a', pattern: 'bricks', height: 1.1 },
    { name: 'Iron Bars', kind: 'low', color: '#4a4f55', pattern: 'metal', height: 0.8 },
    { name: 'Dark Water', kind: 'deep', color: '#1d3040' },
    { name: 'Rubble', kind: 'low', color: '#6b6560', pattern: 'rock', height: 0.3 },
  ] },
  forest: { label: 'Forest', tiles: [
    { name: 'Moss', kind: 'floor', color: '#4f6b3a', pattern: 'moss' },
    { name: 'Dirt Path', kind: 'floor', color: '#7a5a3a', pattern: 'dirt' },
    { name: 'Bush', kind: 'low', color: '#2f5e2a', pattern: 'grass', height: 0.4 },
    { name: 'Pine Tree', kind: 'tree', color: '#1f5e3a' },
    { name: 'Mud', kind: 'water', color: '#5a4a32', pattern: 'dirt' },
  ] },
  wasteland: { label: 'Wasteland', tiles: [
    { name: 'Cracked Earth', kind: 'floor', color: '#8a6a4a', pattern: 'cracks' },
    { name: 'Sand', kind: 'floor', color: '#c2a46a', pattern: 'sand' },
    { name: 'Asphalt', kind: 'floor', color: '#45454a', pattern: 'cracks' },
    { name: 'Rusted Wall', kind: 'wall', color: '#7a4a2a', pattern: 'metal' },
    { name: 'Rubble Pile', kind: 'low', color: '#6b6560', pattern: 'rock', height: 0.35 },
    { name: 'Toxic Pool', kind: 'water', color: '#6a9a2a', pattern: 'toxic' },
  ] },
  city: { label: 'City', tiles: [
    { name: 'Cobblestones', kind: 'floor', color: '#7a7268', pattern: 'stone' },
    { name: 'Brick Wall', kind: 'wall', color: '#8a4a3a', pattern: 'bricks' },
    { name: 'Wood Floor', kind: 'floor', color: '#8b5a2b', pattern: 'planks' },
    { name: 'Tile Floor', kind: 'floor', color: '#b8b0a0', pattern: 'tiles' },
    { name: 'Carpet', kind: 'floor', color: '#7a1f2b', pattern: 'carpet' },
    { name: 'Fence', kind: 'low', color: '#6b4a2b', pattern: 'planks', height: 0.45 },
  ] },
  snow: { label: 'Snow', tiles: [
    { name: 'Snow', kind: 'floor', color: '#dfe6ea', pattern: 'snow' },
    { name: 'Ice', kind: 'floor', color: '#a8c8dc', pattern: 'ice' },
    { name: 'Frozen Rock', kind: 'wall', color: '#7a8a96', pattern: 'rock', height: 1.15 },
    { name: 'Snowy Pine', kind: 'tree', color: '#3f6b5a' },
    { name: 'Frozen Lake', kind: 'deep', color: '#6a9ab8', pattern: 'ice' },
  ] },
  volcanic: { label: 'Volcanic', tiles: [
    { name: 'Basalt', kind: 'floor', color: '#3a3330', pattern: 'rock' },
    { name: 'Ash', kind: 'floor', color: '#5a5552', pattern: 'sand' },
    { name: 'Lava', kind: 'deep', color: '#e0601a', pattern: 'lava' },
    { name: 'Obsidian Wall', kind: 'wall', color: '#1f1a22', pattern: 'rock', height: 1.2 },
  ] },
};

/** Small things scattered on the ground with the decor brush. */
export const DECOR = {
  grass: 'Grass tufts', flowers: 'Flowers', pebbles: 'Pebbles', rocks: 'Rocks', debris: 'Debris', bones: 'Bones',
  mushrooms: 'Mushrooms', leaves: 'Fallen leaves', puddle: 'Puddle', cracks: 'Cracks', stains: 'Stains', candles: 'Candles (glow)',
};

/** Lighting presets: a colored darkness, with light around the party and glowing things. */
export const LIGHTS = {
  day: { label: 'Day (no darkness)', alpha: 0 },
  dusk: { label: 'Dusk', tint: '#3a1e3a', alpha: 0.35, radius: 160 },
  night: { label: 'Night', tint: '#0a0f28', alpha: 0.66, radius: 150 },
  cave: { label: 'Cave (very dark)', tint: '#000000', alpha: 0.8, radius: 125 },
  dungeon: { label: 'Dungeon (torchlight)', tint: '#0b0806', alpha: 0.7, radius: 135, warm: true },
  toxic: { label: 'Toxic haze', tint: '#1c3a10', alpha: 0.45, radius: 150 },
  storm: { label: 'Storm', tint: '#1a2228', alpha: 0.5, radius: 160 },
};

const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c ?? '') ? c : d);

/** A custom tile spec → engine tile definition. */
export function customTileDef(t) {
  const kind = TILE_KINDS[t.kind] ? t.kind : 'floor';
  const k = TILE_KINDS[kind];
  const pattern = TILE_PATTERNS[t.pattern] ? t.pattern : 'plain';
  const height = Math.min(2, Math.max(0.2, Number(t.height) || (kind === 'low' ? 0.45 : 1)));
  const iso = { kind: k.style, pattern };
  if (k.style === 'block') iso.height = height;
  if (k.style === 'water') iso.depth = kind === 'deep' ? 6 : 3;
  const def = {
    name: t.name || t.id, glyph: t.char, color: hex(t.color, '#7a7268'),
    passable: k.passable, iso,
  };
  if (k.opaque) def.opaque = true;
  if (k.moveCost) def.moveCost = k.moveCost;
  if (pattern === 'lava' || pattern === 'toxic') def.glow = true;
  return def;
}

/** Height digit at (x, y) of a `heights` row list (0 when missing). */
export function heightIn(heights, x, y) {
  const ch = heights?.[y]?.[x];
  return ch >= '0' && ch <= '9' ? Number(ch) : 0;
}
