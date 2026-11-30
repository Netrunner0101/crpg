/**
 * Draw a character or creature from a resolved look (see look.js) with
 * canvas shapes only, no image files. Used by the isometric renderer, and
 * small enough to reuse for previews.
 *
 *   drawFigure(ctx, look, x, y, { facing: 1|-1, bob, time, weapon, shield })
 *
 * (x, y) is the point on the ground the figure stands on. Returns the y of
 * the top of the figure, so callers can put a health bar or a name above it.
 */
import { shade } from './iso.js';

const STEEL = '#c9d1d6';
const WOOD = '#6b4a2b';
const GOLD = '#e2b33c';
const GUNMETAL = '#3b3f42';
const RUST = '#8a5a3a';
const SCRAP = '#8c8478';
const BOOT = '#2b2018';

const SCALE = { small: 0.78, humanoid: 1, skeleton: 1, large: 1.32 };
const WIDTH = { slim: 0.84, normal: 1, broad: 1.22 };

export function drawFigure(ctx, look, x, y, opts = {}) {
  const o = { ...opts };
  const f = (o.facing ?? 1) < 0 ? -1 : 1;
  const t = o.time ?? 0;
  let filter = null;
  // animations for previews (and the game, when it asks): idle, walk, attack, hit
  switch (o.anim) {
    case 'idle': y -= (Math.sin(t * 2.4) + 1) * 0.35; break;
    case 'walk': o.bob = Math.sin(t * 12) * 1.6; y -= Math.abs(Math.sin(t * 12)) * 0.8; break;
    case 'attack': {
      const p = Math.min(1, ((t * 1.4) % 1) * 1.7);
      x += f * Math.sin(p * Math.PI) * 5;
      o.swing = -1 + p * 2.2;
      break;
    }
    case 'hit': {
      const p = (t * 1.3) % 1;
      x -= f * Math.sin(p * Math.PI) * 4;
      if (p < 0.35) filter = 'sepia(1) saturate(6) hue-rotate(-45deg) brightness(1.15)';
      break;
    }
    default: break;
  }
  ctx.save();
  if (filter && 'filter' in ctx) ctx.filter = filter;
  let top;
  const h = look.height ?? 1;
  switch (look.body) {
    case 'beast': top = beast(ctx, look, x, y, o, h); break;
    case 'critter': top = beast(ctx, look, x, y, o, 0.62 * h); break;
    case 'insect': case 'blob': {
      ctx.translate(x, y); ctx.scale(h, h); ctx.translate(-x, -y);
      top = look.body === 'insect' ? insect(ctx, look, x, y, o) : blob(ctx, look, x, y, o);
      top = y + (top - y) * h;
      break;
    }
    default: top = humanoid(ctx, look, x, y, o);
  }
  ctx.restore();
  return top;
}

const has = (L, extra) => (L.extras ?? []).includes(extra);
const accentOf = (L) => L.accent ?? shade(L.skin, 0.62);

/** The shadow under a figure: bigger creatures throw bigger shadows. */
export function shadowSize(look) {
  if (look.body === 'large') return [20, 9];
  if (look.body === 'beast') return [19, 8];
  if (look.body === 'critter') return [12, 5.5];
  if (look.body === 'insect') return [14, 6];
  if (look.body === 'small') return [12, 6];
  return [15, 7];
}

// ------------------------------------------------------------ people

