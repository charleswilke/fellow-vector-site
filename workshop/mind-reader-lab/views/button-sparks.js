// Adapted from src/components/ButtonSparks.astro for the standalone lab.
// Like the LAIBOR live wires: white-hot contact, amber trails, then falling embers.
const canvas = document.querySelector('.button-sparks');
const ctx = canvas?.getContext('2d');
if (canvas && ctx) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const buttonSelector = '.spark-button:enabled';
  const hovered = new Set();
  const focused = new Set();
  const charges = new Map();
  const outlines = new WeakMap();
  const sparks = [];
  let frame = 0;
  let last = 0;
  let emission = 0;
  let dirty = null;
  const frameInterval = 1000 / 60;
  let dpr = 1;

  const bake = (width, height, paint) => {
    const texture = document.createElement('canvas');
    texture.width = width * 2;
    texture.height = height * 2;
    const textureCtx = texture.getContext('2d');
    textureCtx.scale(2, 2);
    paint(textureCtx);
    return texture;
  };

  const outlinePadding = 32;
  const getOutline = (button, width, height) => {
    const textureWidth = width + outlinePadding * 2;
    const textureHeight = height + outlinePadding * 2;
    const cached = outlines.get(button);
    if (cached?.width === textureWidth * 2 && cached.height === textureHeight * 2) return cached;
    const outline = bake(textureWidth, textureHeight, texture => {
      texture.translate(outlinePadding, outlinePadding);
      texture.strokeStyle = '#ffda90';
      texture.shadowColor = '#ffbd59';
      texture.shadowBlur = 24;
      texture.lineWidth = 1.5;
      texture.beginPath();
      texture.moveTo(8, 0);
      texture.lineTo(width, 0);
      texture.lineTo(width - 8, height);
      texture.lineTo(0, height);
      texture.closePath();
      texture.stroke();
    });
    outlines.set(button, outline);
    return outline;
  };

  // Paint the three spark colors once, including the halo around each streak.
  const sparkTextures = [
    { color: '#fffae4', width: 2, blur: 10 },
    { color: '#ffc45c', width: 1.3, blur: 6 },
    { color: '#ff6c24', width: 1.3, blur: 3 },
  ].map(({ color, width, blur }) => bake(24, 16, texture => {
    texture.strokeStyle = color;
    texture.shadowColor = '#ffad45';
    texture.shadowBlur = blur;
    texture.lineWidth = width;
    texture.beginPath();
    texture.moveTo(8, 8);
    texture.lineTo(16, 8);
    texture.stroke();
  }));

  const hazeTexture = bake(64, 32, texture => {
    texture.scale(32, 16);
    const haze = texture.createRadialGradient(1, 1, 0, 1, 1, 1);
    haze.addColorStop(0, 'rgba(255, 244, 196, 0.13)');
    haze.addColorStop(0.25, 'rgba(255, 189, 89, 0.22)');
    haze.addColorStop(0.55, 'rgba(255, 133, 42, 0.05)');
    haze.addColorStop(1, 'rgba(255, 133, 42, 0)');
    texture.fillStyle = haze;
    texture.fillRect(0, 0, 2, 2);
  });

  const clear = () => {
    if (!dirty) return;
    ctx.clearRect(dirty.left, dirty.top, dirty.right - dirty.left, dirty.bottom - dirty.top);
    dirty = null;
  };
  const include = (left, top, right, bottom) => {
    if (!dirty) dirty = { left, top, right, bottom };
    else {
      dirty.left = Math.min(dirty.left, left);
      dirty.top = Math.min(dirty.top, top);
      dirty.right = Math.max(dirty.right, right);
      dirty.bottom = Math.max(dirty.bottom, bottom);
    }
  };

  const resize = () => {
    // innerWidth includes the scrollbar; the fixed canvas's CSS width does not.
    // Match its displayed bounds so viewport coordinates are never squeezed.
    const { width, height } = canvas.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 1.5);
    const pixelWidth = Math.round(width * scale);
    const pixelHeight = Math.round(height * scale);
    if (canvas.width === pixelWidth && canvas.height === pixelHeight && dpr === scale) return;
    dpr = scale;
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = null;
  };
  new ResizeObserver(() => { if (frame) resize(); }).observe(canvas);

  const spawn = (rect, corner, count, force, leadingX) => {
    for (let i = 0; i < count && sparks.length < 180; i++) {
      // The wipe spits at its top/bottom contacts; impact fans out from the right edge.
      let x, y, angle;
      if (leadingX !== undefined) {
        const top = Math.random() < 0.5;
        const slant = Math.tan(12 * Math.PI / 180) * rect.height / 2;
        x = Math.max(rect.left + 8, Math.min(rect.right - 4, leadingX + (top ? slant : -slant)));
        y = top ? rect.top : rect.bottom;
        angle = top ? -Math.PI / 3 : Math.PI / 3;
      } else {
        y = rect.top + Math.random() * rect.height;
        x = rect.right - corner * ((y - rect.top) / rect.height);
        angle = (Math.random() - 0.5) * 2.2;
      }
      angle += (Math.random() - 0.5) * 1.3;
      const speed = (65 + Math.random() * 150) * force;
      sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        age: 0, life: 0.3 + Math.random() * 0.4 });
    }
  };

  const tick = (now) => {
    frame = 0;
    // A 120/144 Hz display does not need twice the canvas work for this effect.
    if (last && now - last < frameInterval - 0.5) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const dt = last ? Math.min((now - last) / 1000, 0.04) : 1 / 60;
    last = now;
    clear();
    emission += dt * 90;
    const count = Math.floor(emission);
    emission -= count;
    let visibleCharge = false;
    for (const [button, charge] of charges) {
      if (!button.matches(buttonSelector) || (!hovered.has(button) && !focused.has(button))) {
        charges.delete(button);
        continue;
      }
      const rect = button.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight) continue;
      visibleCharge = true;
      // Convert the gradient midpoint from background coordinates to viewport coordinates.
      // Reading it each frame keeps the sparks attached as the wipe eases or reverses.
      const width = button.offsetWidth;
      const scale = rect.width / width;
      const corner = 8 * scale;
      let leadingX = rect.right;
      if (!charge.hit) {
        const fill = getComputedStyle(button, '::after');
        const widthRatio = parseFloat(fill.backgroundSize) / 100;
        const position = parseFloat(fill.backgroundPositionX) / 100;
        leadingX = rect.left + (widthRatio / 2 - position * (widthRatio - 1)) * rect.width;
      }
      const progress = Math.max(0, Math.min(1, (leadingX - rect.left) / rect.width));
      if (!charge.hit && leadingX >= rect.right - 4) {
        charge.hit = true;
        charge.surge = 1;
        spawn(rect, corner, 36, 1.25);
      } else if (!charge.hit && leadingX >= rect.left && count) {
        spawn(rect, corner, count, 0.85, leadingX);
      } else if (charge.hit && count && Math.random() < 0.12) {
        spawn(rect, corner, 1, 0.5);
      }
      charge.surge = Math.max(0, charge.surge - dt * 3);
      const outline = getOutline(button, width, button.offsetHeight);
      const padding = outlinePadding * scale;
      include(rect.left - padding, rect.top - padding, rect.right + padding, rect.bottom + padding);
      ctx.save();
      ctx.globalAlpha = 0.25 + progress * 0.4 + charge.surge * 0.3;
      ctx.drawImage(outline, rect.left - padding, rect.top - padding, rect.width + padding * 2, rect.height + padding * 2);

      if (charge.hit) {
        // Wider, overlapping pulses keep the edge current moving with fewer blits.
        ctx.globalCompositeOperation = 'lighter';
        for (let edge = 0; edge < 2; edge++) {
          const top = edge === 0;
          const left = rect.left + (top ? corner : 0);
          const right = rect.right - (top ? 0 : corner);
          const y = top ? rect.top - 1 : rect.bottom + 1;
          const segments = Math.max(1, Math.ceil((right - left) / 60));
          for (let i = 0; i <= segments; i++) {
            const flow = now * 0.028 - i * 0.9 + edge * 2.4;
            const pulse = 0.7 + Math.sin(flow) * 0.2 + Math.sin(flow * 1.7 + i) * 0.1;
            const taper = Math.sin((i + 0.5) / (segments + 1) * Math.PI);
            const x = left + (right - left) * i / segments;
            const centerY = y + Math.sin(flow * 0.8) * 0.65;
            const radiusX = 28 + pulse * 4;
            const radiusY = 4 + pulse * 2.5;
            ctx.globalAlpha = pulse * taper;
            ctx.drawImage(hazeTexture, x - radiusX, centerY - radiusY, radiusX * 2, radiusY * 2);
          }
        }
        include(rect.left - 33, rect.top - 9, rect.right + 33, rect.bottom + 9);
        if (Math.random() < dt * 3) {
          spawn(rect, corner, 1, 0.3, rect.left + corner + Math.random() * (rect.width - corner * 2));
        }
      }
      ctx.restore();
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = sparks.length - 1; i >= 0; i--) {
      const spark = sparks[i];
      spark.age += dt;
      if (spark.age >= spark.life) {
        sparks[i] = sparks[sparks.length - 1];
        sparks.pop();
        continue;
      }
      spark.vy += 360 * dt;
      spark.vx *= 1 - dt * 1.3;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      const remaining = 1 - spark.age / spark.life;
      const texture = sparkTextures[remaining > 0.65 ? 0 : remaining > 0.3 ? 1 : 2];
      const trailX = spark.vx * 0.035;
      const trailY = spark.vy * 0.035;
      const length = Math.hypot(trailX, trailY);
      if (!length) continue;
      // Use the trail direction as the sprite's horizontal axis.
      const cos = trailX / length * dpr;
      const sin = trailY / length * dpr;
      ctx.setTransform(cos, sin, -sin, cos, spark.x * dpr, spark.y * dpr);
      ctx.globalAlpha = Math.min(1, remaining * 1.8);
      ctx.drawImage(texture, -2 * length, -8, 3 * length, 16);
      const tailX = spark.x - trailX;
      const tailY = spark.y - trailY;
      const margin = length + 8;
      include(Math.min(spark.x, tailX) - margin, Math.min(spark.y, tailY) - margin,
        Math.max(spark.x, tailX) + margin, Math.max(spark.y, tailY) + margin);
    }
    ctx.restore();
    if (visibleCharge || sparks.length) frame = requestAnimationFrame(tick);
    else {
      last = 0; emission = 0;
      canvas.removeAttribute('data-active');
    }
  };

  const wake = () => {
    if (frame || reduced.matches || document.hidden) return;
    resize();
    canvas.setAttribute('data-active', '');
    frame = requestAnimationFrame(tick);
  };
  const reset = () => {
    cancelAnimationFrame(frame);
    frame = 0; last = 0; emission = 0;
    hovered.clear(); focused.clear(); charges.clear(); sparks.length = 0;
    clear();
    canvas.removeAttribute('data-active');
  };
  document.querySelectorAll('.spark-button').forEach(button => {
    button.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch' || button.disabled || reduced.matches) return;
      hovered.add(button);
      if (!charges.has(button)) charges.set(button, { hit: false, surge: 0 });
      wake();
    });
    button.addEventListener('pointerleave', () => hovered.delete(button));
    button.addEventListener('pointercancel', () => hovered.delete(button));
    button.addEventListener('focus', () => {
      if (!button.matches(':focus-visible') || reduced.matches) return;
      focused.add(button);
      if (!charges.has(button)) charges.set(button, { hit: false, surge: 0 });
      wake();
    });
    button.addEventListener('blur', () => focused.delete(button));
  });
  window.addEventListener('resize', reset);
  window.addEventListener('scroll', () => {
    reset();
    // Keyboard focus can scroll its button into view; resume at the new position.
    const button = document.activeElement;
    if (button instanceof HTMLElement && button.matches(`${buttonSelector}:focus-visible`) && !reduced.matches) {
      focused.add(button); charges.set(button, { hit: false, surge: 0 }); wake();
    }
  }, { passive: true });
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', reset);
  reduced.addEventListener('change', reset);
}
