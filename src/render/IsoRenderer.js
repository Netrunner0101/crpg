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
    return pickTile(p.x, p.y);
  }

  tileCenter(x, y) {
    const s = toScreen(x, y);
    return { x: s.x, y: s.y + TILE_H / 2 };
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
    const animated = s.entities.some((e) => e.active || e.model?.some((sh) => sh.type === 'flame')) || (s.overlays ?? []).some((o) => o.kind === 'exit') || this.hasWater;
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

    // ---- 1. ground, back to front
    for (let sum = 0; sum <= s.width + s.height - 2; sum++) {
      for (let x = Math.max(0, sum - s.height + 1); x <= Math.min(sum, s.width - 1); x++) {
        const y = sum - x;
        if (!onScreen(x, y) || !known(x, y)) continue;
        const tile = s.tileAt(x, y);
        const st = tileStyle(tile);
        if (st.kind === 'void') continue;
        const p = toScreen(x, y);
        if (st.kind === 'water') { this.hasWater = true; this.water(p, tile, st, x, y); }
        else if (st.kind === 'block') this.diamond(p.x, p.y, shade(tile.color, 0.35));
        else this.ground(p, tile, st, x, y);
        if (st.kind === 'block' || st.kind === 'tree' || st.kind === 'doorway') standing.push({ d: depthKey(x, y, 0), x, y, tile, st });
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
      this.diamondPath(p.x, p.y);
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
      if (it.st.kind === 'block') this.block(p, it.tile, it.st, it.x, it.y);
      else if (it.st.kind === 'tree') this.tree(p, it.tile, it.x, it.y);
      else if (it.st.kind === 'doorway') this.doorway(p, it.tile);
      ctx.globalAlpha = 1;
    }

    // ---- 4. labels on top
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
    // brick courses on built walls
    if (/wall|brick|stone/.test(String(tile.id)) && H > 20) {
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