function humanoid(ctx, L, x, y, { facing = 1, bob = 0, weapon = 'none', shield = false, back = false, swing = 0 }) {
  const s = (SCALE[L.body] ?? 1) * (L.height ?? 1);
  const w = (L.width ?? WIDTH[L.build] ?? 1) * s;
  const limbs = L.limbs ?? 1;
  const f = facing < 0 ? -1 : 1;
  const bones = L.body === 'skeleton';
  const legTop = y - 12 * s;
  const torsoTop = y - 32 * s;
  const torsoH = 21 * s;
  const tw = 9 * w; // half torso width
  const r = 7 * s * (L.head ?? 1); // head radius
  const hx = x + f * 0.8 * s;
  const hy = torsoTop - r + 1 * s;
  const pants = bones ? L.skin : shade(L.outfit, 0.5);

  const cape = () => {
    ctx.fillStyle = shade(L.trim, back ? 0.9 : 0.8);
    ctx.beginPath();
    ctx.moveTo(x - tw, torsoTop + 2 * s);
    ctx.lineTo(x + tw, torsoTop + 2 * s);
    ctx.lineTo(x + tw + 3 * s, y - 3 * s);
    ctx.lineTo(x - tw - 3 * s, y - 3 * s);
    ctx.closePath(); ctx.fill();
  };
  // wings, tail and cape are behind the body, unless we see the figure from behind
  if (!back) {
    if (has(L, 'wings')) wings(ctx, L, x, torsoTop, tw, s);
    if (has(L, 'tail')) tail(ctx, L, x, legTop, y, tw, s, f);
    if (L.cape) cape();
  }
  // long hair and ponytails hang behind the body
  if (!back && L.hairStyle === 'long' && L.headgear !== 'hood' && L.headgear !== 'helmet') {
    ctx.fillStyle = shade(L.hair, 0.85);
    roundRect(ctx, hx - r - 1, hy - 2 * s, 2 * r + 2, r + 8 * s, 3 * s); ctx.fill();
  }
  if (!back && L.hairStyle === 'ponytail' && L.headgear !== 'hood' && L.headgear !== 'helmet') {
    ctx.fillStyle = shade(L.hair, 0.9);
    ctx.beginPath(); ctx.ellipse(hx - f * (r + 1.5 * s), hy + 2 * s, 2.4 * s, 5 * s, f * 0.3, 0, Math.PI * 2); ctx.fill();
  }

  const gear = new Set(L.gear ?? []);
  // a backpack peeks out behind the body, with a bedroll on top
  if (gear.has('backpack') && !bones && !back) {
    const bx = x - f * tw * 0.55;
    ctx.fillStyle = '#5e4e32';
    roundRect(ctx, bx - 7 * s, torsoTop + 1 * s, 14 * s, 17 * s, 3 * s); ctx.fill();
    ctx.fillStyle = '#8a3324';
    roundRect(ctx, bx - 8 * s, torsoTop - 3 * s, 16 * s, 5 * s, 2.5 * s); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.moveTo(bx - 3 * s, torsoTop - 3 * s); ctx.lineTo(bx - 3 * s, torsoTop + 2 * s); ctx.stroke();
  }

  // legs and boots
  const legW = (bones ? 2.4 * s : 5 * w) * limbs;
  const gap = bones ? 3 * s : 1 * s;
  ctx.fillStyle = pants;
  ctx.fillRect(x - gap - legW, legTop + bob, legW, 12 * s - bob);
  ctx.fillRect(x + gap, legTop - bob, legW, 12 * s + bob);
  if (!bones) {
    ctx.fillStyle = BOOT;
    ctx.fillRect(x - gap - legW - 0.5, y - 3.5 * s, legW + 1, 3.5 * s);
    ctx.fillRect(x + gap - 0.5, y - 3.5 * s, legW + 1, 3.5 * s);
  }

  // torso
  if (bones) {
    ctx.fillStyle = 'rgba(20,16,14,0.55)';
    roundRect(ctx, x - tw * 0.8, torsoTop, tw * 1.6, torsoH, 5 * s); ctx.fill();
    ctx.strokeStyle = L.skin; ctx.lineWidth = 1.6 * s;
    ctx.beginPath(); ctx.moveTo(x, torsoTop + 1); ctx.lineTo(x, legTop); ctx.stroke(); // spine
    for (let i = 0; i < 4; i++) {
      const ry = torsoTop + 4 * s + i * 3.6 * s;
      ctx.beginPath(); ctx.ellipse(x, ry, tw * (0.75 - i * 0.08), 1.6 * s, 0, 0, Math.PI); ctx.stroke();
    }
    ctx.beginPath(); ctx.ellipse(x, legTop + 1, tw * 0.6, 2 * s, 0, 0, Math.PI * 2); ctx.stroke(); // hips
    ctx.lineWidth = 1;
  } else {
    ctx.fillStyle = shade(L.outfit, 0.82);
    roundRect(ctx, x - tw, torsoTop, tw * 2, torsoH, 6 * s); ctx.fill();
    // light from the upper left
    ctx.fillStyle = shade(L.outfit, 1.08);
    roundRect(ctx, x - tw, torsoTop, tw, torsoH, 6 * s); ctx.fill();
    // collar and belt
    ctx.fillStyle = L.trim;
    ctx.fillRect(x - tw + 1, torsoTop + torsoH - 6 * s, tw * 2 - 2, 2.6 * s);
    ctx.beginPath(); ctx.moveTo(x - 4 * s, torsoTop + 0.5); ctx.lineTo(x, torsoTop + 5 * s); ctx.lineTo(x + 4 * s, torsoTop + 0.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = GOLD;
    ctx.fillRect(x - 1.5 * s, torsoTop + torsoH - 6 * s, 3 * s, 2.6 * s);
    if (L.grime) grime(ctx, L, x, torsoTop, torsoH, tw, s);
    if (gear.has('vest')) {
      ctx.fillStyle = shade(L.outfit, 0.55);
      roundRect(ctx, x - tw + 1.5 * s, torsoTop + 2 * s, tw * 2 - 3 * s, torsoH - 8 * s, 3 * s); ctx.fill();
      ctx.fillStyle = shade(L.outfit, 0.72);
      for (const d of [-1, 1]) roundRect(ctx, x + d * tw * 0.45 - 3 * s, torsoTop + 7 * s, 6 * s, 5 * s, 1 * s), ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.moveTo(x, torsoTop + 2 * s); ctx.lineTo(x, torsoTop + torsoH - 6 * s); ctx.stroke();
    }
    if (gear.has('bandolier')) {
      ctx.strokeStyle = '#5a3d22'; ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.moveTo(x - tw + 1, torsoTop + 2 * s); ctx.lineTo(x + tw - 1, torsoTop + torsoH - 6 * s); ctx.stroke(); ctx.lineWidth = 1;
      ctx.fillStyle = GOLD;
      for (let i = 1; i <= 4; i++) {
        const t = i / 5;
        ctx.fillRect(x - tw + 1 + t * (tw * 2 - 2) - 0.8 * s, torsoTop + 2 * s + t * (torsoH - 8 * s) - 2.4 * s, 1.6 * s, 3.2 * s);
      }
    }
  }

  // arms: the far arm, then the near arm with the weapon hand
  const armW = (bones ? 2.2 * s : 4.2 * w) * limbs;
  const armTop = torsoTop + 2 * s;
  const armH = 15 * s;
  const backX = x - f * (tw + armW * 0.3);
  const frontX = x + f * (tw + armW * 0.3);
  const sleeve = bones ? L.skin : shade(L.outfit, 0.7);
  ctx.fillStyle = sleeve;
  roundRect(ctx, backX - armW / 2, armTop, armW, armH, armW / 2); ctx.fill();
  ctx.fillStyle = L.skin;
  ctx.beginPath(); ctx.arc(backX, armTop + armH, 2.4 * s, 0, Math.PI * 2); ctx.fill();
  if (shield) {
    ctx.fillStyle = shade(L.trim, 1.3);
    ctx.beginPath(); ctx.ellipse(backX - f * 1.5 * s, armTop + armH * 0.6, 5.5 * s, 8 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = STEEL; ctx.lineWidth = 1.5 * s; ctx.stroke(); ctx.lineWidth = 1;
    ctx.fillStyle = STEEL; ctx.beginPath(); ctx.arc(backX - f * 1.5 * s, armTop + armH * 0.6, 1.6 * s, 0, Math.PI * 2); ctx.fill();
  }
  const handX = frontX; const handY = armTop + armH;
  if (weapon !== 'bow') {
    ctx.save();
    if (swing) { ctx.translate(handX, handY); ctx.rotate(f * swing); ctx.translate(-handX, -handY); }
    held(ctx, weapon, handX, handY, s, f);
    ctx.restore();
  }
  ctx.fillStyle = sleeve;
  roundRect(ctx, frontX - armW / 2, armTop, armW, armH, armW / 2); ctx.fill();
  ctx.fillStyle = L.skin;
  ctx.beginPath(); ctx.arc(handX, handY, 2.4 * s, 0, Math.PI * 2); ctx.fill();
  if (weapon === 'bow') bow(ctx, handX + f * 5 * s, handY - 2 * s, s, f);
  // scrap-metal shoulder pads over both arms
  if (gear.has('pads')) {
    for (const ax of [backX, frontX]) {
      ctx.fillStyle = shade(SCRAP, ax === frontX ? 1 : 0.8);
      ctx.beginPath(); ctx.ellipse(ax, armTop + 1.5 * s, armW * 0.95 + 1.5 * s, 4 * s, 0, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = RUST;
      ctx.fillRect(ax - armW * 0.9, armTop + 0.5 * s, armW * 0.7, 1.6 * s);
      ctx.fillStyle = '#2b2018';
      ctx.beginPath(); ctx.arc(ax + armW * 0.4, armTop - 0.5 * s, 0.8 * s, 0, Math.PI * 2); ctx.fill();
      // spikes for the meanest raiders
      if (L.hairStyle === 'mohawk') {
        ctx.fillStyle = '#d0ccc4';
        ctx.beginPath(); ctx.moveTo(ax - 1.5 * s, armTop - 1.5 * s); ctx.lineTo(ax, armTop - 6 * s); ctx.lineTo(ax + 1.5 * s, armTop - 1.5 * s); ctx.fill();
      }
    }
  }

  if (has(L, 'spikes')) {
    ctx.fillStyle = '#e8dcc0';
    for (const ax of [backX, frontX]) {
      for (const d of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(ax + d * 2.2 * s - 1.6 * s, armTop + 1 * s); ctx.lineTo(ax + d * 2.2 * s, armTop - 6 * s); ctx.lineTo(ax + d * 2.2 * s + 1.6 * s, armTop + 1 * s); ctx.fill();
      }
    }
  }
  // seen from behind: the backpack, then the long hair, wings, tail and cape cover the body
  if (back) {
    if (gear.has('backpack') && !bones) {
      ctx.fillStyle = '#5e4e32'; roundRect(ctx, x - 8 * s, torsoTop + 2 * s, 16 * s, 17 * s, 3 * s); ctx.fill();
      ctx.fillStyle = '#8a3324'; roundRect(ctx, x - 9 * s, torsoTop - 2 * s, 18 * s, 5 * s, 2.5 * s); ctx.fill();
    }
    if (L.cape) cape();
    if (has(L, 'tail')) tail(ctx, L, x, legTop, y, tw, s, f);
    if (has(L, 'wings')) wings(ctx, L, x, torsoTop, tw, s);
    if ((L.hairStyle === 'long' || L.hairStyle === 'ponytail') && !['hood', 'helmet'].includes(L.headgear)) {
      ctx.fillStyle = shade(L.hair, 0.9);
      roundRect(ctx, hx - r * (L.hairStyle === 'long' ? 1 : 0.4), hy, r * (L.hairStyle === 'long' ? 2 : 0.8), r + 9 * s, 3 * s); ctx.fill();
    }
  }

  // head
  let top = hy - r;
  if (L.headgear === 'hood') {
    ctx.fillStyle = shade(L.trim === BOOT || L.trim === '#2b2018' ? L.outfit : L.trim, 0.75);
    ctx.beginPath(); ctx.arc(hx, hy - 0.5, r + 2.6 * s, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(hx - r - 2 * s, hy + 2 * s); ctx.lineTo(hx, hy + r + 5 * s); ctx.lineTo(hx + r + 2 * s, hy + 2 * s); ctx.fill();
    top = hy - r - 2.6 * s;
  }
  if (L.ears === 'pointy' && L.headgear !== 'hood' && L.headgear !== 'helmet') {
    ctx.fillStyle = shade(L.skin, 0.92);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(hx + side * (r - 1), hy - 1.5 * s);
      ctx.lineTo(hx + side * (r + 6 * s), hy - 5 * s);
      ctx.lineTo(hx + side * (r - 1), hy + 2 * s);
      ctx.closePath(); ctx.fill();
    }
  }
  if (back) {
    // the back of the head: skin, covered by hair or a hood
    ctx.fillStyle = L.headgear === 'hood' ? shade(L.trim === BOOT || L.trim === '#2b2018' ? L.outfit : L.trim, 0.75) : L.skin;
    ctx.beginPath(); ctx.arc(hx, hy, r, 0, Math.PI * 2); ctx.fill();
    if (['short', 'long', 'ponytail', 'spiky'].includes(L.hairStyle) && !['hood', 'helmet', 'beanie'].includes(L.headgear)) {
      ctx.fillStyle = L.hair;
      ctx.beginPath(); ctx.arc(hx, hy - 0.3 * s, r + 0.6 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = shade(L.hair, 1.3);
      ctx.beginPath(); ctx.ellipse(hx - 2 * s, hy - r * 0.5, 2.6 * s, 1.2 * s, -0.3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.arc(hx, hy, r, 0, Math.PI * 2); ctx.stroke();
    if (L.hairStyle === 'spiky' || L.hairStyle === 'mohawk') top = hair(ctx, L, hx, hy, r, s, f) ?? top;
    if (has(L, 'horns') && L.headgear !== 'horns') top = Math.min(top, headgear(ctx, { ...L, headgear: 'horns' }, hx, hy, r, s, f) ?? top);
    if (['gasmask', 'goggles', 'facewrap'].includes(L.headgear)) {
      ctx.strokeStyle = '#2b2018'; ctx.lineWidth = 1.6 * s;
      ctx.beginPath(); ctx.moveTo(hx - r, hy - 2 * s); ctx.lineTo(hx + r, hy - 2 * s); ctx.stroke(); ctx.lineWidth = 1;
      return top;
    }
    return headgear(ctx, L, hx, hy, r, s, f) ?? top;
  }
  const faceR = L.headgear === 'hood' ? r * 0.86 : r;
  ctx.fillStyle = L.skin;
  ctx.beginPath(); ctx.arc(hx + (L.headgear === 'hood' ? f * 0.8 * s : 0), hy, faceR, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(L.skin, 0.86);
  ctx.beginPath(); ctx.arc(hx, hy, faceR, Math.PI * 0.15, Math.PI * 0.85); ctx.fill(); // chin shadow
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(hx, hy, faceR, 0, Math.PI * 2); ctx.stroke();

  // eyes look the way the figure faces
  const ex = hx + f * 2.2 * s;
  if (bones) {
    ctx.fillStyle = '#1a1412';
    for (const d of [-2.6, 2.6]) { ctx.beginPath(); ctx.arc(ex + d * s, hy - 0.5 * s, 1.9 * s, 0, Math.PI * 2); ctx.fill(); }
    if (has(L, 'glow')) { ctx.shadowColor = L.eyes; ctx.shadowBlur = 6 * s; }
    ctx.fillStyle = L.eyes;
    for (const d of [-2.6, 2.6]) { ctx.beginPath(); ctx.arc(ex + d * s, hy - 0.5 * s, 0.9 * s, 0, Math.PI * 2); ctx.fill(); }
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#1a1412';
    ctx.beginPath(); ctx.moveTo(hx - 2.5 * s, hy + 4 * s); ctx.lineTo(hx + 2.5 * s, hy + 4 * s); ctx.stroke();
  } else {
    if (has(L, 'glow')) { ctx.shadowColor = L.eyes; ctx.shadowBlur = 6 * s; }
    ctx.fillStyle = L.eyes;
    for (const d of [-2.4, 2.4]) { ctx.beginPath(); ctx.arc(ex + d * s, hy - 0.4 * s, 1.05 * s, 0, Math.PI * 2); ctx.fill(); }
    ctx.shadowBlur = 0;
  }
  if (has(L, 'tusks')) {
    ctx.fillStyle = '#f0e8d0';
    for (const d of [-2.6, 2.6]) {
      ctx.beginPath(); ctx.moveTo(hx + f * 1.5 * s + d * s - 1 * s, hy + 4.5 * s); ctx.lineTo(hx + f * 1.5 * s + d * s, hy + 1.5 * s); ctx.lineTo(hx + f * 1.5 * s + d * s + 1 * s, hy + 4.5 * s); ctx.fill();
    }
  }
  if (L.grime && !bones) {
    ctx.fillStyle = 'rgba(60,40,20,0.35)';
    ctx.beginPath(); ctx.ellipse(hx - f * 3 * s, hy + 2.5 * s, 2.4 * s, 1.4 * s, 0.4, 0, Math.PI * 2); ctx.fill();
  }
  if (L.beard) {
    ctx.fillStyle = L.hair;
    ctx.beginPath(); ctx.moveTo(hx - r + 0.5, hy + 1 * s); ctx.quadraticCurveTo(hx, hy + r + 7 * s, hx + r - 0.5, hy + 1 * s);
    ctx.quadraticCurveTo(hx, hy + 4 * s, hx - r + 0.5, hy + 1 * s); ctx.fill();
  }

  // hair on top
  if (!['hood', 'helmet', 'beanie'].includes(L.headgear)) top = hair(ctx, L, hx, hy, r, s, f) ?? top;
  if (has(L, 'horns') && L.headgear !== 'horns') top = Math.min(top, headgear(ctx, { ...L, headgear: 'horns' }, hx, hy, r, s, f) ?? top);
  top = headgear(ctx, L, hx, hy, r, s, f) ?? top;
  return top;
}

/** Bat-like wings from the shoulders. */
function wings(ctx, L, x, torsoTop, tw, s) {
  const c = accentOf(L);
  for (const side of [-1, 1]) {
    const bx = x + side * tw * 0.3;
    const by = torsoTop + 4 * s;
    ctx.fillStyle = shade(c, side < 0 ? 0.8 : 1);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(x + side * (tw + 12 * s), torsoTop - 18 * s, x + side * (tw + 24 * s), torsoTop - 10 * s);
    ctx.lineTo(x + side * (tw + 19 * s), torsoTop + 4 * s);
    ctx.lineTo(x + side * (tw + 13 * s), torsoTop);
    ctx.lineTo(x + side * (tw + 9 * s), torsoTop + 10 * s);
    ctx.lineTo(x + side * (tw + 3 * s), torsoTop + 5 * s);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = shade(c, 0.6); ctx.lineWidth = 1.2 * s;
    ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(x + side * (tw + 13 * s), torsoTop); ctx.stroke();
    ctx.lineWidth = 1;
  }
}

/** A long tail from the hips, curling up behind. */
function tail(ctx, L, x, legTop, y, tw, s, f) {
  ctx.strokeStyle = accentOf(L); ctx.lineCap = 'round';
  ctx.lineWidth = 3.5 * s;
  ctx.beginPath(); ctx.moveTo(x - f * tw * 0.4, legTop + 1 * s);
  ctx.quadraticCurveTo(x - f * (tw + 14 * s), y + 1 * s, x - f * (tw + 16 * s), legTop - 10 * s);
  ctx.stroke();
  ctx.fillStyle = accentOf(L);
  const tx = x - f * (tw + 16 * s); const ty = legTop - 10 * s;
  ctx.beginPath(); ctx.moveTo(tx - 3 * s, ty + 1 * s); ctx.lineTo(tx - f * 1 * s, ty - 5 * s); ctx.lineTo(tx + 3 * s, ty + 1 * s); ctx.fill();
  ctx.lineCap = 'butt'; ctx.lineWidth = 1;
}

function hair(ctx, L, hx, hy, r, s, f) {
  const c = L.hair;
  switch (L.hairStyle) {
    case 'short': case 'long': case 'ponytail':
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(hx, hy - 0.5 * s, r + 0.8 * s, Math.PI * 1.02, Math.PI * 1.98); ctx.closePath(); ctx.fill();
      // a fringe swept toward the facing side
      ctx.beginPath(); ctx.moveTo(hx - f * r, hy - 1 * s); ctx.quadraticCurveTo(hx, hy - r * 0.2, hx + f * (r + 0.5), hy - 3 * s);
      ctx.lineTo(hx + f * r * 0.6, hy - r); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(c, 1.35);
      ctx.beginPath(); ctx.ellipse(hx - 2 * s, hy - r + 1.2 * s, 2.4 * s, 0.9 * s, -0.3, 0, Math.PI * 2); ctx.fill();
      return hy - r - 0.8 * s;
    case 'spiky':
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(hx, hy - 0.5 * s, r + 0.6 * s, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        const bx = hx + i * 2.8 * s;
        ctx.moveTo(bx - 2.2 * s, hy - r + 2 * s); ctx.lineTo(bx + f * 1.5 * s, hy - r - 5 * s + Math.abs(i) * 1.4 * s); ctx.lineTo(bx + 2.2 * s, hy - r + 2 * s);
      }
      ctx.fill();
      return hy - r - 5 * s;
    case 'mohawk':
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.ellipse(hx, hy - r - 1 * s, 1.8 * s, 5 * s, 0, 0, Math.PI * 2); ctx.fill();
      return hy - r - 6 * s;
    default:
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.ellipse(hx - 2 * s, hy - r + 2 * s, 2.2 * s, 1.2 * s, -0.4, 0, Math.PI * 2); ctx.fill();
      return null;
  }
}

function headgear(ctx, L, hx, hy, r, s, f) {
  switch (L.headgear) {
    case 'helmet': {
      ctx.fillStyle = shade(STEEL, 0.85);
      ctx.beginPath(); ctx.arc(hx, hy - 0.5 * s, r + 1.6 * s, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = STEEL;
      ctx.beginPath(); ctx.arc(hx, hy - 0.5 * s, r + 1.6 * s, Math.PI, Math.PI * 1.45); ctx.lineTo(hx, hy - 0.5 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(STEEL, 0.6);
      ctx.fillRect(hx - r - 2 * s, hy - 1 * s, 2 * r + 4 * s, 2 * s); // brim
      ctx.fillRect(hx + f * 2.2 * s - 0.8 * s, hy - 1 * s, 1.6 * s, 4 * s); // nose guard
      ctx.fillStyle = L.trim;
      ctx.beginPath(); ctx.ellipse(hx - f * 1 * s, hy - r - 3 * s, 1.6 * s, 3.2 * s, -f * 0.4, 0, Math.PI * 2); ctx.fill(); // plume
      return hy - r - 6 * s;
    }
    case 'crown': {
      ctx.fillStyle = GOLD;
      const by = hy - r + 1.5 * s; const w = r * 0.9;
      ctx.beginPath(); ctx.moveTo(hx - w, by);
      for (let i = 0; i <= 4; i++) { ctx.lineTo(hx - w + (i * w) / 2, by - (i % 2 ? 2 * s : 6 * s)); }
      ctx.lineTo(hx + w, by); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e74c3c'; ctx.beginPath(); ctx.arc(hx, by - 1.6 * s, 1.1 * s, 0, Math.PI * 2); ctx.fill();
      return by - 6 * s;
    }
    case 'horns': {
      ctx.fillStyle = '#e8dcc0'; ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(hx + side * (r - 2 * s), hy - r + 2.5 * s);
        ctx.quadraticCurveTo(hx + side * (r + 5 * s), hy - r - 1 * s, hx + side * (r + 3 * s), hy - r - 8 * s);
        ctx.quadraticCurveTo(hx + side * (r + 1 * s), hy - r - 1 * s, hx + side * (r - 5 * s), hy - r + 1 * s);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      return hy - r - 8 * s;
    }
    case 'hat': {
      const c = shade(L.outfit, 0.8);
      ctx.fillStyle = shade(c, 0.8);
      ctx.beginPath(); ctx.ellipse(hx, hy - r + 2 * s, r + 6 * s, 2.6 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.moveTo(hx - r + 0.5, hy - r + 2 * s); ctx.lineTo(hx - f * 3 * s, hy - r - 14 * s); ctx.lineTo(hx + r - 0.5, hy - r + 2 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = L.trim; ctx.fillRect(hx - r + 1, hy - r - 0.2 * s, 2 * r - 2, 2 * s);
      return hy - r - 14 * s;
    }
    case 'bandana': {
      ctx.fillStyle = L.trim;
      ctx.beginPath(); ctx.arc(hx, hy - 0.5 * s, r + 0.6 * s, Math.PI * 1.05, Math.PI * 1.95); ctx.lineTo(hx + r, hy - 2 * s); ctx.lineTo(hx - r, hy - 2 * s); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(hx - f * r, hy - 3 * s); ctx.lineTo(hx - f * (r + 5 * s), hy); ctx.lineTo(hx - f * (r + 3 * s), hy - 4.5 * s); ctx.closePath(); ctx.fill();
      return hy - r - 1 * s;
    }
    case 'gasmask': {
      ctx.fillStyle = '#3a3d38';
      ctx.beginPath(); ctx.arc(hx, hy + 0.5 * s, r + 0.4 * s, Math.PI * 1.1, Math.PI * 1.9, true); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#26282a'; ctx.lineWidth = 1.4 * s;
      ctx.beginPath(); ctx.moveTo(hx - r, hy - 2 * s); ctx.lineTo(hx + r, hy - 2 * s); ctx.stroke(); ctx.lineWidth = 1; // strap
      const ex = hx + f * 2.2 * s;
      for (const d of [-2.8, 2.8]) {
        ctx.fillStyle = '#1e2022'; ctx.beginPath(); ctx.arc(ex + d * s, hy - 0.5 * s, 2.5 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#9fc4b8'; ctx.beginPath(); ctx.arc(ex + d * s, hy - 0.5 * s, 1.6 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(ex + d * s - 0.5 * s, hy - 1.1 * s, 0.5 * s, 0, Math.PI * 2); ctx.fill();
      }
      // the filter can, pointing the way we look
      ctx.fillStyle = '#55595c';
      ctx.beginPath(); ctx.ellipse(hx + f * 3 * s, hy + 5 * s, 2.8 * s, 2.4 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2b2d2f';
      ctx.beginPath(); ctx.ellipse(hx + f * 3.6 * s, hy + 5.2 * s, 1.5 * s, 1.3 * s, 0, 0, Math.PI * 2); ctx.fill();
      return null;
    }
    case 'goggles': {
      ctx.strokeStyle = '#2b2018'; ctx.lineWidth = 1.6 * s;
      ctx.beginPath(); ctx.moveTo(hx - r, hy - 2.6 * s); ctx.lineTo(hx + r, hy - 2.6 * s); ctx.stroke(); ctx.lineWidth = 1;
      const ex = hx + f * 2.2 * s;
      for (const d of [-2.7, 2.7]) {
        ctx.fillStyle = '#5a4a32'; ctx.beginPath(); ctx.arc(ex + d * s, hy - 2.6 * s, 2.5 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e0a040'; ctx.beginPath(); ctx.arc(ex + d * s, hy - 2.6 * s, 1.6 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.arc(ex + d * s - 0.5 * s, hy - 3.2 * s, 0.5 * s, 0, Math.PI * 2); ctx.fill();
      }
      return null;
    }
    case 'beanie': {
      const c = L.trim === '#2b2018' ? '#7a2e1e' : L.trim;
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(hx, hy - 1 * s, r + 0.9 * s, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(c, 0.75);
      ctx.fillRect(hx - r - 1 * s, hy - 2.5 * s, 2 * r + 2 * s, 2.6 * s);
      ctx.strokeStyle = 'rgba(0,0,0,0.2)';
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(hx + i * 2.4 * s, hy - 2.5 * s); ctx.lineTo(hx + i * 2 * s, hy - r); ctx.stroke(); }
      return hy - r - 2 * s;
    }
    case 'facewrap': {
      const c = L.trim === '#2b2018' ? '#a08a64' : L.trim;
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.moveTo(hx - r, hy + 0.5 * s); ctx.lineTo(hx + r, hy + 0.5 * s);
      ctx.quadraticCurveTo(hx + r, hy + r + 1 * s, hx, hy + r + 1.5 * s); ctx.quadraticCurveTo(hx - r, hy + r + 1 * s, hx - r, hy + 0.5 * s); ctx.fill();
      ctx.beginPath(); ctx.moveTo(hx - f * r, hy + 1 * s); ctx.lineTo(hx - f * (r + 5 * s), hy + 6 * s); ctx.lineTo(hx - f * (r + 1 * s), hy + 5 * s); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.moveTo(hx - r + 1, hy + 3.5 * s); ctx.lineTo(hx + r - 1, hy + 3.5 * s); ctx.stroke();
      return null;
    }
    default: return null;
  }
}

/** Dirt, a patch and a torn hem: clothes that have seen the end of the world. */
function grime(ctx, L, x, top, h, tw, s) {
  ctx.fillStyle = 'rgba(60,40,20,0.28)';
  for (const [dx, dy, rr] of [[-0.5, 0.35, 2.6], [0.45, 0.6, 2], [0.1, 0.15, 1.5]]) {
    ctx.beginPath(); ctx.ellipse(x + dx * tw, top + dy * h, rr * s, rr * 0.7 * s, 0.5, 0, Math.PI * 2); ctx.fill();
  }
  // a patch with stitches
  const px = x + tw * 0.25; const py = top + h * 0.22;
  ctx.fillStyle = shade(L.outfit, 1.35);
  ctx.fillRect(px, py, 4.5 * s, 4 * s);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.setLineDash([1, 1]); ctx.strokeRect(px, py, 4.5 * s, 4 * s); ctx.setLineDash([]);
  // ragged hem
  ctx.fillStyle = shade(L.outfit, 0.7);
  ctx.beginPath(); ctx.moveTo(x - tw + 1, top + h - 2);
  for (let i = 0; i <= 6; i++) ctx.lineTo(x - tw + 1 + (i * (tw * 2 - 2)) / 6, top + h - 2 + (i % 2 ? 3.5 * s : 0));
  ctx.lineTo(x + tw - 1, top + h - 2); ctx.closePath(); ctx.fill();
}

// ------------------------------------------------------------ weapons

function held(ctx, weapon, x, y, s, f) {
  ctx.lineCap = 'round';
  switch (weapon) {
    case 'sword': case 'dagger': {
      const len = (weapon === 'sword' ? 20 : 10) * s;
      const tx = x + f * len * 0.35; const ty = y - len;
      ctx.strokeStyle = shade(STEEL, 0.7); ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.moveTo(x, y - 2 * s); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.strokeStyle = STEEL; ctx.lineWidth = 1.4 * s;
      ctx.beginPath(); ctx.moveTo(x, y - 2 * s); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.strokeStyle = GOLD; ctx.lineWidth = 2 * s;
      ctx.beginPath(); ctx.moveTo(x - 3.5 * s, y - 1 * s); ctx.lineTo(x + 3.5 * s, y - 3 * s); ctx.stroke();
      break;
    }
    case 'axe': case 'hammer': {
      const tx = x + f * 5 * s; const ty = y - 19 * s;
      ctx.strokeStyle = WOOD; ctx.lineWidth = 2.2 * s;
      ctx.beginPath(); ctx.moveTo(x - f * 1 * s, y + 3 * s); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.fillStyle = STEEL;
      if (weapon === 'axe') {
        ctx.beginPath(); ctx.moveTo(tx, ty + 1 * s); ctx.quadraticCurveTo(tx + f * 10 * s, ty - 2 * s, tx + f * 8 * s, ty + 8 * s); ctx.lineTo(tx - f * 0.5 * s, ty + 5 * s); ctx.closePath(); ctx.fill();
      } else {
        ctx.save(); ctx.translate(tx, ty); ctx.rotate(f * 0.26);
        ctx.fillRect(-5 * s, -3 * s, 10 * s, 6 * s);
        ctx.fillStyle = shade(STEEL, 0.7); ctx.fillRect(-5 * s, 1 * s, 10 * s, 2 * s);
        ctx.restore();
      }
      break;
    }
    case 'pistol': {
      ctx.save(); ctx.translate(x, y - 1 * s); ctx.scale(f, 1);
      ctx.fillStyle = GUNMETAL;
      ctx.fillRect(-1 * s, -3.5 * s, 9 * s, 2.6 * s); // slide and barrel
      ctx.fillRect(-1 * s, -1.5 * s, 2.6 * s, 4.5 * s); // grip
      ctx.fillStyle = '#6b6f72'; ctx.fillRect(0, -3.5 * s, 7 * s, 0.8 * s);
      ctx.restore();
      break;
    }
    case 'rifle': {
      // held across the body, muzzle up and forward
      ctx.save(); ctx.translate(x, y - 2 * s); ctx.scale(f, 1); ctx.rotate(-0.55);
      ctx.fillStyle = WOOD;
      ctx.beginPath(); ctx.moveTo(-9 * s, -1.5 * s); ctx.lineTo(-1 * s, -1.8 * s); ctx.lineTo(-1 * s, 2.2 * s); ctx.lineTo(-9 * s, 3.2 * s); ctx.closePath(); ctx.fill(); // stock
      ctx.fillStyle = GUNMETAL;
      ctx.fillRect(-1 * s, -1.8 * s, 9 * s, 3.4 * s); // receiver
      ctx.fillRect(2 * s, 1.4 * s, 2 * s, 3.5 * s); // magazine
      ctx.fillRect(8 * s, -1.2 * s, 11 * s, 1.6 * s); // barrel
      ctx.fillStyle = WOOD; ctx.fillRect(8 * s, 0.2 * s, 6 * s, 1.6 * s); // handguard
      ctx.restore();
      break;
    }
    case 'pipe': {
      const tx = x + f * 6 * s; const ty = y - 18 * s;
      ctx.strokeStyle = RUST; ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.moveTo(x - f * 1 * s, y + 3 * s); ctx.lineTo(tx, ty); ctx.stroke();
      ctx.strokeStyle = shade(RUST, 1.3); ctx.lineWidth = 1 * s;
      ctx.beginPath(); ctx.moveTo(x - f * 0.5 * s, y + 2 * s); ctx.lineTo(tx - 0.6 * s, ty + 0.5 * s); ctx.stroke();
      ctx.fillStyle = SCRAP; // a fitting on the end
      ctx.save(); ctx.translate(tx, ty); ctx.rotate(f * 0.32); ctx.fillRect(-2.6 * s, -2 * s, 5.2 * s, 4 * s); ctx.restore();
      break;
    }
    case 'staff': {
      ctx.strokeStyle = WOOD; ctx.lineWidth = 2.4 * s;
      ctx.beginPath(); ctx.moveTo(x, y + 9 * s); ctx.lineTo(x + f * 1 * s, y - 30 * s); ctx.stroke();
      ctx.fillStyle = 'rgba(133,193,233,0.35)';
      ctx.beginPath(); ctx.arc(x + f * 1 * s, y - 32 * s, 5.5 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#85c1e9';
      ctx.beginPath(); ctx.arc(x + f * 1 * s, y - 32 * s, 2.8 * s, 0, Math.PI * 2); ctx.fill();
      break;
    }
    default: break;
  }
  ctx.lineWidth = 1; ctx.lineCap = 'butt';
}

function bow(ctx, x, y, s, f) {
  ctx.strokeStyle = WOOD; ctx.lineWidth = 2 * s; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x - f * 4 * s, y - 4 * s, 12 * s, -Math.PI / 2.6, Math.PI / 2.6, f < 0); ctx.stroke();
  ctx.strokeStyle = 'rgba(232,220,200,0.7)'; ctx.lineWidth = 0.8;
  const a = Math.PI / 2.6; const cx = x - f * 4 * s; const cy = y - 4 * s; const R = 12 * s;
  ctx.beginPath(); ctx.moveTo(cx + f * R * Math.cos(a), cy - R * Math.sin(a)); ctx.lineTo(cx + f * R * Math.cos(a), cy + R * Math.sin(a)); ctx.stroke();
  ctx.lineWidth = 1; ctx.lineCap = 'butt';
}

// ------------------------------------------------------------ animals

function beast(ctx, L, x, y, { facing = 1, bob = 0 }, k) {
  const f = facing < 0 ? -1 : 1;
  const fur = L.skin;
  const by = y - 13 * k; // body centre
  const rx = 14 * k * (L.width ?? 1); const ry = 7 * k;
  const critter = k < 1;

  // tail
  ctx.strokeStyle = shade(fur, 0.8); ctx.lineCap = 'round';
  ctx.lineWidth = (critter ? 1.6 : 3.5) * k;
  ctx.beginPath(); ctx.moveTo(x - f * rx * 0.9, by - 1);
  if (critter) ctx.quadraticCurveTo(x - f * (rx + 10 * k), by + 10 * k, x - f * (rx + 18 * k), by + 2 * k);
  else ctx.quadraticCurveTo(x - f * (rx + 8 * k), by - 4 * k, x - f * (rx + 7 * k), by - 12 * k);
  ctx.stroke(); ctx.lineCap = 'butt'; ctx.lineWidth = 1;

  // legs: far pair darker, then near pair
  const legH = (critter ? 9 : 12) * k;
  const lw = 3.6 * k;
  const step = bob * 1.2;
  ctx.fillStyle = shade(fur, 0.55);
  ctx.fillRect(x - f * 9 * k - lw / 2 + 2 * k, by + step, lw, legH - step + 1);
  ctx.fillRect(x + f * 8 * k - lw / 2 + 2 * k, by - step, lw, legH + step + 1);
  ctx.fillStyle = shade(fur, 0.75);
  ctx.fillRect(x - f * 9 * k - lw / 2, by - step, lw, legH + step + 1);
  ctx.fillRect(x + f * 8 * k - lw / 2, by + step, lw, legH - step + 1);

  // body with a lighter belly and a lit back
  ctx.fillStyle = fur;
  ctx.beginPath(); ctx.ellipse(x, by, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(fur, 1.3);
  ctx.beginPath(); ctx.ellipse(x, by + ry * 0.45, rx * 0.7, ry * 0.45, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(fur, 0.8);
  ctx.beginPath(); ctx.ellipse(x - f * 1, by - ry * 0.5, rx * 0.75, ry * 0.35, 0, 0, Math.PI * 2); ctx.fill();
  if (L.trim && L.trim !== '#2b2018' && L.custom && !(L.extras ?? []).length) { // a collar or harness when chosen
    ctx.fillStyle = L.trim; ctx.fillRect(x + f * rx * 0.55 - 1.5 * k, by - ry, 3 * k, ry * 1.6);
  }
  if (has(L, 'spikes')) {
    ctx.fillStyle = '#e8dcc0';
    for (let i = -2; i <= 2; i++) {
      const sx = x + i * rx * 0.3; const sy = by - ry * Math.sqrt(Math.max(0, 1 - (i * 0.3) ** 2)) + 1;
      ctx.beginPath(); ctx.moveTo(sx - 2 * k, sy + 1); ctx.lineTo(sx - f * 1.5 * k, sy - 6 * k); ctx.lineTo(sx + 2 * k, sy + 1); ctx.fill();
    }
  }
  if (has(L, 'wings')) {
    ctx.fillStyle = accentOf(L);
    for (const d of [0, 1]) {
      ctx.globalAlpha = d ? 1 : 0.75;
      const wx = x - f * (d ? 2 : 6) * k;
      ctx.beginPath(); ctx.moveTo(wx, by - ry * 0.6);
      ctx.quadraticCurveTo(wx - f * 6 * k, by - ry - 16 * k, wx - f * 18 * k, by - ry - 12 * k);
      ctx.lineTo(wx - f * 12 * k, by - ry - 2 * k); ctx.lineTo(wx - f * 7 * k, by - ry - 5 * k); ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // head and snout
  const hx = x + f * (rx + 1 * k); const hy = by - 6 * k;
  const hr = (critter ? 5.5 : 6.5) * k;
  ctx.fillStyle = fur;
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill();
  // ears
  ctx.fillStyle = shade(fur, 0.7);
  if (critter) {
    ctx.beginPath(); ctx.arc(hx - f * 2 * k, hy - hr + 1 * k, 2.8 * k, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8a0a0'; ctx.beginPath(); ctx.arc(hx - f * 2 * k, hy - hr + 1 * k, 1.5 * k, 0, Math.PI * 2); ctx.fill();
  } else {
    for (const d of [-3, 2]) {
      ctx.beginPath(); ctx.moveTo(hx + f * d * k - 2.5 * k, hy - hr + 2 * k); ctx.lineTo(hx + f * (d + 1) * k, hy - hr - 6 * k); ctx.lineTo(hx + f * d * k + 2.5 * k, hy - hr + 2 * k); ctx.closePath(); ctx.fill();
    }
  }
  ctx.fillStyle = shade(fur, 1.15);
  ctx.beginPath(); ctx.ellipse(hx + f * hr * 0.95, hy + 2 * k, (critter ? 4.5 : 5.5) * k, 3.2 * k, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a1412';
  ctx.beginPath(); ctx.arc(hx + f * (hr * 0.95 + (critter ? 4 : 5) * k), hy + 1.2 * k, 1.4 * k, 0, Math.PI * 2); ctx.fill(); // nose
  if (has(L, 'horns')) {
    ctx.fillStyle = '#e8dcc0';
    for (const d of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(hx + d * 2 * k - 1.5 * k, hy - hr + 2 * k);
      ctx.quadraticCurveTo(hx + d * 2 * k - f * 4 * k, hy - hr - 4 * k, hx + d * 2 * k - f * 7 * k, hy - hr - 6 * k);
      ctx.lineTo(hx + d * 2 * k + 1.5 * k, hy - hr + 2 * k); ctx.fill();
    }
  }
  if (has(L, 'glow')) { ctx.shadowColor = L.eyes; ctx.shadowBlur = 6 * k; }
  ctx.fillStyle = L.eyes;
  ctx.beginPath(); ctx.arc(hx + f * 2 * k, hy - 1.5 * k, 1.4 * k, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#1a1412';
  ctx.beginPath(); ctx.arc(hx + f * 2.4 * k, hy - 1.5 * k, 0.7 * k, 0, Math.PI * 2); ctx.fill();
  return hy - hr - (critter ? 3 : 7) * k;
}

/** A bug: a shiny segmented shell on six legs, with antennae. */
function insect(ctx, L, x, y, { facing = 1, bob = 0 }) {
  const f = facing < 0 ? -1 : 1;
  const c = L.skin;
  const by = y - 6;
  // legs: three a side, bent at the knee
  ctx.strokeStyle = shade(c, 0.5); ctx.lineWidth = 1.4; ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    const lx = x + i * 4.5;
    const kick = (i % 2 ? bob : -bob) * 0.8;
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(lx, by + 1);
      ctx.lineTo(lx + i * 2 + kick, by + side * 2 - 5);
      ctx.lineTo(lx + i * 4 + kick, y + (side > 0 ? 1.5 : -1));
      ctx.stroke();
    }
  }
  if (has(L, 'wings')) {
    ctx.fillStyle = 'rgba(220,235,245,0.45)'; ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    for (const d of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(x - f * 2 + d * 3, by - 9, 3.5, 9, -f * (0.6 + d * 0.25), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  // abdomen, thorax, head
  ctx.fillStyle = shade(c, 0.85);
  ctx.beginPath(); ctx.ellipse(x - f * 5, by, 9, 5.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = shade(c, 0.6); ctx.lineWidth = 1;
  for (const d of [-8, -4.5, -1]) { ctx.beginPath(); ctx.ellipse(x - f * 5 + f * d * 0.4, by, 1, 5, 0, -Math.PI / 2, Math.PI / 2, f < 0); ctx.stroke(); }
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.ellipse(x + f * 3.5, by - 1, 5, 4.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(c, 0.7);
  ctx.beginPath(); ctx.arc(x + f * 8.5, by - 1, 3.2, 0, Math.PI * 2); ctx.fill();
  // shine on the shell
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(x - f * 6, by - 3, 4, 1.4, -0.2 * f, 0, Math.PI * 2); ctx.fill();
  // antennae and eye
  ctx.strokeStyle = shade(c, 0.55); ctx.lineWidth = 1;
  for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + f * 10, by - 2.5); ctx.quadraticCurveTo(x + f * 16, by - 9 + d * 2, x + f * 21, by - 7 + d * 3); ctx.stroke(); }
  if (has(L, 'glow')) { ctx.shadowColor = L.eyes; ctx.shadowBlur = 6; }
  ctx.fillStyle = L.eyes;
  ctx.beginPath(); ctx.arc(x + f * 9.6, by - 1.8, 1.1, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineCap = 'butt';
  return by - 10;
}

function blob(ctx, L, x, y, { facing = 1, time = 0 }) {
  const f = facing < 0 ? -1 : 1;
  const wob = Math.sin(time * 3) * 1.2;
  const w = 15 + wob; const h = 18 - wob;
  ctx.fillStyle = shade(L.skin, 0.85);
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(x - w, y - 1);
  ctx.quadraticCurveTo(x - w - 1, y - h * 0.9, x, y - h);
  ctx.quadraticCurveTo(x + w + 1, y - h * 0.9, x + w, y - 1);
  ctx.quadraticCurveTo(x, y + 3, x - w, y - 1);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = shade(L.skin, 1.25);
  ctx.beginPath(); ctx.ellipse(x - 5, y - h * 0.68, 4, 2.6, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.beginPath(); ctx.ellipse(x - 6, y - h * 0.72, 1.6, 1, -0.5, 0, Math.PI * 2); ctx.fill();
  if (has(L, 'spikes')) {
    ctx.fillStyle = shade(L.skin, 0.6);
    for (const d of [-8, 0, 8]) { ctx.beginPath(); ctx.moveTo(x + d - 2.5, y - h * (d ? 0.82 : 0.98)); ctx.lineTo(x + d * 1.2, y - h - (d ? 2 : 7)); ctx.lineTo(x + d + 2.5, y - h * (d ? 0.82 : 0.98)); ctx.fill(); }
  }
  if (has(L, 'glow')) { ctx.shadowColor = L.eyes; ctx.shadowBlur = 6; }
  ctx.fillStyle = has(L, 'glow') ? L.eyes : '#1a1412';
  for (const d of [-3.5, 3.5]) { ctx.beginPath(); ctx.arc(x + f * 3 + d, y - h * 0.45, 1.8, 0, Math.PI * 2); ctx.fill(); }
  ctx.shadowBlur = 0;
  return y - h;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
