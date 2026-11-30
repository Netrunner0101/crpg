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
const BOOT = '#2b2018';

const SCALE = { small: 0.78, humanoid: 1, skeleton: 1, large: 1.32 };
const WIDTH = { slim: 0.84, normal: 1, broad: 1.22 };

export function drawFigure(ctx, look, x, y, opts = {}) {
  switch (look.body) {
    case 'beast': return beast(ctx, look, x, y, opts, 1);
    case 'critter': return beast(ctx, look, x, y, opts, 0.62);
    case 'blob': return blob(ctx, look, x, y, opts);
    default: return humanoid(ctx, look, x, y, opts);
  }
}

/** The shadow under a figure: bigger creatures throw bigger shadows. */
export function shadowSize(look) {
  if (look.body === 'large') return [20, 9];
  if (look.body === 'beast') return [19, 8];
  if (look.body === 'critter') return [12, 5.5];
  if (look.body === 'small') return [12, 6];
  return [15, 7];
}

// ------------------------------------------------------------ people

function humanoid(ctx, L, x, y, { facing = 1, bob = 0, weapon = 'none', shield = false }) {
  const s = SCALE[L.body] ?? 1;
  const w = (WIDTH[L.build] ?? 1) * s;
  const f = facing < 0 ? -1 : 1;
  const bones = L.body === 'skeleton';
  const legTop = y - 12 * s;
  const torsoTop = y - 32 * s;
  const torsoH = 21 * s;
  const tw = 9 * w; // half torso width
  const r = 7 * s; // head radius
  const hx = x + f * 0.8 * s;
  const hy = torsoTop - r + 1 * s;
  const pants = bones ? L.skin : shade(L.outfit, 0.5);

  // cape, behind everything
  if (L.cape) {
    ctx.fillStyle = shade(L.trim, 0.8);
    ctx.beginPath();
    ctx.moveTo(x - tw, torsoTop + 2 * s);
    ctx.lineTo(x + tw, torsoTop + 2 * s);
    ctx.lineTo(x + tw + 3 * s, y - 3 * s);
    ctx.lineTo(x - tw - 3 * s, y - 3 * s);
    ctx.closePath(); ctx.fill();
  }
  // long hair and ponytails hang behind the body
  if (L.hairStyle === 'long' && L.headgear !== 'hood' && L.headgear !== 'helmet') {
    ctx.fillStyle = shade(L.hair, 0.85);
    roundRect(ctx, hx - r - 1, hy - 2 * s, 2 * r + 2, r + 8 * s, 3 * s); ctx.fill();
  }
  if (L.hairStyle === 'ponytail' && L.headgear !== 'hood' && L.headgear !== 'helmet') {
    ctx.fillStyle = shade(L.hair, 0.9);
    ctx.beginPath(); ctx.ellipse(hx - f * (r + 1.5 * s), hy + 2 * s, 2.4 * s, 5 * s, f * 0.3, 0, Math.PI * 2); ctx.fill();
  }

  // legs and boots
  const legW = bones ? 2.4 * s : 5 * w;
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
  }

  // arms: the far arm, then the near arm with the weapon hand
  const armW = bones ? 2.2 * s : 4.2 * w;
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
  if (weapon !== 'bow') held(ctx, weapon, handX, handY, s, f);
  ctx.fillStyle = sleeve;
  roundRect(ctx, frontX - armW / 2, armTop, armW, armH, armW / 2); ctx.fill();
  ctx.fillStyle = L.skin;
  ctx.beginPath(); ctx.arc(handX, handY, 2.4 * s, 0, Math.PI * 2); ctx.fill();
  if (weapon === 'bow') bow(ctx, handX + f * 5 * s, handY - 2 * s, s, f);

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
    ctx.fillStyle = L.eyes;
    for (const d of [-2.6, 2.6]) { ctx.beginPath(); ctx.arc(ex + d * s, hy - 0.5 * s, 0.9 * s, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = '#1a1412';
    ctx.beginPath(); ctx.moveTo(hx - 2.5 * s, hy + 4 * s); ctx.lineTo(hx + 2.5 * s, hy + 4 * s); ctx.stroke();
  } else {
    ctx.fillStyle = L.eyes;
    for (const d of [-2.4, 2.4]) { ctx.beginPath(); ctx.arc(ex + d * s, hy - 0.4 * s, 1.05 * s, 0, Math.PI * 2); ctx.fill(); }
  }
  if (L.beard) {
    ctx.fillStyle = L.hair;
    ctx.beginPath(); ctx.moveTo(hx - r + 0.5, hy + 1 * s); ctx.quadraticCurveTo(hx, hy + r + 7 * s, hx + r - 0.5, hy + 1 * s);
    ctx.quadraticCurveTo(hx, hy + 4 * s, hx - r + 0.5, hy + 1 * s); ctx.fill();
  }

  // hair on top
  if (L.headgear !== 'hood' && L.headgear !== 'helmet') top = hair(ctx, L, hx, hy, r, s, f) ?? top;
  top = headgear(ctx, L, hx, hy, r, s, f) ?? top;
  return top;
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
    default: return null;
  }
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
  const rx = 14 * k; const ry = 7 * k;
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
  if (L.trim && L.trim !== '#2b2018' && L.custom) { // a collar or harness when chosen
    ctx.fillStyle = L.trim; ctx.fillRect(x + f * rx * 0.55 - 1.5 * k, by - ry, 3 * k, ry * 1.6);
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
  ctx.fillStyle = L.eyes;
  ctx.beginPath(); ctx.arc(hx + f * 2 * k, hy - 1.5 * k, 1.4 * k, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a1412';
  ctx.beginPath(); ctx.arc(hx + f * 2.4 * k, hy - 1.5 * k, 0.7 * k, 0, Math.PI * 2); ctx.fill();
  return hy - hr - (critter ? 3 : 7) * k;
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
  ctx.fillStyle = '#1a1412';
  for (const d of [-3.5, 3.5]) { ctx.beginPath(); ctx.arc(x + f * 3 + d, y - h * 0.45, 1.8, 0, Math.PI * 2); ctx.fill(); }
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
