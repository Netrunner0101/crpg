/**
 * Isometric view (square tiles drawn as 2:1 diamonds, UnderRail-style).
 * Placeholder art is drawn in code from each tile's and creature's color,
 * so every map works with no image files. Draws a scene (see scene.js).
 *
 *   const r = new IsoRenderer(canvas, { height: 560 });
 *   r.setScene(scene);                 // call again whenever the game changes
 *   r.pick(ev.clientX, ev.clientY)     → { x, y } grid cell under the mouse
 *   r.didPan                           true if the last press became a drag (ignore that click)
 *
 * Mouse: drag to pan (or right/middle-drag when `panButton: 'right'`), wheel to zoom.
 * Creatures glide between tiles; walls in front of the party fade out; with
 * `scene.eyes` set, unseen tiles are dark (fog of war) and remembered once seen.
 */
import { resolveLook } from './look.js';
import { drawFigure, shadowSize } from './figure.js';
import { drawModel } from './model.js';
import { LEVEL_H, LIGHTS } from '../world/terrain.js';
import { TILE_W, TILE_H, WALL_H, toScreen, pickTile, mapBounds, tileStyle, shade, noise, depthKey, occludes, visibleTiles } from './iso.js';

const RING = { party: '#5cc46a', start: '#e0a040', ally: '#5ca0e0', enemy: '#e05a4a', npc: '#e0c040' };

