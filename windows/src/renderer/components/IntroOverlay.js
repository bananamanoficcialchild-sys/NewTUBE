/**
 * Flat single-color v1.17.23 Launch Intro:
 * - Light mode: pure #000000 on pure #ffffff
 * - Dark mode:  pure #ffffff on pure #000000
 * - Gold theme: pure #c5962b on flat #1c1506 (dark) / #fdf5e0 (light)
 * - Concentric outward mini-logos facing away from center
 * - Plays exact Android sfx_launch_intro.wav (skippable on click/key)
 */
export function playIntro({ isDark, isGold, playSound }) {
  const overlay = document.getElementById('intro-overlay');
  const canvas = document.getElementById('intro-canvas');
  if (!overlay || !canvas) return Promise.resolve();

  return new Promise((resolve) => {
    overlay.classList.remove('hidden');
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    };
    resize();

    const bg = isGold ? (isDark ? '#1c1506' : '#fdf5e0') : (isDark ? '#000000' : '#ffffff');
    const fg = isGold ? '#c5962b' : (isDark ? '#ffffff' : '#000000');
    const playCut = bg;

    let audio = null;
    if (playSound) {
      try {
        audio = new Audio('./audio/sfx_launch_intro.wav');
        audio.volume = 0.8;
        audio.play().catch(() => {});
      } catch {}
    }

    const duration = 1850;
    const start = performance.now();
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      overlay.removeEventListener('click', finish);
      window.removeEventListener('keydown', finish);
      if (audio) { try { audio.pause(); } catch {} }
      overlay.style.transition = 'opacity 280ms ease';
      overlay.style.opacity = '0';
      setTimeout(() => {
        overlay.classList.add('hidden');
        overlay.style.opacity = '1';
        overlay.style.transition = '';
        resolve();
      }, 290);
    };

    overlay.addEventListener('click', finish);
    window.addEventListener('keydown', finish, { once: true });

    const drawLogo = (x, y, w, h, rot = 0, alpha = 1) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(rot);
      const r = h * 0.28;
      const hw = w / 2, hh = h / 2;
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(-hw + r, -hh);
      ctx.lineTo(hw - r, -hh);
      ctx.quadraticCurveTo(hw, -hh, hw, -hh + r);
      ctx.lineTo(hw, hh - r);
      ctx.quadraticCurveTo(hw, hh, hw - r, hh);
      ctx.lineTo(-hw + r, hh);
      ctx.quadraticCurveTo(-hw, hh, -hw, hh - r);
      ctx.lineTo(-hw, -hh + r);
      ctx.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
      ctx.closePath();
      ctx.fill();

      // Play cutout triangle
      ctx.fillStyle = playCut;
      ctx.beginPath();
      const tw = w * 0.20;
      const th = h * 0.26;
      ctx.moveTo(-tw * 0.55, -th);
      ctx.lineTo(tw * 1.15, 0);
      ctx.lineTo(-tw * 0.55, th);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const easeOut = (t) => 1 - Math.pow(1 - t, 3);

    const frame = (now) => {
      if (done) return;
      const p = Math.min(1, (now - start) / duration);
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const maxR = Math.hypot(cx, cy) * 1.05;

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Concentric rings of mini-logos radiating outward, facing AWAY from center
      if (p > 0.22) {
        const waveP = Math.min(1, (p - 0.22) / 0.62);
        const waveR = easeOut(waveP) * maxR;
        const ringStep = 76 * dpr;
        const bandW = 190 * dpr;
        const rings = Math.ceil(maxR / ringStep);

        for (let ri = 1; ri <= rings; ri++) {
          const rad = ri * ringStep;
          const distFromWave = Math.abs(rad - waveR);
          if (distFromWave > bandW) continue;
          const a = (1 - distFromWave / bandW) * (1 - waveP * 0.35) * 0.85;
          if (a <= 0.02) continue;
          const count = Math.max(8, Math.round((2 * Math.PI * rad) / (86 * dpr)));
          const offset = (ri % 2) * (Math.PI / count);
          for (let j = 0; j < count; j++) {
            const ang = (j / count) * Math.PI * 2 + offset;
            const mx = cx + Math.cos(ang) * rad;
            const my = cy + Math.sin(ang) * rad;
            const s = (0.72 + 0.38 * (1 - distFromWave / bandW)) * dpr;
            // Face outward away from center
            drawLogo(mx, my, 28 * s, 20 * s, ang, a);
          }
        }
      }

      // Main hero logo landing cleanly (no shading, no outlines)
      const landP = easeOut(Math.min(1, p / 0.34));
      const exitScale = p > 0.78 ? 1 + ((p - 0.78) / 0.22) * 0.14 : 1;
      const scale = (1.65 - 0.65 * landP) * exitScale;
      const dropY = (1 - landP) * (-36 * dpr);
      const heroAlpha = p > 0.82 ? Math.max(0, 1 - (p - 0.82) / 0.18) : Math.min(1, p / 0.14);
      drawLogo(cx, cy + dropY, 132 * scale * dpr, 92 * scale * dpr, 0, heroAlpha);

      if (p < 1) requestAnimationFrame(frame);
      else finish();
    };

    requestAnimationFrame(frame);
  });
}
