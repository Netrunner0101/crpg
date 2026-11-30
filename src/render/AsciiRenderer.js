/**
 * The classic top-down view: one glyph per tile. Draws a scene (see scene.js).
 *
 *   const r = new AsciiRenderer(canvas);
 *   r.setScene(scene);           // draws immediately
 *   r.pick(ev.clientX, ev.clientY) → { x, y }
 */
export class AsciiRenderer {
  constructor(canvas, { tile = 24 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tile = tile;
    this.scene = null;
    this.hover = null;
    this.kind = 'ascii';
  }

  setScene(scene) {
    this.scene = scene;
    this.draw();
  }

  setHover(cell) {
    this.hover = cell;
    this.draw();
  }

  draw() {
    const s = this.scene;
    if (!s) return;
    const T = this.tile;
    const { canvas, ctx } = this;
    if (canvas.width !== s.width * T) canvas.width = s.width * T;
    if (canvas.height !== s.height * T) canvas.height = s.height * T;
    canvas.style.width = '';
    canvas.style.height = '';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `${T - 4}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        const t = s.tileAt(x, y) ?? { passable: false, glyph: ' ' };
        ctx.fillStyle = t.passable ? '#1b1714' : '#0b0908';
        ctx.fillRect(x * T, y * T, T, T);
        // raised ground is lighter, with its level in the corner
        const lvl = s.heightAt?.(x, y) ?? 0;
        if (lvl) { ctx.fillStyle = `rgba(255,236,200,${Math.min(0.3, lvl * 0.05)})`; ctx.fillRect(x * T, y * T, T, T); }
        ctx.fillStyle = t.color ?? '#4a4038';
        ctx.fillText(t.glyph ?? '?', x * T + T / 2, y * T + T / 2 + 1);
        if (lvl) {
          ctx.save(); ctx.font = `${Math.max(8, T / 2.6)}px ui-monospace, monospace`; ctx.fillStyle = '#e0c070';
          ctx.fillText(String(lvl), x * T + T - 5, y * T + 6); ctx.restore();
        }
      }
    }
    // decor: a small dot so it can be seen and erased
    for (const d of s.decor ?? []) {
      ctx.fillStyle = 'rgba(140,200,120,0.75)';
      ctx.fillRect(d.x * T + 3, d.y * T + T - 6, 3, 3);
    }
    for (const o of s.overlays ?? []) {
      if (o.kind === 'zone' || o.kind === 'area') {
        ctx.fillStyle = o.kind === 'zone' ? 'rgba(224,90,74,0.18)' : 'rgba(92,196,106,0.18)';
        ctx.fillRect(o.x * T, o.y * T, o.w * T, o.h * T);
        ctx.strokeStyle = o.kind === 'zone' ? '#e05a4a' : '#5cc46a';
        ctx.strokeRect(o.x * T + 0.5, o.y * T + 0.5, o.w * T - 1, o.h * T - 1);
      } else if (o.kind === 'exit') {
        ctx.fillStyle = '#3a2f22'; ctx.fillRect(o.x * T, o.y * T, T, T);
        ctx.fillStyle = '#f1c40f'; ctx.fillText('>', o.x * T + T / 2, o.y * T + T / 2 + 1);
      }
    }
    for (const p of s.path ?? []) {
      ctx.fillStyle = 'rgba(224,160,64,0.35)';
      ctx.fillRect(p.x * T + T / 2 - 3, p.y * T + T / 2 - 3, 6, 6);
    }
    for (const e of s.entities) {
      const { x, y } = e;
      ctx.fillStyle = '#1b1714';
      ctx.fillRect(x * T, y * T, T, T);
      const ring = e.active ? '#e0a040' : e.target ? '#e05a4a' : e.kind === 'start' ? '#e0a040' : null;
      if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = 2; ctx.strokeRect(x * T + 1, y * T + 1, T - 2, T - 2); ctx.lineWidth = 1; }
      ctx.fillStyle = e.color ?? '#fff';
      ctx.fillText(e.glyph ?? '?', x * T + T / 2, y * T + T / 2 + 1);
      if (e.hp !== null && e.hp !== undefined) {
        ctx.fillStyle = '#000'; ctx.fillRect(x * T + 2, y * T + T - 4, T - 4, 3);
        ctx.fillStyle = e.hp > 0.5 ? '#5cc46a' : e.hp > 0.25 ? '#e0a040' : '#e05a4a';
        ctx.fillRect(x * T + 2, y * T + T - 4, (T - 4) * e.hp, 3);
      }
    }
    if (this.hover && this.hover.x >= 0 && this.hover.y >= 0 && this.hover.x < s.width && this.hover.y < s.height) {
      ctx.strokeStyle = 'rgba(232,220,200,0.6)';
      ctx.strokeRect(this.hover.x * T + 0.5, this.hover.y * T + 0.5, T - 1, T - 1);
    }
    if (this.hover?.rect) {
      const r = this.hover.rect;
      ctx.strokeStyle = '#e0a040';
      ctx.strokeRect(r.x * T, r.y * T, r.w * T, r.h * T);
    }
  }

  /** Client (mouse) coordinates → grid cell. */
  pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const T = this.tile;
    return {
      x: Math.floor(((clientX - r.left) * (this.canvas.width / r.width)) / T),
      y: Math.floor(((clientY - r.top) * (this.canvas.height / r.height)) / T),
    };
  }

  destroy() {}
}