export class IsoRenderer {
  constructor(canvas, { height = 560, panButton = 'left', minZoom = 0.35, maxZoom = 2.5 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.kind = 'iso';
    this.cssHeight = height;
    this.panButton = panButton;
    this.minZoom = minZoom;
    this.maxZoom = maxZoom;
    this.scene = null;
    this.cam = { x: 0, y: 0 };
    this.zoom = 1;
    this.follow = true;
    this.fitted = null;           // map id the camera was fitted to (scenes without focus)
    this.disp = new Map();        // entity key → displayed (tweened) position and facing
    this.looks = new Map();       // entity key → resolved look (cache)
    this.tops = new Map();        // entity key → height of the figure (for labels)
    this.explored = new Map();    // map id → Set("x,y") tiles seen before
    this.visible = null;
    this.hover = null;
    this.didPan = false;
    this.dirty = true;
    this.lastFocusKey = null;
    this.time = 0;
    this.raf = 0;
    this.lastFrame = 0;

    canvas.style.width = '100%';
    canvas.style.height = `${height}px`;
    canvas.style.cursor = 'pointer';
    this.listeners = [];
    const on = (el, ev, fn, opts) => { el.addEventListener(ev, fn, opts); this.listeners.push(() => el.removeEventListener(ev, fn, opts)); };
    let drag = null;
    on(canvas, 'pointerdown', (ev) => {
      this.didPan = false;
      const panNow = this.panButton === 'left' ? ev.button === 0 || ev.button === 1 : ev.button === 1 || ev.button === 2 || ev.shiftKey;
      drag = panNow ? { x: ev.clientX, y: ev.clientY, cx: this.cam.x, cy: this.cam.y, moved: false, forced: this.panButton !== 'left' } : null;
      if (drag?.forced) canvas.setPointerCapture?.(ev.pointerId);
    });
    on(canvas, 'pointermove', (ev) => {
      if (!drag) return;
      const dx = ev.clientX - drag.x; const dy = ev.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 6 && !drag.forced) return;
      drag.moved = true;
      this.didPan = true;
      this.follow = false;
      this.cam.x = drag.cx - dx / this.zoom;
      this.cam.y = drag.cy - dy / this.zoom;
      this.dirty = true;
    });
    const end = () => { drag = null; };
    on(canvas, 'pointerup', end);
    on(canvas, 'pointerleave', end);
    on(canvas, 'contextmenu', (ev) => { if (this.panButton !== 'left') ev.preventDefault(); });
    on(canvas, 'wheel', (ev) => {
      ev.preventDefault();
      const before = this.screenToWorld(ev.clientX, ev.clientY);
      this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)));
      const after = this.screenToWorld(ev.clientX, ev.clientY);
      this.cam.x += before.x - after.x;
      this.cam.y += before.y - after.y;
      this.dirty = true;
    }, { passive: false });

    const loop = (t) => {
      const dt = this.lastFrame ? Math.min(0.1, (t - this.lastFrame) / 1000) : 0.016;
      this.lastFrame = t;
      this.time += dt;
      if (this.step(dt) || this.dirty) { this.dirty = false; this.draw(); }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------ input from the host

  setScene(scene) {
    const prev = this.scene;
    this.scene = scene;
    if (!scene) { this.dirty = true; return; }
    const mapChanged = prev?.mapId !== scene.mapId;
    // tweens: snap on map change or long jumps (teleports), glide otherwise
    const keys = new Set();
    for (const e of scene.entities) {
      keys.add(e.key);
      const d = this.disp.get(e.key);
      if (!d || mapChanged || Math.abs(d.x - e.x) + Math.abs(d.y - e.y) > 3) this.disp.set(e.key, { x: e.x, y: e.y, facing: d?.facing });
    }
    for (const k of [...this.disp.keys()]) if (!keys.has(k)) this.disp.delete(k);
    // fog of war
    if (scene.eyes) {
      this.visible = visibleTiles(scene.eyes, scene.sightRadius ?? 9, scene.width, scene.height, (x, y) => !!scene.tileAt(x, y)?.opaque);
      const ex = this.explored.get(scene.mapId) ?? new Set();
      for (const k of this.visible) ex.add(k);
      this.explored.set(scene.mapId, ex);
    } else this.visible = null;
    // camera
    const fk = scene.focus ? `${scene.mapId}:${scene.focus.x},${scene.focus.y}` : null;
    if (fk && fk !== this.lastFocusKey) this.follow = true;
    this.lastFocusKey = fk;
    if (mapChanged && scene.focus) this.centerOn(scene.focus, true);
    if (!scene.focus && this.fitted !== scene.mapId) { this.fit(); this.fitted = scene.mapId; }
    this.dirty = true;
  }

  setHover(cell) {
    this.hover = cell;
    this.dirty = true;
  }

  /** Forget which tiles were seen (e.g. when starting a new game). */
  resetMemory() {
    this.explored.clear();
    this.dirty = true;
  }

  // ------------------------------------------------------------ camera

  size() {
    return { w: this.canvas.clientWidth || 800, h: this.canvas.clientHeight || this.cssHeight };
  }

  screenToWorld(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const { w, h } = this.size();
    return { x: (clientX - r.left - w / 2) / this.zoom + this.cam.x, y: (clientY - r.top - h / 2) / this.zoom + this.cam.y };
  }

  pick(clientX, clientY) {
    const p = this.screenToWorld(clientX, clientY);
    // raised ground: the highest tile drawn under the pointer wins
    const s = this.scene;
    if (s?.heightAt) {
      for (let h = 9; h >= 1; h--) {
        const c = pickTile(p.x, p.y + h * LEVEL_H);
        if (c.x >= 0 && c.y >= 0 && c.x < s.width && c.y < s.height && s.heightAt(c.x, c.y) === h) return c;
      }
    }
    return pickTile(p.x, p.y);
  }

  /** How far a tile is lifted on screen by the map's height levels. */
  lift(x, y) {
    const s = this.scene;
    return s?.heightAt ? s.heightAt(Math.round(x), Math.round(y)) * LEVEL_H : 0;
  }

  tileCenter(x, y) {
    const s = toScreen(x, y);
    return { x: s.x, y: s.y + TILE_H / 2 - this.lift(x, y) };
  }

  centerOn(pos, instant = false) {
    const c = this.tileCenter(pos.x, pos.y);
    if (instant) { this.cam.x = c.x; this.cam.y = c.y; }
    this.follow = true;
    this.dirty = true;
  }

  /** Zoom and center so the whole map fits. */
  fit() {
    const s = this.scene;
    if (!s) return;
    const b = mapBounds(s.width, s.height);
    const { w, h } = this.size();
    this.zoom = Math.max(this.minZoom, Math.min(1.25, (w - 24) / (b.right - b.left), (h - 24) / (b.bottom - b.top)));
    this.cam.x = (b.left + b.right) / 2;
    this.cam.y = (b.top + b.bottom) / 2;
    this.dirty = true;
  }

  /** Advance tweens and the camera; returns true when something moved (needs a redraw). */
  step(dt) {
    const s = this.scene;
    if (!s) return false;
    let moving = false;
    const k = 1 - Math.exp(-dt * 16);
    for (const e of s.entities) {
      const d = this.disp.get(e.key);
      if (!d) continue;
      if (Math.abs(d.x - e.x) > 0.01 || Math.abs(d.y - e.y) > 0.01) {
        // turn to face the way we walk (screen x grows with x - y)
        const sx = (e.x - d.x) - (e.y - d.y);
        if (Math.abs(sx) > 0.05) d.facing = Math.sign(sx);
        // walking up the screen shows the figure's back
        const sy = (e.x - d.x) + (e.y - d.y);
        if (Math.abs(sy) > 0.05) d.back = sy < 0;
        d.x += (e.x - d.x) * k; d.y += (e.y - d.y) * k;
        moving = true;
      } else { d.x = e.x; d.y = e.y; }
    }
    if (this.follow && s.focus) {
      const leader = s.entities.find((e) => e.x === s.focus.x && e.y === s.focus.y);
      const d = leader ? this.disp.get(leader.key) : null;
      const c = this.tileCenter(d?.x ?? s.focus.x, d?.y ?? s.focus.y);
      const kc = 1 - Math.exp(-dt * 8);
      if (Math.abs(this.cam.x - c.x) > 0.5 || Math.abs(this.cam.y - c.y) > 0.5) {
        this.cam.x += (c.x - this.cam.x) * kc; this.cam.y += (c.y - this.cam.y) * kc;
        moving = true;
      }
    }
    // gentle animation (water, the active fighter's ring) at a low frame rate
    const animated = !!s.light || s.entities.some((e) => e.active || e.model?.some((sh) => sh.type === 'flame')) || (s.overlays ?? []).some((o) => o.kind === 'exit') || this.hasWater;
    if (animated && this.time - (this.lastAnim ?? 0) > 0.08) { this.lastAnim = this.time; moving = true; }
    return moving;
  }

  // ------------------------------------------------------------ drawing

  draw() {
    const s = this.scene;
    const { canvas, ctx } = this;
    const dpr = globalThis.devicePixelRatio || 1;
    const { w, h } = this.size();
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0908';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!s) return;
    const z = this.zoom * dpr;
    ctx.setTransform(z, 0, 0, z, dpr * w / 2 - this.cam.x * z, dpr * h / 2 - this.cam.y * z);

    // visible window in world space (with a margin for tall things)
    const view = { l: this.cam.x - w / 2 / this.zoom - TILE_W, r: this.cam.x + w / 2 / this.zoom + TILE_W,
      t: this.cam.y - h / 2 / this.zoom - TILE_H, b: this.cam.y + h / 2 / this.zoom + WALL_H * 2 };
    const onScreen = (x, y) => { const p = toScreen(x, y); return p.x >= view.l && p.x <= view.r && p.y >= view.t && p.y <= view.b; };

    const explored = s.eyes ? this.explored.get(s.mapId) ?? new Set() : null;
    const seen = (x, y) => !this.visible || this.visible.has(`${x},${y}`);
    const known = (x, y) => !explored || explored.has(`${x},${y}`);
    const standing = [];
    this.hasWater = false;
    const decor = new Map();
    for (const d of s.decor ?? []) (decor.get(`${d.x},${d.y}`) ?? decor.set(`${d.x},${d.y}`, []).get(`${d.x},${d.y}`)).push(d.k);
    const glows = [];

    // ---- 1. ground, back to front
    for (let sum = 0; sum <= s.width + s.height - 2; sum++) {
      for (let x = Math.max(0, sum - s.height + 1); x <= Math.min(sum, s.width - 1); x++) {
        const y = sum - x;
        if (!onScreen(x, y) || !known(x, y)) continue;
        const tile = s.tileAt(x, y);
        const st = tileStyle(tile);
        if (st.kind === 'void') continue;
        const p = toScreen(x, y);
        const up = this.lift(x, y);
        if (up) { this.cliffs(p, up, x, y, tile); p.y -= up; }
        if (st.kind === 'water') { this.hasWater = true; this.water(p, tile, st, x, y); }
        else if (st.kind === 'block') this.diamond(p.x, p.y, shade(tile.color, 0.35));
        else this.ground(p, tile, st, x, y);
        if (tile.glow) { this.hasWater = true; glows.push({ x, y, r: 0.6, color: tile.color }); }
        const here = decor.get(`${x},${y}`);
        if (here) for (const k of here) { this.decor(p, k, x, y); if (k === 'candles') { this.hasWater = true; glows.push({ x, y, r: 0.45 }); } }
        if (st.kind === 'block' || st.kind === 'tree' || st.kind === 'doorway') standing.push({ d: depthKey(x, y, 0), x, y, tile, st, up });
        if (!seen(x, y)) this.diamond(p.x, p.y, 'rgba(5,4,3,0.55)');
      }
    }

    // ---- 2. markers on the ground
    for (const o of s.overlays ?? []) this.overlay(o);
    for (const p of s.path ?? []) {
      const c = this.tileCenter(p.x, p.y);
      ctx.fillStyle = 'rgba(224,160,64,0.75)';
      ctx.beginPath(); ctx.ellipse(c.x, c.y, 4, 2, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (this.hover && !this.hover.rect && this.hover.x >= 0 && this.hover.y >= 0 && this.hover.x < s.width && this.hover.y < s.height) {
      const p = toScreen(this.hover.x, this.hover.y);
      this.diamondPath(p.x, p.y - this.lift(this.hover.x, this.hover.y));
      ctx.strokeStyle = 'rgba(232,220,200,0.8)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = 1;
    }
    if (this.hover?.rect) this.rectOutline(this.hover.rect, '#e0a040', 'rgba(224,160,64,0.15)');

    // ---- 3. everything that stands up, sorted back to front
    for (const e of s.entities) {
      const d = this.disp.get(e.key) ?? e;
      const party = e.kind === 'party' || e.kind === 'start';
      if (!party && !seen(e.x, e.y)) continue;
      if (!onScreen(Math.round(d.x), Math.round(d.y))) continue;
      standing.push({ d: depthKey(d.x, d.y, 1), entity: e, at: d });
    }
    standing.sort((a, b) => a.d - b.d);
    const focus = s.focus;
    const fade = (x, y) => {
      if (!focus) return false;
      if (occludes(x, y, focus.x, focus.y)) return true;
      // also fade for anyone in the party standing behind
      return s.entities.some((e) => (e.kind === 'party') && occludes(x, y, e.x, e.y, 2));
    };
    for (const it of standing) {
      if (it.entity) { this.creature(it.entity, it.at); continue; }
      ctx.globalAlpha = fade(it.x, it.y) ? 0.28 : seen(it.x, it.y) ? 1 : 0.45;
      const p = toScreen(it.x, it.y);
      p.y -= it.up ?? 0;
      if (it.st.kind === 'block') this.block(p, it.tile, it.st, it.x, it.y);
      else if (it.st.kind === 'tree') this.tree(p, it.tile, it.x, it.y);
      else if (it.st.kind === 'doorway') this.doorway(p, it.tile);
      ctx.globalAlpha = 1;
    }

    // ---- 4. darkness and light
    if (s.light && LIGHTS[s.light]?.alpha) this.lighting(s, LIGHTS[s.light], glows, z, dpr, w, h);

    // ---- 5. labels on top
    if (this.hover) {
      const e = s.entities.find((x) => x.x === this.hover.x && x.y === this.hover.y && (x.kind === 'party' || seen(x.x, x.y)));
      if (e?.name) this.label(e, this.disp.get(e.key) ?? e);
    }
  }

  // ------------------------------------------------------------ primitives

  diamondPath(x, y, hw = TILE_W / 2, hh = TILE_H / 2) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x, y + TILE_H / 2 - hh);
    ctx.lineTo(x + hw, y + TILE_H / 2);
    ctx.lineTo(x, y + TILE_H / 2 + hh);
    ctx.lineTo(x - hw, y + TILE_H / 2);
    ctx.closePath();
  }

  diamond(x, y, fill, stroke) {
    const { ctx } = this;
    // a hair larger than the tile so neighbours meet without seams
    this.diamondPath(x, y, TILE_W / 2 + 0.6, TILE_H / 2 + 0.3);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  ground(p, tile, st, x, y) {
    if (st.pattern) { this.patternGround(p, tile, st, x, y); return; }
    const { ctx } = this;
    const id = String(tile.id ?? '');
    const n = noise(x, y);
    const k = /grass/.test(id) ? 0.62 : /road|dirt|path/.test(id) ? 0.6 : 0.5;
    const base = st.kind === 'tree' ? shade('#4a7a3a', 0.5 + n * 0.08) : shade(tile.color ?? '#5a5048', k + n * 0.1);
    this.diamond(p.x, p.y, base, 'rgba(0,0,0,0.18)');
    if (/grass/.test(id) || st.kind === 'tree') {
      ctx.strokeStyle = shade(tile.color ?? '#4a7a3a', 0.95);
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const gx = p.x + (noise(x, y, i + 1) - 0.5) * TILE_W * 0.6;
        const gy = p.y + TILE_H / 2 + (noise(x, y, i + 7) - 0.5) * TILE_H * 0.5;
        ctx.moveTo(gx, gy); ctx.lineTo(gx - 1.5, gy - 4); ctx.moveTo(gx, gy); ctx.lineTo(gx + 1.5, gy - 4);
      }
      ctx.stroke();
    } else if (/floor|cave/.test(id) && n > 0.7) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(p.x - 6 + n * 8, p.y + 10, 3, 2);
    }
    if (/bridge/.test(id)) {
      ctx.strokeStyle = shade(tile.color, 0.45);
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) { ctx.moveTo(p.x + i * 8 - 12, p.y + TILE_H / 2 + i * 4 - 6); ctx.lineTo(p.x + i * 8 + 12, p.y + TILE_H / 2 + i * 4 + 6); }
      ctx.stroke();
    }
    if (st.marker === 'exit' || /exit|stairs/.test(id)) this.exitMarker(p);
  }

  /** Ground with a surface pattern (custom tiles). */
  patternGround(p, tile, st, x, y) {
    const { ctx } = this;
    const c = tile.color ?? '#7a7268';
    const n = noise(x, y);
    const pat = st.pattern;
    const glow = pat === 'lava' || pat === 'toxic';
    this.diamond(p.x, p.y, shade(c, (glow ? 0.85 + Math.sin(this.time * 2 + n * 6) * 0.08 : 0.78) + n * 0.08), 'rgba(0,0,0,0.16)');
    const cx = p.x; const cy = p.y + TILE_H / 2;
    const at = (i, sx = 0.55, sy = 0.5) => [cx + (noise(x, y, i + 11) - 0.5) * TILE_W * sx, cy + (noise(x, y, i + 23) - 0.5) * TILE_H * sy];
    ctx.save();
    this.diamondPath(p.x, p.y); ctx.clip();
    switch (pat) {
      case 'grass': case 'moss': {
        ctx.strokeStyle = shade(c, pat === 'moss' ? 1.15 : 1.25);
        ctx.beginPath();
        for (let i = 0; i < (pat === 'moss' ? 2 : 5); i++) { const [gx, gy] = at(i); ctx.moveTo(gx, gy); ctx.lineTo(gx - 1.5, gy - 4); ctx.moveTo(gx, gy); ctx.lineTo(gx + 1.5, gy - 4); }
        ctx.stroke();
        if (pat === 'moss') { ctx.fillStyle = shade(c, 0.7); for (let i = 0; i < 4; i++) { const [mx, my] = at(i + 5, 0.7, 0.6); ctx.beginPath(); ctx.ellipse(mx, my, 4, 2, 0, 0, Math.PI * 2); ctx.fill(); } }
        break;
      }
      case 'dirt': case 'sand': case 'snow': case 'rock': {
        ctx.fillStyle = pat === 'snow' ? 'rgba(255,255,255,0.7)' : shade(c, pat === 'sand' ? 1.2 : 0.6);
        for (let i = 0; i < (pat === 'rock' ? 5 : 9); i++) { const [dx, dy] = at(i, 0.8, 0.7); const r = pat === 'rock' ? 2 + noise(x, y, i) * 2 : 0.9; ctx.beginPath(); ctx.ellipse(dx, dy, r * 1.4, r, 0, 0, Math.PI * 2); ctx.fill(); }
        break;
      }
      case 'stone': case 'flagstone': {
        ctx.strokeStyle = shade(c, 0.55); ctx.lineWidth = 1;
        const step = pat === 'stone' ? 8 : 16;
        ctx.beginPath();
        for (let i = -64; i <= 64; i += step) {
          ctx.moveTo(cx + i - 32, cy - 16 + i / 2 + 16); ctx.lineTo(cx + i + 32, cy + 16 + i / 2 - 16 + 32);
          ctx.moveTo(cx + i + 32, cy - 16 - i / 2 + 16); ctx.lineTo(cx + i - 32, cy + 16 - i / 2 - 16 + 32);
        }
        ctx.stroke();
        break;
      }
      case 'tiles': case 'carpet': case 'metal': {
        ctx.strokeStyle = pat === 'carpet' ? shade(c, 1.35) : shade(c, pat === 'metal' ? 1.3 : 0.6);
        ctx.lineWidth = pat === 'carpet' ? 1.5 : 1;
        ctx.beginPath();
        const inset = pat === 'carpet' ? 0.75 : 1;
        if (pat === 'carpet') { this.diamondPath(p.x, p.y, (TILE_W / 2) * inset, (TILE_H / 2) * inset); ctx.stroke(); break; }
        ctx.moveTo(cx - 16, cy - 8); ctx.lineTo(cx + 16, cy + 8); ctx.moveTo(cx + 16, cy - 8); ctx.lineTo(cx - 16, cy + 8);
        ctx.stroke();
        if (pat === 'metal') { ctx.fillStyle = shade(c, 0.55); for (const [rx, ry] of [[0, -11], [22, 0], [0, 11], [-22, 0]]) { ctx.beginPath(); ctx.arc(cx + rx, cy + ry, 1.2, 0, Math.PI * 2); ctx.fill(); } }
        break;
      }
      case 'planks': {
        ctx.strokeStyle = shade(c, 0.6); ctx.beginPath();
        for (let i = -3; i <= 3; i++) { ctx.moveTo(cx + i * 9 - 24, cy - 12 + i * 4.5 + 0); ctx.lineTo(cx + i * 9 + 24, cy + 12 + i * 4.5 - 0); }
        ctx.stroke();
        break;
      }
      case 'cracks': {
        ctx.strokeStyle = shade(c, 0.5); ctx.beginPath();
        let [kx, ky] = at(1, 0.4, 0.4); ctx.moveTo(kx, ky);
        for (let i = 0; i < 4; i++) { kx += (noise(x, y, i + 40) - 0.5) * 18; ky += (noise(x, y, i + 50) - 0.5) * 9; ctx.lineTo(kx, ky); }
        ctx.stroke();
        break;
      }
      case 'ice': {
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath();
        const [ix, iy] = at(2, 0.4, 0.4); ctx.moveTo(ix - 8, iy - 2); ctx.lineTo(ix + 8, iy + 2); ctx.moveTo(ix - 3, iy + 4); ctx.lineTo(ix + 5, iy + 6);
        ctx.stroke();
        break;
      }
      case 'lava': case 'toxic': {
        ctx.strokeStyle = shade(c, 1.6); ctx.lineWidth = 1.5; ctx.globalAlpha = 0.7;
        const t = this.time * 0.6 + n * 6;
        ctx.beginPath();
        for (let i = 0; i < 2; i++) { const ox = Math.sin(t + i * 2) * 7; ctx.moveTo(cx - 10 + ox, cy + (i - 0.5) * 8); ctx.quadraticCurveTo(cx + ox, cy + (i - 0.5) * 8 - 3, cx + 10 + ox, cy + (i - 0.5) * 8); }
        ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 1;
        break;
      }
      default: break;
    }
    ctx.restore();
  }

  /** Cliff faces under a raised tile, down to its lower neighbours in front. */
  cliffs(p, up, x, y, tile) {
    const { ctx } = this;
    const hw = TILE_W / 2; const hh = TILE_H / 2;
    const c = shade(tile?.color ?? '#7a7268', 0.9);
    const L = [p.x - hw, p.y + hh]; const B = [p.x, p.y + TILE_H]; const R = [p.x + hw, p.y + hh];
    const drop = (nx, ny) => Math.max(0, up - this.lift(nx, ny));
    const left = drop(x, y + 1); const right = drop(x + 1, y);
    if (left) {
      ctx.fillStyle = shade(c, 0.62);
      ctx.beginPath(); ctx.moveTo(L[0], L[1] - up); ctx.lineTo(B[0], B[1] - up); ctx.lineTo(B[0], B[1] - up + left); ctx.lineTo(L[0], L[1] - up + left); ctx.closePath(); ctx.fill();
    }
    if (right) {
      ctx.fillStyle = shade(c, 0.45);
      ctx.beginPath(); ctx.moveTo(B[0], B[1] - up); ctx.lineTo(R[0], R[1] - up); ctx.lineTo(R[0], R[1] - up + right); ctx.lineTo(B[0], B[1] - up + right); ctx.closePath(); ctx.fill();
    }
    if (left || right) {
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      for (let yy = 6; yy < Math.max(left, right); yy += 6) {
        if (yy < left) { ctx.moveTo(L[0], L[1] - up + yy); ctx.lineTo(B[0], B[1] - up + yy); }
        if (yy < right) { ctx.moveTo(B[0], B[1] - up + yy); ctx.lineTo(R[0], R[1] - up + yy); }
      }
      ctx.stroke();
    }
  }

  /** A little thing on the ground: grass, flowers, pebbles... */
  decor(p, k, x, y) {
    const { ctx } = this;
    const cx = p.x; const cy = p.y + TILE_H / 2;
    const at = (i) => [cx + (noise(x, y, i + 61) - 0.5) * TILE_W * 0.5, cy + (noise(x, y, i + 71) - 0.5) * TILE_H * 0.45];
    switch (k) {
      case 'grass': {
        ctx.strokeStyle = '#6f9a4a'; ctx.beginPath();
        for (let i = 0; i < 4; i++) { const [gx, gy] = at(i); for (const d of [-2, 0, 2]) { ctx.moveTo(gx, gy); ctx.lineTo(gx + d, gy - 6 - Math.abs(d)); } }
        ctx.stroke(); break;
      }
      case 'flowers': {
        for (let i = 0; i < 5; i++) { const [fx, fy] = at(i); ctx.fillStyle = ['#e74c3c', '#f1c40f', '#ecf0f1', '#9b59b6'][i % 4]; ctx.beginPath(); ctx.arc(fx, fy - 2, 1.8, 0, Math.PI * 2); ctx.fill(); }
        break;
      }
      case 'pebbles': case 'rocks': {
        const big = k === 'rocks';
        for (let i = 0; i < (big ? 2 : 6); i++) {
          const [rx, ry] = at(i); const r = big ? 4 + noise(x, y, i) * 3 : 1.4;
          ctx.fillStyle = '#7a7268'; ctx.beginPath(); ctx.ellipse(rx, ry, r * 1.3, r, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#a8a094'; ctx.beginPath(); ctx.ellipse(rx - r * 0.3, ry - r * 0.35, r * 0.6, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();
        }
        break;
      }
      case 'debris': {
        for (let i = 0; i < 4; i++) { const [dx, dy] = at(i); ctx.fillStyle = ['#6b6560', '#8a5a3a', '#4a4f55'][i % 3]; ctx.fillRect(dx - 3, dy - 1.5, 6 - i, 3); }
        break;
      }
      case 'bones': {
        ctx.strokeStyle = '#e8e2cf'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
        for (let i = 0; i < 2; i++) { const [bx, by] = at(i); ctx.beginPath(); ctx.moveTo(bx - 5, by + 1); ctx.lineTo(bx + 5, by - 1); ctx.stroke(); }
        const [sx, sy] = at(3); ctx.fillStyle = '#e8e2cf'; ctx.beginPath(); ctx.arc(sx, sy - 2, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 1; ctx.lineCap = 'butt';
        break;
      }
      case 'mushrooms': {
        for (let i = 0; i < 3; i++) { const [mx, my] = at(i); ctx.fillStyle = '#e8e2cf'; ctx.fillRect(mx - 0.8, my - 4, 1.6, 4); ctx.fillStyle = i % 2 ? '#c0392b' : '#d4a017'; ctx.beginPath(); ctx.ellipse(mx, my - 4, 3, 1.8, 0, Math.PI, 0); ctx.fill(); }
        break;
      }
      case 'leaves': {
        for (let i = 0; i < 6; i++) { const [lx, ly] = at(i); ctx.fillStyle = ['#c0392b', '#d35400', '#d4a017'][i % 3]; ctx.beginPath(); ctx.ellipse(lx, ly, 2.4, 1.2, noise(x, y, i) * 3, 0, Math.PI * 2); ctx.fill(); }
        break;
      }
      case 'puddle': {
        const [px, py] = at(1); ctx.fillStyle = 'rgba(70,110,150,0.55)'; ctx.beginPath(); ctx.ellipse(px, py, 11, 4.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.ellipse(px - 2, py - 1, 5, 1.6, 0, Math.PI, Math.PI * 1.8); ctx.stroke();
        break;
      }
      case 'cracks': {
        ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath();
        let [kx, ky] = at(1); ctx.moveTo(kx, ky);
        for (let i = 0; i < 4; i++) { kx += (noise(x, y, i + 81) - 0.5) * 16; ky += (noise(x, y, i + 91) - 0.5) * 8; ctx.lineTo(kx, ky); }
        ctx.stroke(); break;
      }
      case 'stains': {
        const [sx, sy] = at(2); ctx.fillStyle = 'rgba(110,20,20,0.45)'; ctx.beginPath(); ctx.ellipse(sx, sy, 7, 3, 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(sx + 6, sy + 2, 2, 1, 0, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'candles': {
        for (let i = 0; i < 3; i++) {
          const [lx, ly] = at(i);
          ctx.fillStyle = '#ecf0f1'; ctx.fillRect(lx - 1.2, ly - 6, 2.4, 6);
          const f = Math.sin(this.time * 10 + i) * 0.6;
          ctx.fillStyle = '#f39c12'; ctx.shadowColor = '#f39c12'; ctx.shadowBlur = 6;
          ctx.beginPath(); ctx.ellipse(lx, ly - 8 - f, 1.3, 2.4 + f, 0, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
        }
        break;
      }
      default: break;
    }
  }

  /** Darken the scene with a colored tint, with light around the party and glowing things. */
  lighting(s, preset, glows, z, dpr, w, h) {
    const main = this.ctx;
    const doc = globalThis.document;
    if (!doc && typeof OffscreenCanvas === 'undefined') return;
    const W = this.canvas.width; const H = this.canvas.height;
    this.dark ??= doc ? doc.createElement('canvas') : new OffscreenCanvas(W, H);
    const dark = this.dark;
    if (dark.width !== W || dark.height !== H) { dark.width = W; dark.height = H; }
    const d = dark.getContext('2d');
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, W, H);
    d.fillStyle = preset.tint; d.globalAlpha = preset.alpha; d.fillRect(0, 0, W, H); d.globalAlpha = 1;
    d.setTransform(z, 0, 0, z, dpr * w / 2 - this.cam.x * z, dpr * h / 2 - this.cam.y * z);
    d.globalCompositeOperation = 'destination-out';
    const flicker = 1 + Math.sin(this.time * 7) * 0.03;
    const hole = (x, y, r) => {
      const g = d.createRadialGradient(x, y, r * 0.15, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = g; d.beginPath(); d.arc(x, y, r, 0, Math.PI * 2); d.fill();
    };
    const R = preset.radius ?? 140;
    for (const e of s.entities) {
      const at = this.disp.get(e.key) ?? e;
      const c = this.tileCenter(at.x, at.y);
      if (e.kind === 'party' || e.kind === 'start') hole(c.x, c.y - 14, R * flicker);
      else if (e.model?.some((sh) => sh.type === 'flame' || sh.pattern === 'glow')) hole(c.x, c.y - 10, R * 0.8 * flicker);
    }
    for (const gl of glows) { const c = this.tileCenter(gl.x, gl.y); hole(c.x, c.y, R * gl.r * flicker); }
    main.save();
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.drawImage(dark, 0, 0);
    if (preset.warm) { main.globalCompositeOperation = 'soft-light'; main.fillStyle = 'rgba(255,150,60,0.12)'; main.fillRect(0, 0, W, H); }
    main.restore();
  }

  water(p, tile, st, x, y) {
    const { ctx } = this;
    this.diamond(p.x, p.y, shade(tile.color ?? '#3a6ea5', st.depth > 4 ? 0.55 : 0.75));
    ctx.strokeStyle = shade(tile.color ?? '#3a6ea5', 1.25);
    ctx.globalAlpha = 0.5;
    const t = this.time * 0.8 + noise(x, y) * 6;
    ctx.beginPath();
    for (let i = 0; i < 2; i++) {
      const ox = Math.sin(t + i * 2) * 6;
      const oy = TILE_H / 2 + (i - 0.5) * 8;
      ctx.moveTo(p.x - 8 + ox, p.y + oy); ctx.quadraticCurveTo(p.x + ox, p.y + oy - 2, p.x + 8 + ox, p.y + oy);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  block(p, tile, st, x, y) {
    const { ctx } = this;
    const H = WALL_H * (st.height ?? 1);
    const c = tile.color ?? '#8a7f70';
    const hw = TILE_W / 2; const hh = TILE_H / 2;
    const L = [p.x - hw, p.y + hh]; const B = [p.x, p.y + TILE_H]; const R = [p.x + hw, p.y + hh];
    // left face
    ctx.fillStyle = shade(c, 0.72);
    ctx.beginPath(); ctx.moveTo(L[0], L[1] - H); ctx.lineTo(B[0], B[1] - H); ctx.lineTo(B[0], B[1]); ctx.lineTo(L[0], L[1]); ctx.closePath(); ctx.fill();
    // right face
    ctx.fillStyle = shade(c, 0.52);
    ctx.beginPath(); ctx.moveTo(B[0], B[1] - H); ctx.lineTo(R[0], R[1] - H); ctx.lineTo(R[0], R[1]); ctx.lineTo(B[0], B[1]); ctx.closePath(); ctx.fill();
    // top
    this.diamondPath(p.x, p.y - H);
    ctx.fillStyle = shade(c, 0.95 + noise(x, y) * 0.1); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke();
    if (st.pattern && st.pattern !== 'bricks') { this.blockPattern(p, st.pattern, c, H, x, y); return; }
    // brick courses on built walls
    if ((st.pattern === 'bricks' || /wall|brick|stone/.test(String(tile.id))) && H > 20) {
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      for (let yy = 10; yy < H; yy += 10) {
        ctx.moveTo(L[0], L[1] - yy); ctx.lineTo(B[0], B[1] - yy); ctx.lineTo(R[0], R[1] - yy);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.moveTo(B[0], B[1] - H); ctx.lineTo(B[0], B[1]); ctx.stroke();
  }

  /** Metal plates, planks, rough rock or leaves on a block's faces. */
  blockPattern(p, pat, c, H, x, y) {
    const { ctx } = this;
    const hw = TILE_W / 2; const hh = TILE_H / 2;
    const L = [p.x - hw, p.y + hh]; const B = [p.x, p.y + TILE_H]; const R = [p.x + hw, p.y + hh];
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    if (pat === 'metal') {
      for (const f of [0.5]) { ctx.moveTo(L[0] + (B[0] - L[0]) * f, L[1] + (B[1] - L[1]) * f - H); ctx.lineTo(L[0] + (B[0] - L[0]) * f, L[1] + (B[1] - L[1]) * f); ctx.moveTo(B[0] + (R[0] - B[0]) * f, B[1] + (R[1] - B[1]) * f - H); ctx.lineTo(B[0] + (R[0] - B[0]) * f, B[1] + (R[1] - B[1]) * f); }
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      for (const [a, b] of [[L, B], [B, R]]) for (const f of [0.15, 0.85]) for (const v of [0.15, 0.85]) { ctx.beginPath(); ctx.arc(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - H * v, 1, 0, Math.PI * 2); ctx.fill(); }
    } else if (pat === 'planks') {
      for (let i = 1; i < 4; i++) { const f = i / 4; for (const [a, b] of [[L, B], [B, R]]) { ctx.moveTo(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - H); ctx.lineTo(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f); } }
      ctx.stroke();
    } else if (pat === 'rock' || pat === 'stone' || pat === 'cracks') {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      for (let i = 0; i < 8; i++) {
        const [a, b] = i % 2 ? [L, B] : [B, R]; const f = noise(x, y, i + 3); const v = noise(x, y, i + 9);
        ctx.beginPath(); ctx.ellipse(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - H * v, 3, 2, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (pat === 'grass' || pat === 'moss') {
      ctx.fillStyle = shade(c, 1.25);
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(p.x + (noise(x, y, i) - 0.5) * 36, p.y + hh - H + (noise(x, y, i + 5) - 0.5) * 12, 4, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.moveTo(B[0], B[1] - H); ctx.lineTo(B[0], B[1]); ctx.stroke();
  }

  tree(p, tile, x, y) {
    const { ctx } = this;
    const cx = p.x; const cy = p.y + TILE_H / 2;
    const n = noise(x, y, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(cx + 4, cy, 18, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5a3d22';
    ctx.fillRect(cx - 3, cy - 22, 6, 22);
    const c = tile.color ?? '#2e7d32';
    const blobs = [[0, -40, 17], [-10, -30, 12], [10, -31, 12], [0, -52 - n * 6, 11]];
    for (const [i, [bx, by, r]] of blobs.entries()) {
      ctx.fillStyle = shade(c, 0.75 + i * 0.12 + n * 0.1);
      ctx.beginPath(); ctx.arc(cx + bx, cy + by, r, 0, Math.PI * 2); ctx.fill();
    }
  }

  doorway(p, tile) {
    const { ctx } = this;
    const c = tile.color ?? '#a0703a';
    const H = WALL_H;
    const hw = TILE_W / 2; const hh = TILE_H / 2;
    ctx.fillStyle = shade(c, 0.7);
    ctx.fillRect(p.x - hw, p.y + hh - H, 5, H);
    ctx.fillRect(p.x + hw - 5, p.y + hh - H, 5, H);
    ctx.fillStyle = shade(c, 0.9);
    ctx.fillRect(p.x - hw, p.y + hh - H - 5, TILE_W, 6);
  }

  exitMarker(p) {
    const { ctx } = this;
    const a = 0.55 + Math.sin(this.time * 4) * 0.25;
    ctx.fillStyle = `rgba(241,196,15,${a})`;
    ctx.beginPath();
    const cx = p.x; const cy = p.y + TILE_H / 2;
    ctx.moveTo(cx - 9, cy - 3); ctx.lineTo(cx + 3, cy - 3); ctx.lineTo(cx + 3, cy - 7); ctx.lineTo(cx + 11, cy);
    ctx.lineTo(cx + 3, cy + 7); ctx.lineTo(cx + 3, cy + 3); ctx.lineTo(cx - 9, cy + 3); ctx.closePath();
    ctx.fill();
  }

  rectOutline(r, stroke, fill) {
    const { ctx } = this;
    const a = toScreen(r.x, r.y); const b = toScreen(r.x + r.w, r.y); const c = toScreen(r.x + r.w, r.y + r.h); const d = toScreen(r.x, r.y + r.h);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = 1;
  }

  overlay(o) {
    if (o.kind === 'zone') this.rectOutline(o, '#e05a4a', 'rgba(224,90,74,0.16)');
    else if (o.kind === 'area') this.rectOutline(o, '#5cc46a', 'rgba(92,196,106,0.18)');
    else if (o.kind === 'exit') this.exitMarker(toScreen(o.x, o.y));
    if (o.label) {
      const c = this.tileCenter(o.x, o.y);
      this.text(o.label, c.x, c.y - 6, o.kind === 'zone' ? '#f0b0a8' : '#c8f0c8');
    }
  }

  text(str, x, y, color = '#e8dcc8') {
    const { ctx } = this;
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(str).width + 8;
    ctx.fillStyle = 'rgba(11,9,8,0.8)';
    ctx.fillRect(x - w / 2, y - 8, w, 16);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  label(e, at) {
    const c = this.tileCenter(at.x, at.y);
    this.text(e.name, c.x, c.y + (e.kind === 'object' ? -34 : (this.tops.get(e.key) ?? -50) - 14), RING[e.kind] ?? '#e8dcc8');
  }

  cube(cx, cy, w, d, h, color) {
    // a small isometric box standing on (cx, cy): w = half-width, d = half-depth (screen), h = height
    const { ctx } = this;
    ctx.fillStyle = shade(color, 0.72);
    ctx.beginPath(); ctx.moveTo(cx - w, cy - h); ctx.lineTo(cx, cy + d - h); ctx.lineTo(cx, cy + d); ctx.lineTo(cx - w, cy); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(color, 0.52);
    ctx.beginPath(); ctx.moveTo(cx, cy + d - h); ctx.lineTo(cx + w, cy - h); ctx.lineTo(cx + w, cy); ctx.lineTo(cx, cy + d); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(color, 1);
    ctx.beginPath(); ctx.moveTo(cx, cy - d - h); ctx.lineTo(cx + w, cy - h); ctx.lineTo(cx, cy + d - h); ctx.lineTo(cx - w, cy - h); ctx.closePath(); ctx.fill();
  }

  creature(e, at) {
    const { ctx } = this;
    const c = this.tileCenter(at.x, at.y);
    const color = e.color ?? '#cccccc';
    // shadow
    const [shw, shh] = e.kind === 'object' ? [15, 7] : shadowSize(this.lookOf(e));
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.ellipse(c.x, c.y, shw, shh, 0, 0, Math.PI * 2); ctx.fill();
    // selection rings
    const ring = e.active ? '#e0a040' : e.target ? '#e05a4a' : RING[e.kind];
    if (ring && e.kind !== 'object') {
      ctx.strokeStyle = ring;
      ctx.lineWidth = e.active ? 2.5 + Math.sin(this.time * 6) : e.target ? 2.5 : 1.25;
      ctx.globalAlpha = e.active || e.target ? 1 : 0.75;
      if (e.target) ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.ellipse(c.x, c.y, 17, 8.5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]); ctx.lineWidth = 1; ctx.globalAlpha = 1;
    }
    if (e.kind === 'object') {
      if (e.model?.length) drawModel(ctx, e.model, c.x, c.y, { time: this.time });
      else this.prop(e, c, color);
      return;
    }

    // a little figure drawn from its look (skin, hair, outfit, weapon...)
    const look = this.lookOf(e);
    const bob = this.disp.has(e.key) && (Math.abs(at.x - e.x) + Math.abs(at.y - e.y) > 0.05) ? Math.sin(this.time * 18) * 1.5 : 0;
    const top = drawFigure(ctx, look, c.x, c.y, { facing: this.facingOf(e, at), back: !!this.disp.get(e.key)?.back, bob, time: this.time, weapon: e.weapon ?? 'none', shield: !!e.shield });
    this.tops.set(e.key, top - c.y);
    if (e.hp !== null && e.hp !== undefined) {
      const by = top - 8;
      ctx.fillStyle = '#000'; ctx.fillRect(c.x - 14, by, 28, 4);
      ctx.fillStyle = e.hp > 0.5 ? '#5cc46a' : e.hp > 0.25 ? '#e0a040' : '#e05a4a';
      ctx.fillRect(c.x - 14, by, 28 * e.hp, 4);
    }
  }

  /** The resolved look of a scene entity (cached: resolving is cheap but runs every frame). */
  lookOf(e) {
    const sig = `${e.name}|${e.template}|${e.color}|${e.kind}|${JSON.stringify(e.look ?? null)}`;
    let hit = this.looks.get(e.key);
    if (!hit || hit.sig !== sig) { hit = { sig, look: resolveLook(e) }; this.looks.set(e.key, hit); }
    return hit.look;
  }

  /** Which way a figure looks: the way it last walked, else toward the party (enemies) or the camera's right. */
  facingOf(e, at) {
    const d = this.disp.get(e.key);
    if (d?.facing) return d.facing;
    const f = this.scene?.focus;
    if (f && e.kind === 'enemy') { const sx = (f.x - at.x) - (f.y - at.y); if (sx) return Math.sign(sx); }
    return 1;
  }

  prop(e, c, color) {
    const { ctx } = this;
    switch (e.glyph) {
      case '=': // chest
        this.cube(c.x, c.y, 12, 6, 11, color);
        ctx.fillStyle = '#2b2018'; ctx.fillRect(c.x - 1, c.y - 9, 2, 5);
        break;
      case '+': // door
        this.cube(c.x, c.y, 15, 2, 34, color);
        ctx.fillStyle = '#f1c40f'; ctx.fillRect(c.x + 6, c.y - 18, 2, 3);
        break;
      case '&': { // rest spot: a campfire
        ctx.fillStyle = '#5a3d22'; ctx.fillRect(c.x - 10, c.y - 3, 20, 4);
        const f = Math.sin(this.time * 12) * 2;
        ctx.fillStyle = '#e67e22'; ctx.beginPath(); ctx.moveTo(c.x - 7, c.y - 2); ctx.quadraticCurveTo(c.x, c.y - 22 - f, c.x + 7, c.y - 2); ctx.fill();
        ctx.fillStyle = '#f9e79f'; ctx.beginPath(); ctx.moveTo(c.x - 3, c.y - 2); ctx.quadraticCurveTo(c.x, c.y - 12 + f, c.x + 3, c.y - 2); ctx.fill();
        ctx.strokeStyle = color; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.ellipse(c.x, c.y, 16, 8, 0, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        break;
      }
      case '!': // sign
        ctx.fillStyle = '#5a3d22'; ctx.fillRect(c.x - 1.5, c.y - 24, 3, 24);
        this.cube(c.x, c.y - 20, 11, 2, 10, color);
        break;
      case '/': // lever
        this.cube(c.x, c.y, 7, 4, 5, '#7f8c8d');
        ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(c.x, c.y - 5); ctx.lineTo(c.x + 7, c.y - 20); ctx.stroke(); ctx.lineWidth = 1;
        ctx.fillStyle = '#e05a4a'; ctx.beginPath(); ctx.arc(c.x + 7, c.y - 21, 3, 0, Math.PI * 2); ctx.fill();
        break;
      case '^': // trap (only visible in the Creator)
        ctx.strokeStyle = color; ctx.lineWidth = 2;
        ctx.beginPath(); for (let i = -2; i <= 2; i++) { ctx.moveTo(c.x + i * 5 - 2, c.y + 2); ctx.lineTo(c.x + i * 5, c.y - 6); ctx.lineTo(c.x + i * 5 + 2, c.y + 2); } ctx.stroke(); ctx.lineWidth = 1;
        break;
      default: { // barrel / statue / anything else: a short cylinder
        ctx.fillStyle = shade(color, 0.6);
        ctx.fillRect(c.x - 9, c.y - 20, 18, 20);
        ctx.beginPath(); ctx.ellipse(c.x, c.y, 9, 4.5, 0, 0, Math.PI); ctx.fill();
        ctx.fillStyle = shade(color, 1);
        ctx.beginPath(); ctx.ellipse(c.x, c.y - 20, 9, 4.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath(); ctx.moveTo(c.x - 9, c.y - 7); ctx.quadraticCurveTo(c.x, c.y - 2, c.x + 9, c.y - 7); ctx.stroke();
      }
    }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    for (const off of this.listeners) off();
    this.canvas.style.width = '';
    this.canvas.style.height = '';
    this.canvas.style.cursor = '';
  }
}
