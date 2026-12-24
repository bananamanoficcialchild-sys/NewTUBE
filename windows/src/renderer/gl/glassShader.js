import { WakeTrail, MAX_DROPS } from './wakeTrail.js';

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uGlassiness;
uniform float uStrength;
uniform vec3 uAccent;
uniform float uDark;
uniform int uDropCount;
uniform vec4 uDrops[${MAX_DROPS}];   // xy = px, z = age, w = strength
uniform int uWakeCount;
uniform vec4 uWake[24];              // xy = px, z = age, w = width

void main() {
  vec2 px = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
  float totalWave = 0.0;
  vec2 grad = vec2(0.0);

  // Tap droplet expanding harmonic waves
  for (int i = 0; i < ${MAX_DROPS}; i++) {
    if (i >= uDropCount) break;
    vec4 d = uDrops[i];
    vec2 diff = px - d.xy;
    float dist = length(diff) + 0.001;
    float age = d.z;
    float radius = age * 290.0 * (0.7 + 0.3 * uStrength);
    float env = exp(-age * 2.2) * d.w * exp(-pow((dist - radius) / 42.0, 2.0));
    float osc = sin((dist - radius) * 0.145);
    float w = osc * env;
    totalWave += w;
    grad += (diff / dist) * cos((dist - radius) * 0.145) * env;
  }

  // Continuous Huygens V-wake ribbon along drag path
  for (int i = 1; i < 24; i++) {
    if (i >= uWakeCount) break;
    vec4 a = uWake[i - 1];
    vec4 b = uWake[i];
    vec2 ab = b.xy - a.xy;
    float len2 = max(dot(ab, ab), 0.001);
    float t = clamp(dot(px - a.xy, ab) / len2, 0.0, 1.0);
    vec2 closest = a.xy + ab * t;
    vec2 diff = px - closest;
    float dist = length(diff) + 0.001;
    float age = mix(a.z, b.z, t);
    float spread = 14.0 + age * 110.0;
    float env = exp(-age * 2.6) * mix(a.w, b.w, t) * exp(-pow((dist - spread) / 28.0, 2.0));
    float osc = sin((dist - spread) * 0.18);
    totalWave += osc * env * 0.55;
    grad += (diff / dist) * cos((dist - spread) * 0.18) * env * 0.55;
  }

  float gScale = uGlassiness * uStrength;
  float alpha = clamp(abs(totalWave) * 0.42 * gScale, 0.0, 0.38);
  if (alpha < 0.004) discard;

  // Optical specular & subtle chromatic rim highlight
  vec2 lightDir = normalize(vec2(-0.55, -0.82));
  float spec = pow(max(dot(normalize(grad + vec2(0.0001)), lightDir), 0.0), 3.0);
  vec3 baseTint = mix(vec3(0.08, 0.09, 0.12), vec3(1.0), uDark);
  vec3 col = mix(baseTint, uAccent, 0.32) * (0.65 + 0.85 * spec);

  // Faint chromatic split
  float rim = clamp(length(grad) * 0.85 * gScale, 0.0, 0.45);
  col.r += rim * 0.08;
  col.b += rim * 0.12;

  fragColor = vec4(col, alpha);
}`;

export class GlassShaderOverlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.wake = new WakeTrail();
    this.enabled = true;
    this.glassiness = 0.78;
    this.strength = 1.0;
    this.isDark = true;
    this.accent = [0.88, 0.0, 0.14];
    this.tier = 'high';
    this.rafId = null;
    this.lastTime = 0;
    this.gl = null;
    this.init();
  }

  init() {
    try {
      const gl = this.canvas.getContext('webgl2', {
        alpha: true,
        antialias: false,
        premultipliedAlpha: true,
        powerPreference: 'high-performance'
      });
      if (!gl) return;
      this.gl = gl;

      const vs = this._compile(gl.VERTEX_SHADER, VERT);
      const fs = this._compile(gl.FRAGMENT_SHADER, FRAG);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.warn('[GlassShader] link failed:', gl.getProgramInfoLog(prog));
        this.gl = null;
        return;
      }
      this.prog = prog;

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      this.u = {
        res: gl.getUniformLocation(prog, 'uRes'),
        time: gl.getUniformLocation(prog, 'uTime'),
        glassiness: gl.getUniformLocation(prog, 'uGlassiness'),
        strength: gl.getUniformLocation(prog, 'uStrength'),
        accent: gl.getUniformLocation(prog, 'uAccent'),
        dark: gl.getUniformLocation(prog, 'uDark'),
        dropCount: gl.getUniformLocation(prog, 'uDropCount'),
        drops: gl.getUniformLocation(prog, 'uDrops'),
        wakeCount: gl.getUniformLocation(prog, 'uWakeCount'),
        wake: gl.getUniformLocation(prog, 'uWake')
      };

      this.dropBuf = new Float32Array(MAX_DROPS * 4);
      this.wakeBuf = new Float32Array(24 * 4);
      this.resize();
      window.addEventListener('resize', () => this.resize());
    } catch {
      this.gl = null;
    }
  }

  _compile(type, src) {
    const sh = this.gl.createShader(type);
    this.gl.shaderSource(sh, src);
    this.gl.compileShader(sh);
    return sh;
  }

  resize() {
    if (!this.gl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, this.tier === 'ultra' ? 1.5 : 1.0);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.dpr = dpr;
    this.gl.viewport(0, 0, w, h);
  }

  setConfig({ enabled, glassiness, strength, isDark, accentHex, tier }) {
    if (typeof enabled === 'boolean') this.enabled = enabled;
    if (typeof glassiness === 'number') this.glassiness = glassiness;
    if (typeof strength === 'number') this.strength = strength;
    if (typeof isDark === 'boolean') this.isDark = isDark;
    if (tier) { this.tier = tier; this.resize(); }
    if (accentHex && /^#[0-9a-f]{6}$/i.test(accentHex)) {
      this.accent = [
        parseInt(accentHex.slice(1, 3), 16) / 255,
        parseInt(accentHex.slice(3, 5), 16) / 255,
        parseInt(accentHex.slice(5, 7), 16) / 255
      ];
    }
  }

  pointerDown(x, y) {
    if (!this.enabled || !this.gl || this.tier === 'lite' || this.glassiness <= 0.02 || this.strength <= 0.01) return;
    this.wake.pointerDown(x * this.dpr, y * this.dpr, performance.now() / 1000);
    this._kick();
  }

  pointerMove(x, y) {
    if (!this.enabled || !this.gl || !this.wake.dragging) return;
    this.wake.pointerMove(x * this.dpr, y * this.dpr, performance.now() / 1000);
    this._kick();
  }

  pointerUp() {
    this.wake.pointerUp();
  }

  _kick() {
    if (this.rafId !== null) return;
    this.lastTime = performance.now() / 1000;
    const loop = () => {
      const now = performance.now() / 1000;
      const dt = Math.min(0.05, Math.max(0.001, now - this.lastTime));
      this.lastTime = now;
      this.wake.step(dt, now);
      this._render(now);
      if (this.wake.isIdle()) {
        this.gl.clearColor(0, 0, 0, 0);
        this.gl.clear(this.gl.COLOR_BUFFER_BIT);
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  _render(now) {
    const gl = this.gl;
    if (!gl) return;
    gl.useProgram(this.prog);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.uniform2f(this.u.res, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.u.time, now);
    gl.uniform1f(this.u.glassiness, this.glassiness);
    gl.uniform1f(this.u.strength, this.strength);
    gl.uniform3f(this.u.accent, this.accent[0], this.accent[1], this.accent[2]);
    gl.uniform1f(this.u.dark, this.isDark ? 1.0 : 0.0);

    const dc = this.wake.drops.length;
    this.dropBuf.fill(0);
    for (let i = 0; i < dc; i++) {
      const d = this.wake.drops[i];
      this.dropBuf[i * 4] = d.x;
      this.dropBuf[i * 4 + 1] = d.y;
      this.dropBuf[i * 4 + 2] = now - d.born;
      this.dropBuf[i * 4 + 3] = d.strength;
    }
    gl.uniform1i(this.u.dropCount, dc);
    gl.uniform4fv(this.u.drops, this.dropBuf);

    const wc = this.wake.nodes.length;
    this.wakeBuf.fill(0);
    for (let i = 0; i < wc; i++) {
      const n = this.wake.nodes[i];
      this.wakeBuf[i * 4] = n.x;
      this.wakeBuf[i * 4 + 1] = n.y;
      this.wakeBuf[i * 4 + 2] = now - n.born;
      this.wakeBuf[i * 4 + 3] = n.width;
    }
    gl.uniform1i(this.u.wakeCount, wc);
    gl.uniform4fv(this.u.wake, this.wakeBuf);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
