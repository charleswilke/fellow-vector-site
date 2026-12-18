// A tiny, fixed-resolution broadcast landscape. The ridge lines and reflections
// use a fixed seed so the same landscape returns between questions.
function paintValley(ctx, width, height) {
  // Anchor the mast and the sunset on the right. The projector has a longer
  // stretch of forest to the left behind its paper ticket.
  const left = width - 384;
  let seed = 137;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function rect(x, y, w, h, ink) {
    ctx.fillStyle = ink;
    ctx.fillRect(left + Math.floor(x), Math.floor(y), w, h);
  }
  const shore = 120;
  const sunset = ctx.createLinearGradient(0, 0, 0, height);
  for (const [offset, color] of [
    [0, '#191416'], [.22, '#382129'], [.43, '#a44932'], [.61, '#f79241'],
    [.7, '#ffd076'], [.71, '#cb6238'], [1, '#41202a'],
  ]) sunset.addColorStop(offset, color);
  rect(-left, 0, width, height, sunset);

  const stars = [];
  for (let n = 0; n < 102; n++) {
    const x = 4 + Math.floor(random() * (width - 8)) - left;
    const y = 5 + Math.floor(random() * 62);
    // Leave the projector's URL and workshop word on uninterrupted sky.
    if (left && y < 29 && x < 278) continue;
    rect(x, y, 1, 1, random() > .75 ? '#f4ce8d' : '#dfac805e');
    if (n % 8 === 0) stars.push([x + left, y]);
  }
  const sun = 145;
  const halo = ctx.createRadialGradient(left + sun, 92, 12, left + sun, 92, 92);
  halo.addColorStop(0, '#ffb32e96');
  halo.addColorStop(1, '#ff8d2700');
  rect(-left, 0, width, shore, halo);
  for (let y = -31; y <= 31; y++) {
    if (y > 0 && (y % 5 === 0 || (y > 10 && y % 5 === 1))) continue;
    const r = Math.round(Math.sqrt(31 ** 2 - y ** 2));
    rect(sun - r, 91 + y, 2 * r + 1, 1, y < 0 ? '#ffe296' : '#ffd06c');
  }
  for (let i = 0; i < 24; i++) {
    const x = random() * width - left;
    const y = 51 + random() * 41;
    rect(x, y, 6 + Math.floor(random() * 44), 1, '#ffbb6b48');
    rect(x + 4, y - 2, 4 + Math.floor(random() * 16), 1, '#ffbb6b2a');
  }

  function pine(x, y, size, ink) {
    rect(x, y - size, 1, size, ink);
    for (let h = 2; h < size - 1; h++) {
      const r = Math.floor(h * .21 * (.55 + random() * .65));
      rect(x - r, y - size + h, r * 2 + 1, 1, ink);
    }
  }
  function ridge(points, bottom, ink, trees = 0) {
    if (left && points[0][0] === 0) points.unshift([-left, points[0][1] - 9]);
    let noise = 0;
    for (let i = 1; i < points.length; i++) {
      const [start, y] = points[i - 1];
      const [end, nextY] = points[i];
      for (let x = start; x < end; x++) {
        noise = noise * .8 + random() * 1.6 - .8;
        const top = Math.round(y + (nextY - y) * (x - start) / (end - start) + noise);
        if (top >= bottom) continue;
        rect(x, top, 1, bottom - top, ink);
        if (trees && random() < .42) pine(x, top + 2, Math.round(3 + random() * trees), ink);
      }
    }
  }
  ridge([[0,75],[70,91],[98,81],[112,89],[124,86],[156,103],[184,92],[203,79],[218,87],[260,70],[384,91]], shore, '#ba5535');
  ridge([[0,60],[42,81],[65,77],[117,101],[131,97],[162,112],[190,102],[212,96],[248,87],[261,93],[384,45]], shore, '#843932');
  ridge([[0,81],[51,87],[96,106],[124,110],[152,119],[190,112],[209,114],[276,86],[384,80]], shore, '#562933', 3);

  const ripples = [];
  for (let y = shore; y < height; y++) {
    const spread = 18 + (y - shore) * .65;
    for (let i = 0; i < 24; i++) {
      const x = random() * 300;
      const w = 2 + Math.floor(random() * 15);
      rect(x, y, w, 1, random() > .5 ? '#28142655' : '#fda65338');
      if (Math.abs(x - sun) < spread && random() > .3) {
        rect(x, y, w, 1, '#f7a448');
        if (random() > .5) ripples.push([left + x, y, w]);
      }
    }
  }
  // Cache the near banks and trees on a transparent layer above the animated water.
  const foreground = document.createElement('canvas');
  foreground.width = width;
  foreground.height = height;
  ctx = foreground.getContext('2d');
  ridge([[0,87],[38,105],[75,111],[115,125]], 126, '#381f28', 12);
  ridge([[174,131],[224,115],[261,107],[285,93],[325,95],[384,72]], 132, '#351d24', 8);
  const dark = '#180f16';
  ridge([[0,119],[48,134],[61,145],[123,171]], height, dark, 19);
  ridge([[149,173],[217,146],[245,126],[281,92],[310,89],[330,95],[384,79]], height, dark, 12);
  for (const [x, y, h] of [[4,144,76],[18,139,49],[36,144,59],[48,155,38],[67,159,31],
    [210,158,29],[225,156,46],[239,142,33],[346,111,49],[365,98,42],[378,101,65]]) pine(x, y, h, dark);

  for (let i = -left; i < 0; i += 9) pine(i, 132, Math.floor(40 + random() * 45), dark);

  // Lattice mast and the lit windows of the transmitter shed.
  const x = 294;
  for (let h = 0; h <= 66; h++) {
    const w = Math.round(1 + h * .14);
    const brace = Math.round(w * (2 * (h % 12) / 12 - 1));
    for (const dx of [-w, w, brace, -brace]) rect(x + dx, 25 + h, 1, 1, dark);
    if (h % 12 === 0) rect(x - w - 1, 25 + h, w * 2 + 3, 1, dark);
  }
  rect(x, 16, 1, 14, dark);
  rect(x - 4, 27, 9, 2, dark);
  rect(x - 6, 39, 13, 1, dark);
  rect(280, 89, 40, 8, dark);
  rect(308, 79, 19, 14, dark);
  rect(306, 78, 23, 2, dark);
  for (const dx of [311,315,321]) rect(dx, 82, 2, 3, '#ffb351');
  return { stars, ripples, foreground, beacon: [left + x, 16] };
}

