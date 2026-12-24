/**
 * Continuous Huygens V-wake water-ripple solver (mirrors Android LiquidWakeTrail.java).
 * Isolated taps spawn expanding circular droplets; pointer drags weld into a
 * continuous wake ribbon whose nodes gently advect with drag velocity.
 */
export const MAX_NODES = 24;
export const MAX_DROPS = 6;

export class WakeTrail {
  constructor() {
    this.nodes = [];
    this.drops = [];
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.velX = 0;
    this.velY = 0;
  }

  pointerDown(x, y, now) {
    this.dragging = true;
    this.lastX = x;
    this.lastY = y;
    this.velX = 0;
    this.velY = 0;
    // Drop impact circle
    this.drops.push({ x, y, born: now, strength: 1.0, vx: 0, vy: 0 });
    if (this.drops.length > MAX_DROPS) this.drops.shift();
    this.nodes.push({ x, y, born: now, vx: 0, vy: 0, width: 1.0, head: true });
    if (this.nodes.length > MAX_NODES) this.nodes.shift();
  }

  pointerMove(x, y, now) {
    if (!this.dragging) return;
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    const dist = Math.hypot(dx, dy);
    if (dist < 10) return;

    const dt = 0.016;
    this.velX = this.velX * 0.65 + (dx / dt) * 0.35;
    this.velY = this.velY * 0.65 + (dy / dt) * 0.35;

    for (const n of this.nodes) n.head = false;
    this.nodes.push({
      x,
      y,
      born: now,
      vx: this.velX * 0.06,
      vy: this.velY * 0.06,
      width: Math.min(1.6, 0.8 + dist / 48),
      head: true
    });
    if (this.nodes.length > MAX_NODES) this.nodes.shift();
    this.lastX = x;
    this.lastY = y;
  }

  pointerUp() {
    this.dragging = false;
    for (const n of this.nodes) n.head = false;
  }

  scrollImpulse(dx, dy, now, viewportW, viewportH) {
    const mag = Math.min(1.0, Math.hypot(dx, dy) / 260);
    if (mag < 0.08) return;
    this.drops.push({
      x: viewportW * 0.5,
      y: dy > 0 ? viewportH * 0.82 : viewportH * 0.18,
      born: now,
      strength: mag * 0.55,
      vx: dx * 0.12,
      vy: -dy * 0.15
    });
    if (this.drops.length > MAX_DROPS) this.drops.shift();
  }

  step(dt, now) {
    const maxAge = 1.65;
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.vx *= Math.pow(0.28, dt);
      n.vy *= Math.pow(0.28, dt);
      if ((now - n.born) > maxAge) this.nodes.splice(i, 1);
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= Math.pow(0.2, dt);
      d.vy *= Math.pow(0.2, dt);
      if ((now - d.born) > 1.8) this.drops.splice(i, 1);
    }
  }

  isIdle() {
    return this.nodes.length === 0 && this.drops.length === 0;
  }
}
