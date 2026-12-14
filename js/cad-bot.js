/**
 * Faithful Three.js procedural CAD model of the 4WD RoboSoccer Bot
 * extracted from the user's CAD specification (units: mm, Y-up, +X forward).
 */

export function createRoboSoccerBot(THREE, initialLabel = 'IKS ROBOSOCCER') {
  const PI = Math.PI;

  const M = (c, o) =>
    new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.55, metalness: 0.1 }, o));

  const m = {
    plate: M(0x6fb0dc, { transparent: true, opacity: 0.9, roughness: 0.3 }),
    brass: M(0xc9a227, { metalness: 0.8, roughness: 0.3 }),
    rub: M(0x1d1d1f, { roughness: 0.9 }),
    hub: M(0xb8c0c8, { metalness: 0.6 }),
    yel: M(0xf2c200),
    steel: M(0x9aa5b1, { metalness: 0.7, roughness: 0.35 }),
    blk: M(0x1a1a1c),
    sil: M(0xd5dbe1, { metalness: 0.8, roughness: 0.3 }),
    teal: M(0x00878f),
    blue: M(0x1d5fbf),
    red: M(0xc0392b),
    org: M(0xff7a1a, { roughness: 0.4 }),
    cell: M(0x2f8f5b),
    pcb: M(0xb02222),
    wht: M(0xf4f4f4, { roughness: 0.4 }),
    led: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    }),
  };

  const edge = new THREE.LineBasicMaterial({ color: 0x123a5c, transparent: true, opacity: 0.55 });

  function mk(g, mt, par, pr, x = 0, y = 0, z = 0) {
    const o = new THREE.Mesh(g, mt);
    o.position.set(x, y, z);
    o.userData.printable = !!pr;
    o.castShadow = true;
    o.receiveShadow = true;
    par.add(o);
    return o;
  }

  const B = (w, h, d, mt, x, y, z, par, pr) =>
    mk(new THREE.BoxGeometry(w, h, d), mt, par, pr, x, y, z);

  function Cy(r, h, mt, x, y, z, par, ax, seg, pr) {
    const g = new THREE.CylinderGeometry(r, r, h, seg || 24);
    if (ax === 'z') g.rotateX(PI / 2);
    if (ax === 'x') g.rotateZ(PI / 2);
    return mk(g, mt, par, pr, x, y, z);
  }

  const edges = (o) => o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 20), edge));

  const root = new THREE.Group();
  const parts = [];
  function part(l, o) {
    const g = new THREE.Group();
    root.add(g);
    parts.push({ g, l, o });
    return g;
  }

  const low = part('chassis', [0, 0, 0]);
  const le = part('elec', [0, 35, 0]);
  const sta = part('chassis', [0, 65, 0]);
  const up = part('chassis', [0, 120, 0]);
  const ue = part('elec', [0, 155, 0]);
  const drv = part('wheels', [0, -50, 0]);
  const sc = part('scoop', [55, 0, 0]);

  // 2D helpers (x, z world -> shape x, -z)
  const pth = (pts) => {
    const p = new THREE.Path();
    pts.forEach(([x, z], i) => (i ? p.lineTo(x, -z) : p.moveTo(x, -z)));
    p.closePath();
    return p;
  };
  const ngon = (cx, cz, r, n, a0 = 0) =>
    [...Array(n)].map((_, i) => [cx + r * Math.cos(a0 + (i * 2 * PI) / n), cz + r * Math.sin(a0 + (i * 2 * PI) / n)]);

  function plateGeo(holes) {
    const L = 180,
      W = 140,
      c = 12,
      s = new THREE.Shape();
    s.moveTo(-L / 2 + c, -W / 2);
    s.lineTo(L / 2 - c, -W / 2);
    s.lineTo(L / 2, -W / 2 + c);
    s.lineTo(L / 2, W / 2 - c);
    s.lineTo(L / 2 - c, W / 2);
    s.lineTo(-L / 2 + c, W / 2);
    s.lineTo(-L / 2, W / 2 - c);
    s.lineTo(-L / 2, -W / 2 + c);
    s.closePath();
    holes.forEach((h) => s.holes.push(pth(h)));
    const g = new THREE.ExtrudeGeometry(s, { depth: 4, bevelEnabled: false, curveSegments: 12 });
    g.rotateX(-PI / 2);
    return g;
  }

  const SP = [
    [-75, -55],
    [-75, 55],
    [75, -55],
    [75, 55],
  ];
  const sHoles = SP.map(([x, z]) => ngon(x, z, 1.7, 16));

  // Lower deck: honeycomb + servo slot
  const lh = [...sHoles, [[60, -6.5], [84, -6.5], [84, 6.5], [60, 6.5]]];
  const Rh = 6.5,
    P = Rh + 1.8,
    H3 = Math.sqrt(3) * P;
  for (let i = -8; i <= 8; i++) {
    for (let j = -8; j <= 8; j++) {
      const x = i * 1.5 * P;
      const z = j * H3 + (i & 1 ? H3 / 2 : 0);
      if (Math.abs(x) > 76 || Math.abs(z) > 57) continue;
      if (SP.some(([a, b]) => Math.hypot(a - x, b - z) < 11) || (x > 50 && Math.abs(z) < 13)) continue;
      lh.push(ngon(x, z, Rh, 6));
    }
  }
  const lp = mk(plateGeo(lh), m.plate, low, 1, 0, 46, 0);
  edges(lp);

  // Upper deck: lotus / chakra vents
  const uh = [...sHoles],
    cx = 48;
  const petal = (a, r0, r1, hw) => {
    const u = [],
      l = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8,
        s = r0 + (r1 - r0) * t,
        h = hw * Math.sin(PI * t);
      const p = (q) => [cx + s * Math.cos(a) - q * Math.sin(a), s * Math.sin(a) + q * Math.cos(a)];
      u.push(p(h));
      if (k > 0 && k < 8) l.unshift(p(-h));
    }
    return u.concat(l);
  };
  for (let i = 0; i < 12; i++) uh.push(petal((i * PI) / 6, 15, 28, 3));
  for (let i = 0; i < 8; i++) uh.push(petal((i * PI) / 4 + PI / 8, 5, 12, 2.2));
  uh.push(ngon(cx, 0, 2.2, 16));
  const up_p = mk(plateGeo(uh), m.plate, up, 1, 0, 90, 0);
  edges(up_p);

  // Embossed text (stroke font, grid 2x4)
  const F = {
    A: '0003 0314 1423 2300 0222',
    B: '0004 0414 1423 2312 1202 1221 2110 1000',
    C: '2314 1403 0301 0110 1021',
    D: '0004 0414 1423 2321 2110 1000',
    E: '0004 0424 0222 0020',
    F: '0004 0424 0222',
    G: '2314 1403 0301 0110 1021 2122 2212',
    H: '0004 2024 0222',
    I: '1004 0424 0020',
    J: '2421 2110 1001',
    K: '0004 0224 0220',
    L: '0004 0020',
    M: '0004 0412 1224 2420',
    N: '0004 2024 0420',
    O: '0004 2024 0020 0424',
    P: '0004 0424 2422 2202',
    Q: '0004 2024 0020 0424 1120',
    R: '0004 0424 2422 2202 1220',
    S: '0424 0402 0222 2220 0020',
    T: '0424 1004',
    U: '0400 2420 0020',
    V: '0410 1024',
    W: '0400 2420 0012 1220',
    X: '0420 0024',
    Y: '0412 2412 1210',
    Z: '0424 2400 0020',
    '0': '0004 2024 0020 0424',
    '1': '1004 0314 0020',
    '2': '0424 2422 2202 0200 0020',
    '3': '0424 2420 0222 0020',
    '4': '0402 0222 2420',
    '5': '0424 0402 0222 2220 0020',
    '6': '0004 0020 2022 2202 0424',
    '7': '0424 2400',
    '8': '0004 2024 0020 0424 0222',
    '9': '0424 0402 2024 0222 0020',
    '/': '0024',
    '[': '1404 0400 0010',
    ']': '1424 2420 2010',
    '-': '0222',
    '.': '1011',
  };
  const tg = new THREE.Group();
  up.add(tg);
  function setLabel(s) {
    while (tg.children.length) {
      const c = tg.children.pop();
      c.geometry.dispose();
    }
    s = (s || '').toUpperCase();
    if (!s.length) return;
    const u = Math.min(1.3, 90 / (s.length * 3.2)),
      pi = 3.2 * u,
      t = Math.max(0.8, 0.65 * u),
      w = s.length * pi - 1.2 * u,
      x0 = -5 - w / 2,
      z0 = 45;
    [...s].forEach((ch, i) =>
      (F[ch] || '')
        .split(' ')
        .filter(Boolean)
        .forEach((q) => {
          const x1 = x0 + i * pi + q[0] * u,
            z1 = z0 - q[1] * u,
            x2 = x0 + i * pi + q[2] * u,
            z2 = z0 - q[3] * u,
            len = Math.hypot(x2 - x1, z2 - z1);
          const o = mk(new THREE.BoxGeometry(len + t, 0.8, t), m.plate, tg, 1, (x1 + x2) / 2, 94.4, (z1 + z2) / 2);
          o.rotation.y = Math.atan2(-(z2 - z1), x2 - x1);
        })
    );
  }
  setLabel(initialLabel);

  // Standoffs + screws
  SP.forEach(([x, z]) => {
    Cy(3, 40, m.brass, x, 70, z, sta, 'y', 6);
    Cy(2.8, 1.8, m.steel, x, 94.9, z, sta, 'y', 16);
    Cy(2.8, 1.8, m.steel, x, 45.1, z, sta, 'y', 16);
  });

  // Drivetrain with individually rotatable wheel groups
  const wheels = { fl: null, fr: null, rl: null, rr: null };
  [-55, 55].forEach((x) =>
    [-1, 1].forEach((s) => {
      B(22, 22, 40, m.yel, x, 32.5, s * 50, drv);
      Cy(3, 26, m.steel, x, 32.5, s * 83, drv, 'z', 16);
      B(24, 2, 25, m.steel, x, 45, s * 57.5, drv, 1);
      B(24, 22, 2, m.steel, x, 35, s * 69, drv, 1);

      const wz = s * 84.5;
      const wg = new THREE.Group();
      wg.position.set(x, 32.5, wz);
      drv.add(wg);

      Cy(30, 25, m.rub, 0, 0, 0, wg, 'z', 40);
      Cy(12, 27, m.hub, 0, 0, 0, wg, 'z', 24);
      Cy(3.4, 29, m.steel, 0, 0, 0, wg, 'z', 12);
      for (let k = 0; k < 20; k++) {
        const a = (k * PI) / 10;
        const o = B(2.5, 10, 25, m.rub, 31.25 * Math.cos(a), 31.25 * Math.sin(a), 0, wg);
        o.rotation.z = a;
      }

      if (x > 0 && s < 0) wheels.fl = wg;
      if (x > 0 && s > 0) wheels.fr = wg;
      if (x < 0 && s < 0) wheels.rl = wg;
      if (x < 0 && s > 0) wheels.rr = wg;
    })
  );

  // Front scoop: two curved halves leaving a 26 mm kicker gap
  function half(sg) {
    const f = [],
      b = [];
    for (let i = 0; i <= 10; i++) {
      const z = 13 + (47 * i) / 10,
        xf = 100 + 25 * (z / 60) ** 2;
      f.push([xf, sg * z]);
      b.unshift([xf - 3, sg * z]);
    }
    const s = new THREE.Shape();
    f.concat(b).forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 45, bevelEnabled: false });
    g.rotateX(-PI / 2);
    const o = mk(g, m.org, sc, 1, 0, 10, 0);
    edges(o);
  }
  half(1);
  half(-1);
  [-30, -18, 18, 30].forEach((z) => B(22, 3, 14, m.org, 93, 51.5, z, sc, 1));

  // Kicker servo (hangs through deck slot) + pivoted kicker arm
  B(22.5, 22.5, 12, m.blue, 72, 40.75, 0, sc);
  B(32.5, 2.5, 12, m.blue, 72, 51.25, 0, sc);
  const kickerPivot = new THREE.Group();
  kickerPivot.position.set(68, 27.75, 0);
  sc.add(kickerPivot);
  Cy(5, 3.5, m.wht, 0, 0, 0, kickerPivot, 'y', 20);
  B(27, 3.5, 7, m.org, 13.5, 0, 0, kickerPivot, 1);

  // Lower electronics (Li-ion pack + L298N motor driver)
  B(77, 12, 38, m.blk, -38, 56, 0, le);
  [-10, 10].forEach((z) => {
    Cy(9, 65, m.cell, -38, 62, z, le, 'x', 24);
    Cy(8, 1, m.sil, -70.8, 62, z, le, 'x', 20);
  });
  B(43, 1.6, 43, m.pcb, 28, 56, 0, le);
  B(22, 24, 14, m.blk, 28, 69, 0, le);
  [-1, 1].forEach((s) => B(30, 10, 8, m.blue, 28, 61, s * 19, le));
  B(8, 8, 8, m.sil, 40, 61, 0, le);

  // Upper electronics (Arduino Uno + HC-05 Bluetooth + Rocker switch)
  const ar = new THREE.Group();
  ar.position.set(-20, 98, 0);
  ue.add(ar);
  B(68.6, 1.6, 53.4, m.teal, 0, 0, 0, ar);
  B(16, 11, 12, m.sil, -30, 6.3, -14, ar);
  B(14, 11, 9, m.blk, -30, 6.3, 16, ar);
  [-24.5, 24.5].forEach((z) => B(60, 8.5, 2.54, m.blk, 2, 5.05, z, ar));
  B(35, 7, 8, m.blk, 10, 4.3, 0, ar);
  Cy(3, 2, m.red, -20, 1.8, -1, ar, 'y', 16);

  const hc = new THREE.Group();
  hc.position.set(-75, 98, 0);
  hc.rotation.y = PI / 2;
  ue.add(hc);
  B(37.5, 1.6, 15.2, m.blue, 0, 0, 0, hc);
  B(13.5, 2.2, 12.5, m.sil, 3, 1.9, 0, hc);
  B(2.54, 8.5, 15, m.blk, -17, 4.3, 0, hc);
  // Live Bluetooth status LED on HC-05
  Cy(2.1, 2.6, m.led, -10, 2.5, 4, hc, 'y', 12);

  const sw = new THREE.Group();
  sw.position.set(-35, 94, -50);
  ue.add(sw);
  B(19, 12, 13, m.blk, 0, 6, 0, sw);
  const rk = B(15, 2, 9, m.red, 0, 13, 0, sw);
  rk.rotation.z = 0.2;

  function setExplode(t) {
    parts.forEach((p) => p.g.position.set(p.o[0] * t, p.o[1] * t, p.o[2] * t));
  }

  function setLayer(name, visible) {
    parts.filter((p) => p.l === name).forEach((p) => (p.g.visible = visible));
  }

  function setConnectionLed(connected, pulse = 1) {
    if (connected) {
      m.led.color.setHex(0x22c55e);
      m.led.emissive.setHex(0x22c55e);
      m.led.emissiveIntensity = 1.6;
    } else {
      m.led.color.setHex(0x38bdf8);
      m.led.emissive.setHex(0x38bdf8);
      m.led.emissiveIntensity = 0.4 + 1.1 * pulse;
    }
  }

  return {
    root,
    wheels,
    kickerPivot,
    parts,
    setExplode,
    setLayer,
    setLabel,
    setConnectionLed,
  };
}

export function createFootball(THREE) {
  const geo = new THREE.IcosahedronGeometry(30, 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xf4f4f4,
    flatShading: true,
    roughness: 0.45,
    metalness: 0.05,
  });
  const ball = new THREE.Mesh(geo, mat);
  ball.castShadow = true;
  ball.receiveShadow = true;

  // Subtle dark wireframe seams so spin/roll is super visible in 3D!
  const seams = new THREE.LineSegments(
    new THREE.EdgesGeometry(geo, 12),
    new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.35 })
  );
  ball.add(seams);
  return ball;
}