export function standbyScene(canvas) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = canvas.getContext('2d');
  let scene, background, timer;
  function paint() {
    const t = motion.matches ? 0 : performance.now() / 1000;
    ctx.putImageData(background, 0, 0);
    ctx.fillStyle = '#ffe5a6';
    scene.stars.forEach(([x, y], i) => {
      if (Math.cos(t * 1.3 + i * 4) > .92) {
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillRect(x, y - 1, 1, 3);
      }
    });
    scene.ripples.forEach(([x, y, w], i) => {
      if (Math.sin(t * 1.6 + i * 7) > .45) ctx.fillRect(x, y, w, 1);
    });
    ctx.drawImage(scene.foreground, 0, 0);
    const [x, y] = scene.beacon;
    ctx.shadowBlur = 7;
    ctx.shadowColor = '#ff6e22';
    ctx.fillStyle = t % 3.5 < .7 ? '#ffe9a4' : '#ff5c30';
    ctx.fillRect(x - 1, y - 1, 3, 3);
    ctx.shadowBlur = 0;
  }
  function sync() {
    clearInterval(timer);
    if (canvas.hidden || document.hidden || !ctx) return;
    if (!scene) {
      scene = paintValley(ctx, canvas.width, canvas.height);
      background = ctx.getImageData(0, 0, canvas.width, canvas.height);
    }
    paint();
    if (!motion.matches) timer = setInterval(paint, 250);
  }
  motion.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  return visible => {
    const hidden = !visible;
    if (canvas.hidden === hidden) return;
    canvas.hidden = hidden;
    sync();
  };
}
