import type { Biome } from './levels';
import { drawGlow } from './fx';
import { mulberry32, TAU, rgba, clamp } from './util';

interface Star {
  a: number;      // angle
  d: number;      // distance factor 0..1
  size: number;
  tw: number;     // twinkle phase
  speed: number;
}

interface Mote {
  x: number; y: number;
  vx: number; vy: number;
  size: number;
}

/**
 * Layered parallax background:
 *  - deep radial wash
 *  - three drifting nebula lobes (additive)
 *  - twinkling starfield on a slow rotation
 *  - concentric arena rings + radial ticks
 *  - vignette
 */
export class Background {
  private stars: Star[] = [];
  private motes: Mote[] = [];
  private rnd = mulberry32(20251213);
  w = 0;
  h = 0;
  cx = 0;
  cy = 0;
  R = 1;
  time = 0;

  constructor() {
    for (let i = 0; i < 150; i++) {
      this.stars.push({
        a: this.rnd() * TAU,
        d: 0.25 + this.rnd() * 1.0,
        size: 0.6 + this.rnd() * 1.7,
        tw: this.rnd() * TAU,
        speed: 0.05 + this.rnd() * 0.13,
      });
    }
    for (let i = 0; i < 34; i++) {
      this.motes.push({
        x: this.rnd(), y: this.rnd(),
        vx: (this.rnd() - 0.5) * 0.012,
        vy: -0.008 - this.rnd() * 0.02,
        size: 1 + this.rnd() * 2.4,
      });
    }
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cx = w / 2;
    this.cy = h / 2;
    this.R = Math.min(w * 0.46, h * 0.335);
  }

  update(dt: number) {
    this.time += dt;
    for (const s of this.stars) s.a += s.speed * dt * 0.16;
    for (const m of this.motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -0.05) { m.y = 1.05; m.x = this.rnd(); }
      if (m.x < -0.05) m.x = 1.05;
      if (m.x > 1.05) m.x = -0.05;
    }
  }

  draw(ctx: CanvasRenderingContext2D, biome: Biome, pulse = 0, depth = 1) {
    const { w, h, cx, cy, R } = this;
    const t = this.time;

    // deep wash
    const wash = ctx.createRadialGradient(cx, cy * 0.92, 0, cx, cy, Math.max(w, h) * 0.85);
    wash.addColorStop(0, biome.bg2);
    wash.addColorStop(0.45, biome.bg);
    wash.addColorStop(1, '#000000');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);

    // nebula lobes
    ctx.globalCompositeOperation = 'lighter';
    const lobes = [
      { r: R * 1.55, a: 0.10, p: 0, col: biome.accent },
      { r: R * 1.15, a: 0.09, p: 2.1, col: biome.accent2 },
      { r: R * 0.9, a: 0.07, p: 4.3, col: biome.motes },
    ];
    for (const l of lobes) {
      const yy = cy + Math.sin(t * 0.19 + l.p) * R * 0.34;
      const xx = cx + Math.cos(t * 0.15 + l.p) * R * 0.42;
      drawGlow(ctx, l.col, xx, yy, l.r * (1 + pulse * 0.05), l.a * (0.75 + Math.sin(t * 0.5 + l.p) * 0.25));
    }
    ctx.globalCompositeOperation = 'source-over';

    // stars
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.stars) {
      const dist = s.d * R * 1.75;
      const x = cx + Math.cos(s.a) * dist;
      const y = cy + Math.sin(s.a) * dist * 0.98;
      const tw = 0.45 + 0.55 * Math.sin(t * 1.5 + s.tw);
      ctx.globalAlpha = tw * 0.75 * depth;
      ctx.fillStyle = '#ffffff';
      const sz = s.size * (0.7 + tw * 0.5);
      ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // dust motes
    ctx.globalCompositeOperation = 'lighter';
    for (const m of this.motes) {
      drawGlow(ctx, biome.motes, m.x * w, m.y * h, m.size * 4, 0.16);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** Arena machinery: rings, ticks, inner glow. Drawn behind entities. */
  drawArena(ctx: CanvasRenderingContext2D, biome: Biome, shieldR: number, pulse: number) {
    const { cx, cy, R } = this;
    const t = this.time;

    // lift the interior off pure black so entities read against it
    const inner = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    inner.addColorStop(0, rgba(biome.accent, 0.07 + pulse * 0.06));
    inner.addColorStop(0.6, rgba(biome.accent, 0.03));
    inner.addColorStop(1, rgba(biome.accent, 0));
    ctx.fillStyle = inner;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // outer boundary
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.strokeStyle = rgba(biome.accent, 0.16 + pulse * 0.12);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // second ring
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.995, 0, TAU);
    ctx.strokeStyle = rgba(biome.accent2, 0.06);
    ctx.lineWidth = 6;
    ctx.stroke();

    // dashed rotating ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.09);
    ctx.beginPath();
    ctx.setLineDash([R * 0.05, R * 0.045]);
    ctx.arc(0, 0, R * 0.9, 0, TAU);
    ctx.strokeStyle = rgba(biome.accent, 0.15);
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    // counter-rotating tick ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-t * 0.16);
    const ticks = 60;
    for (let i = 0; i < ticks; i++) {
      const a = (i / ticks) * TAU;
      const inner = i % 5 === 0 ? 0.955 : 0.975;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * inner, Math.sin(a) * R * inner);
      ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
      ctx.strokeStyle = rgba(biome.accent2, i % 5 === 0 ? 0.22 : 0.1);
      ctx.lineWidth = i % 5 === 0 ? 1.6 : 1;
      ctx.stroke();
    }
    ctx.restore();

    // shield orbit guide
    ctx.beginPath();
    ctx.arc(cx, cy, shieldR, 0, TAU);
    ctx.setLineDash([3, 9]);
    ctx.strokeStyle = rgba(biome.core, 0.12);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
  }

  drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength = 0.85) {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.78);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${clamp(strength, 0, 1)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}
