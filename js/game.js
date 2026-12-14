import { createRoboSoccerBot, createFootball } from './cad-bot.js';
import { ScreenNetwork } from './net.js';
import { SoundFX } from './audio.js';

const THREE = window.THREE;
const PI = Math.PI;

// Arena dimensions in CAD mm (1 unit = 1 mm)
const ARENA = {
  halfX: 800,
  halfZ: 500,
  wallH: 82,
  wallT: 26,
  goalHalfW: 165,
  goalH: 150,
  goalDepth: 135,
  ballR: 30,
};

// DOM elements
const $ = (id) => document.getElementById(id);
const viewport = $('viewport');
const scoreEl = $('scoreVal');
const timerEl = $('timerVal');
const speedEl = $('speedVal');
const kickInfoEl = $('kickInfo');
const connPill = $('connPill');
const connText = $('connText');
const codeBadge = $('codeBadge');
const modal = $('pairModal');
const modalCode = $('modalCode');
const qrBox = $('qrBox');
const controllerUrlInput = $('controllerUrlInput');
const lanHint = $('lanHint');
const netHint = $('netHint');
const goalBanner = $('goalBanner');
const indF = $('indF');
const indB = $('indB');
const indL = $('indL');
const indR = $('indR');
const indK = $('indK');

// Sound FX
const sfx = new SoundFX();

// Renderer & Scene
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x09111e);
scene.fog = new THREE.FogExp2(0x09111e, 0.00022);

const camera = new THREE.PerspectiveCamera(45, 1, 5, 6000);
camera.position.set(-760, 420, 460);

const orbit = new THREE.OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.maxPolarAngle = PI * 0.48;
orbit.enabled = false;

// Lighting
const hemi = new THREE.HemisphereLight(0xeef6ff, 0x1a2e22, 0.85);
scene.add(hemi);

const dirLight = new THREE.DirectionalLight(0xffffff, 1.05);
dirLight.position.set(-280, 950, 480);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.left = -1050;
dirLight.shadow.camera.right = 1050;
dirLight.shadow.camera.top = 750;
dirLight.shadow.camera.bottom = -750;
dirLight.shadow.camera.near = 200;
dirLight.shadow.camera.far = 2200;
dirLight.shadow.bias = -0.0008;
scene.add(dirLight);

const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.35);
fillLight.position.set(700, 400, -500);
scene.add(fillLight);

// Build Stadium Pitch Texture
function createPitchTexture() {
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = 1000;
  const g = c.getContext('2d');

  // Mowed grass stripes
  const stripes = 16;
  const sw = c.width / stripes;
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = i % 2 === 0 ? '#14532d' : '#166534';
    g.fillRect(i * sw, 0, sw + 1, c.height);
  }

  // Subtle grain
  g.fillStyle = 'rgba(255,255,255,0.02)';
  for (let i = 0; i < 3000; i++) {
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 2, 2);
  }

  // Pitch markings
  g.strokeStyle = 'rgba(255,255,255,0.82)';
  g.lineWidth = 8;

  // Outer touchlines
  g.strokeRect(24, 24, c.width - 48, c.height - 48);

  // Halfway line & center circle
  g.beginPath();
  g.moveTo(c.width / 2, 24);
  g.lineTo(c.width / 2, c.height - 24);
  g.stroke();

  g.beginPath();
  g.arc(c.width / 2, c.height / 2, 135, 0, PI * 2);
  g.stroke();

  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath();
  g.arc(c.width / 2, c.height / 2, 11, 0, PI * 2);
  g.fill();

  // Left penalty area
  g.strokeRect(24, c.height / 2 - 220, 220, 440);
  // Right (Goal) penalty area
  g.strokeRect(c.width - 24 - 260, c.height / 2 - 240, 260, 480);
  g.strokeRect(c.width - 24 - 105, c.height / 2 - 140, 105, 280);

  // Center watermark
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.font = 'bold 34px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('IKS ROBOSOCCER ARENA', c.width / 2, c.height / 2 - 156);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  return tex;
}

// Build Arena
function buildArena() {
  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  // Outer studio floor
  const baseFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(5200, 4200),
    new THREE.MeshStandardMaterial({ color: 0x0b1322, roughness: 0.9 })
  );
  baseFloor.rotation.x = -PI / 2;
  baseFloor.position.y = -2;
  baseFloor.receiveShadow = true;
  arenaGroup.add(baseFloor);

  // Turf
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA.halfX * 2, ARENA.halfZ * 2),
    new THREE.MeshStandardMaterial({ map: createPitchTexture(), roughness: 0.82, metalness: 0.02 })
  );
  pitch.rotation.x = -PI / 2;
  pitch.receiveShadow = true;
  arenaGroup.add(pitch);

  // Perimeter walls
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.35 });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.65,
    roughness: 0.3,
  });

  function addWall(w, h, d, x, y, z, accent = true) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    arenaGroup.add(m);
    if (accent) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(w, 5, d), trimMat);
      t.position.set(x, y + h / 2 + 2.5, z);
      arenaGroup.add(t);
    }
  }

  const T = ARENA.wallT;
  const H = ARENA.wallH;
  // Top & Bottom sidelines
  addWall(ARENA.halfX * 2 + T * 2, H, T, 0, H / 2, -ARENA.halfZ - T / 2);
  addWall(ARENA.halfX * 2 + T * 2, H, T, 0, H / 2, ARENA.halfZ + T / 2);
  // Left end wall
  addWall(T, H, ARENA.halfZ * 2, -ARENA.halfX - T / 2, H / 2, 0);
  // Right end wall segments leaving goal mouth open
  const segW = ARENA.halfZ - ARENA.goalHalfW;
  addWall(T, H, segW, ARENA.halfX + T / 2, H / 2, -(ARENA.goalHalfW + segW / 2));
  addWall(T, H, segW, ARENA.halfX + T / 2, H / 2, ARENA.goalHalfW + segW / 2);

  // Goal Structure (+X)
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.55, roughness: 0.25 });
  const gx = ARENA.halfX + 6;
  const gw = ARENA.goalHalfW;
  const gh = ARENA.goalH;
  const gd = ARENA.goalDepth;

  const postGeo = new THREE.CylinderGeometry(7, 7, gh, 16);
  [-gw, gw].forEach((z) => {
    const p = new THREE.Mesh(postGeo, postMat);
    p.position.set(gx, gh / 2, z);
    p.castShadow = true;
    arenaGroup.add(p);
  });

  const barGeo = new THREE.CylinderGeometry(7, 7, gw * 2 + 14, 16);
  barGeo.rotateX(PI / 2);
  const crossbar = new THREE.Mesh(barGeo, postMat);
  crossbar.position.set(gx, gh, 0);
  crossbar.castShadow = true;
  arenaGroup.add(crossbar);

  // Back frame rods
  const backGeo = new THREE.CylinderGeometry(4.5, 4.5, gh, 12);
  [-gw, gw].forEach((z) => {
    const bp = new THREE.Mesh(backGeo, postMat);
    bp.position.set(gx + gd, gh / 2, z);
    arenaGroup.add(bp);
  });
  const backTop = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, gw * 2, 12), postMat);
  backTop.rotation.x = PI / 2;
  backTop.position.set(gx + gd, gh, 0);
  arenaGroup.add(backTop);

  // Side support rods
  [-gw, gw].forEach((z) => {
    const side = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, gd, 12), postMat);
    side.rotation.z = PI / 2;
    side.position.set(gx + gd / 2, gh, z);
    arenaGroup.add(side);
  });

  // Goal net (wireframe + subtle translucent mesh)
  const netMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    wireframe: true,
    transparent: true,
    opacity: 0.35,
  });
  const backNet = new THREE.Mesh(new THREE.PlaneGeometry(gw * 2, gh, 18, 8), netMat);
  backNet.rotation.y = -PI / 2;
  backNet.position.set(gx + gd, gh / 2, 0);
  arenaGroup.add(backNet);

  const topNet = new THREE.Mesh(new THREE.PlaneGeometry(gd, gw * 2, 8, 18), netMat);
  topNet.rotation.x = PI / 2;
  topNet.position.set(gx + gd / 2, gh, 0);
  arenaGroup.add(topNet);

  [-gw, gw].forEach((z) => {
    const sideNet = new THREE.Mesh(new THREE.PlaneGeometry(gd, gh, 8, 8), netMat);
    sideNet.position.set(gx + gd / 2, gh / 2, z);
    arenaGroup.add(sideNet);
  });

  // Glowing goal-line sensor strip
  const goalStrip = new THREE.Mesh(
    new THREE.BoxGeometry(8, 2, gw * 2 - 10),
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 0.8,
    })
  );
  goalStrip.position.set(gx, 1, 0);
  arenaGroup.add(goalStrip);

  // Goal turf floor
  const goalTurf = new THREE.Mesh(
    new THREE.PlaneGeometry(gd + 20, gw * 2),
    new THREE.MeshStandardMaterial({ color: 0x0f3d21, roughness: 0.9 })
  );
  goalTurf.rotation.x = -PI / 2;
  goalTurf.position.set(gx + gd / 2, 0.3, 0);
  goalTurf.receiveShadow = true;
  arenaGroup.add(goalTurf);

  return { goalStrip };
}

const { goalStrip } = buildArena();

// Instantiate exact user CAD bot + football
const bot = createRoboSoccerBot(THREE, $('labelInput').value || 'IKS ROBOSOCCER');
scene.add(bot.root);

const ballMesh = createFootball(THREE);
scene.add(ballMesh);

// Confetti particles for Goal Celebration
const confettiGroup = new THREE.Group();
scene.add(confettiGroup);
const confettiParticles = [];

function spawnConfetti() {
  const colors = [0x22c55e, 0xfacc15, 0x38bdf8, 0xf97316, 0xf43f5e];
  for (let i = 0; i < 75; i++) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(9, 9, 3),
      new THREE.MeshBasicMaterial({ color: colors[i % colors.length] })
    );
    mesh.position.set(ARENA.halfX + 40, 60 + Math.random() * 60, (Math.random() - 0.5) * 260);
    confettiGroup.add(mesh);
    confettiParticles.push({
      mesh,
      vx: (Math.random() - 0.6) * 420,
      vy: 280 + Math.random() * 440,
      vz: (Math.random() - 0.5) * 480,
      life: 2.3,
    });
  }
}

// Game & Physics State
const state = {
  bot: {
    x: -430,
    z: 0,
    heading: 0, // +X toward ball and goal
    vx: 0,
    vz: 0,
    omega: 0,
    kickTimer: 0,
    kickCooldown: 0,
    kickerAngle: 0,
  },
  ball: {
    x: 40,
    y: ARENA.ballR,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
  },
  goals: 0,
  goalPause: 0,
  elapsed: 0,
  explodeTarget: 0,
  explodeVal: 0,
  camMode: 'follow', // 'follow' | 'broadcast' | 'top' | 'orbit'
};

// Control State (merged from Mobile Controller + optional Keyboard test)
const remoteCtrl = { f: 0, b: 0, l: 0, r: 0, k: 0, lastAt: 0 };
const keyCtrl = { f: 0, b: 0, l: 0, r: 0, k: 0 };
let prevKickDown = false;

function resetPositions(keepScore = true) {
  state.bot.x = -430;
  state.bot.z = 0;
  state.bot.heading = 0;
  state.bot.vx = 0;
  state.bot.vz = 0;
  state.bot.omega = 0;
  state.ball.x = 40;
  state.ball.y = ARENA.ballR;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.goalPause = 0;
  goalBanner.classList.remove('show');
  if (!keepScore) {
    state.goals = 0;
    state.elapsed = 0;
    scoreEl.textContent = '0';
  }
}

function resetBallOnly() {
  state.ball.x = 40;
  state.ball.y = ARENA.ballR;
  state.ball.z = 0;
  state.ball.vx = 0;
  state.ball.vy = 0;
  state.ball.vz = 0;
  state.goalPause = 0;
  goalBanner.classList.remove('show');
}

// Scoop + Chassis Local-Space Collision Solver
const SCOOP_SEGMENTS = [
  // Left scoop arm (-z)
  [82, -15, 100, -15],
  [100, -15, 104, -27],
  [104, -27, 112, -42],
  [112, -42, 125, -59],
  // Right scoop arm (+z)
  [82, 15, 100, 15],
  [100, 15, 104, 27],
  [104, 27, 112, 42],
  [112, 42, 125, 59],
];

function pushCircleOutOfSegment(cx, cz, cr, ax, az, bx, bz, segRadius) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz || 1;
  const t = Math.max(0, Math.min(1, ((cx - ax) * abx + (cz - az) * abz) / lenSq));
  const px = ax + t * abx;
  const pz = az + t * abz;
  const dx = cx - px;
  const dz = cz - pz;
  const dist = Math.hypot(dx, dz);
  const minDist = cr + segRadius;
  if (dist < minDist) {
    const nx = dist > 1e-4 ? dx / dist : 1;
    const nz = dist > 1e-4 ? dz / dist : 0;
    return { hit: true, nx, nz, pen: minDist - dist };
  }
  return null;
}

function solveBotBallCollision() {
  const b = state.ball;
  const botS = state.bot;
  if (b.y > 75) return; // Ball flew over scoop

  const cos = Math.cos(botS.heading);
  const sin = Math.sin(botS.heading);

  const dx = b.x - botS.x;
  const dz = b.z - botS.z;

  // World -> Bot Local (+X forward, +Z right)
  let lx = dx * cos - dz * sin;
  let lz = dx * sin + dz * cos;

  const R = ARENA.ballR;
  let collided = false;
  let bestNx = 0;
  let bestNz = 0;

  // 1. Core chassis + wheels AABB: lx in [-92, +86], lz in [-98, +98]
  const minX = -92,
    maxX = 86,
    minZ = -98,
    maxZ = 98;
  const clx = Math.max(minX, Math.min(maxX, lx));
  const clz = Math.max(minZ, Math.min(maxZ, lz));
  let cdx = lx - clx;
  let cdz = lz - clz;
  let cdist = Math.hypot(cdx, cdz);

  if (cdist < R) {
    collided = true;
    let nlx, nlz, pen;
    if (cdist > 1e-4) {
      nlx = cdx / cdist;
      nlz = cdz / cdist;
      pen = R - cdist;
    } else {
      nlx = 1;
      nlz = 0;
      pen = R;
    }
    lx += nlx * pen;
    lz += nlz * pen;
    bestNx = nlx;
    bestNz = nlz;
  }

  // 2. Curved scoop arms
  for (let i = 0; i < SCOOP_SEGMENTS.length; i++) {
    const [ax, az, sx, sz] = SCOOP_SEGMENTS[i];
    const res = pushCircleOutOfSegment(lx, lz, R, ax, az, sx, sz, 4.5);
    if (res) {
      collided = true;
      lx += res.nx * res.pen;
      lz += res.nz * res.pen;
      bestNx = res.nx;
      bestNz = res.nz;
    }
  }

  if (collided) {
    // Local -> World
    b.x = botS.x + lx * cos + lz * sin;
    b.z = botS.z - lx * sin + lz * cos;

    const wnx = bestNx * cos + bestNz * sin;
    const wnz = -bestNx * sin + bestNz * cos;

    const rvx = b.vx - botS.vx;
    const rvz = b.vz - botS.vz;
    const vn = rvx * wnx + rvz * wnz;
    if (vn < 0) {
      const restitution = 0.25; // Soft dribble feel so ball nests nicely in scoop!
      b.vx -= (1 + restitution) * vn * wnx;
      b.vz -= (1 + restitution) * vn * wnz;
      if (Math.abs(vn) > 150) sfx.playBounce(Math.min(1, Math.abs(vn) / 600));
    }
  }
}

function triggerKick() {
  const botS = state.bot;
  if (botS.kickCooldown > 0) return;

  botS.kickTimer = 0.24;
  botS.kickCooldown = 0.32;

  const b = state.ball;
  const cos = Math.cos(botS.heading);
  const sin = Math.sin(botS.heading);
  const dx = b.x - botS.x;
  const dz = b.z - botS.z;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;

  // Check if ball is within kicker strike zone in front of scoop gap
  const hitBall = lx >= 72 && lx <= 185 && Math.abs(lz) <= 58 && b.y <= 82;
  sfx.playKick(hitBall);

  if (hitBall) {
    // Compute forward + subtle angular kick impulse
    const kickSpeed = 1180;
    const fx = cos;
    const fz = -sin;
    const rx = sin;
    const rz = cos;
    const aimOffset = Math.max(-0.22, Math.min(0.22, lz / 180));

    b.vx = botS.vx * 0.45 + (fx + rx * aimOffset) * kickSpeed;
    b.vz = botS.vz * 0.45 + (fz + rz * aimOffset) * kickSpeed;
    b.vy = 215; // Crisp slight loft

    const kmh = ((Math.hypot(b.vx, b.vz) / 1000) * 3.6).toFixed(1);
    kickInfoEl.textContent = `Last Kick: ${kmh} km/h`;
    network?.sendState({ kick: kmh });
  }
}

function stepPhysics(dt) {
  // Failsafe: if remote controller held keys and disconnected/dropped > 600ms without heartbeat
  const now = performance.now();
  const useRemote = now - remoteCtrl.lastAt < 650;
  const f = (useRemote ? remoteCtrl.f : 0) || keyCtrl.f;
  const b = (useRemote ? remoteCtrl.b : 0) || keyCtrl.b;
  const l = (useRemote ? remoteCtrl.l : 0) || keyCtrl.l;
  const r = (useRemote ? remoteCtrl.r : 0) || keyCtrl.r;
  const k = (useRemote ? remoteCtrl.k : 0) || keyCtrl.k;

  // Update live HUD input indicators
  indF.classList.toggle('on', !!f);
  indB.classList.toggle('on', !!b);
  indL.classList.toggle('on', !!l);
  indR.classList.toggle('on', !!r);
  indK.classList.toggle('on', !!k);

  const throttle = (f ? 1 : 0) - (b ? 1 : 0);
  const steer = (l ? 1 : 0) - (r ? 1 : 0);

  if (k && !prevKickDown) {
    triggerKick();
  }
  prevKickDown = !!k;

  const botS = state.bot;
  botS.kickCooldown = Math.max(0, botS.kickCooldown - dt);
  if (botS.kickTimer > 0) {
    botS.kickTimer = Math.max(0, botS.kickTimer - dt);
    const p = 1 - botS.kickTimer / 0.24;
    if (p < 0.25) {
      botS.kickerAngle = -0.55 * (p / 0.25);
    } else if (p < 0.52) {
      const s = (p - 0.25) / 0.27;
      botS.kickerAngle = -0.55 + 1.35 * s;
    } else {
      const s = (p - 0.52) / 0.48;
      botS.kickerAngle = 0.8 * (1 - s);
    }
  } else {
    botS.kickerAngle = 0;
  }

  // 4WD Differential Drive Dynamics
  const maxSpeed = 680; // mm/s
  const maxOmega = 3.35; // rad/s
  const targetSpeed = throttle * maxSpeed;
  const targetOmega = steer * maxOmega;

  // Current forward speed along heading
  const fx = Math.cos(botS.heading);
  const fz = -Math.sin(botS.heading);
  const curFwd = botS.vx * fx + botS.vz * fz;

  const accelRate = throttle !== 0 ? 11.5 : 8.5;
  const newFwd = curFwd + (targetSpeed - curFwd) * Math.min(1, dt * accelRate);

  botS.omega += (targetOmega - botS.omega) * Math.min(1, dt * 14);
  botS.heading += botS.omega * dt;

  const nfx = Math.cos(botS.heading);
  const nfz = -Math.sin(botS.heading);
  botS.vx = nfx * newFwd;
  botS.vz = nfz * newFwd;

  botS.x += botS.vx * dt;
  botS.z += botS.vz * dt;

  // Keep robot inside arena boundaries (with margin for wheels/scoop)
  const botLimitX = ARENA.halfX - 115;
  const botLimitZ = ARENA.halfZ - 102;
  if (botS.x < -botLimitX) {
    botS.x = -botLimitX;
    if (botS.vx < 0) botS.vx = 0;
  } else if (botS.x > botLimitX) {
    botS.x = botLimitX;
    if (botS.vx > 0) botS.vx = 0;
  }
  if (botS.z < -botLimitZ) {
    botS.z = -botLimitZ;
    if (botS.vz < 0) botS.vz = 0;
  } else if (botS.z > botLimitZ) {
    botS.z = botLimitZ;
    if (botS.vz > 0) botS.vz = 0;
  }

  // Spin 4 wheels differentially
  const halfTrack = 84.5;
  const wheelR = 31.5;
  const vLeft = newFwd - botS.omega * halfTrack;
  const vRight = newFwd + botS.omega * halfTrack;
  const dLeft = (vLeft * dt) / wheelR;
  const dRight = (vRight * dt) / wheelR;

  bot.wheels.fl.rotation.z -= dLeft;
  bot.wheels.rl.rotation.z -= dLeft;
  bot.wheels.fr.rotation.z -= dRight;
  bot.wheels.rr.rotation.z -= dRight;

  // Apply bot transforms
  bot.root.position.set(botS.x, 0, botS.z);
  bot.root.rotation.y = botS.heading;
  bot.kickerPivot.rotation.y = botS.kickerAngle;

  // Ball Physics
  const ball = state.ball;
  ball.x += ball.vx * dt;
  ball.z += ball.vz * dt;
  ball.y += ball.vy * dt;

  // Vertical gravity & turf bounce
  if (ball.y > ARENA.ballR || ball.vy > 0) {
    ball.vy -= 1750 * dt;
    if (ball.y <= ARENA.ballR) {
      ball.y = ARENA.ballR;
      if (Math.abs(ball.vy) > 90) {
        ball.vy = -ball.vy * 0.5;
        sfx.playBounce(Math.min(1, Math.abs(ball.vy) / 500));
      } else {
        ball.vy = 0;
      }
    }
  } else {
    ball.y = ARENA.ballR;
  }

  // Rolling turf friction
  const drag = Math.exp((ball.y <= ARENA.ballR + 1 ? -1.15 : -0.25) * dt);
  ball.vx *= drag;
  ball.vz *= drag;
  if (Math.hypot(ball.vx, ball.vz) < 4) {
    ball.vx = 0;
    ball.vz = 0;
  }

  // Robot vs Ball collision
  solveBotBallCollision();

  // Ball vs Arena Walls & Goal Net
  const R = ARENA.ballR;
  const inGoalMouthZ = Math.abs(ball.z) < ARENA.goalHalfW - R * 0.4;

  if (ball.x - R < -ARENA.halfX) {
    ball.x = -ARENA.halfX + R;
    ball.vx = Math.abs(ball.vx) * 0.72;
    sfx.playBounce(Math.abs(ball.vx) / 700);
  }

  if (ball.z - R < -ARENA.halfZ) {
    ball.z = -ARENA.halfZ + R;
    ball.vz = Math.abs(ball.vz) * 0.72;
    sfx.playBounce(Math.abs(ball.vz) / 700);
  } else if (ball.z + R > ARENA.halfZ) {
    ball.z = ARENA.halfZ - R;
    ball.vz = -Math.abs(ball.vz) * 0.72;
    sfx.playBounce(Math.abs(ball.vz) / 700);
  }

  // Right wall vs Goal opening
  if (ball.x + R > ARENA.halfX) {
    if (!inGoalMouthZ && ball.x < ARENA.halfX + 12) {
      ball.x = ARENA.halfX - R;
      ball.vx = -Math.abs(ball.vx) * 0.72;
      sfx.playBounce(Math.abs(ball.vx) / 700);
    } else {
      // Inside goal net bounds
      const maxGoalX = ARENA.halfX + ARENA.goalDepth - R;
      const maxGoalZ = ARENA.goalHalfW - R;
      if (ball.x > maxGoalX) {
        ball.x = maxGoalX;
        ball.vx = -Math.abs(ball.vx) * 0.25;
      }
      if (ball.z < -maxGoalZ) {
        ball.z = -maxGoalZ;
        ball.vz = Math.abs(ball.vz) * 0.25;
      } else if (ball.z > maxGoalZ) {
        ball.z = maxGoalZ;
        ball.vz = -Math.abs(ball.vz) * 0.25;
      }
    }
  }

  // Goalposts collision
  [
    [ARENA.halfX + 6, -ARENA.goalHalfW],
    [ARENA.halfX + 6, ARENA.goalHalfW],
  ].forEach(([px, pz]) => {
    const dx = ball.x - px;
    const dz = ball.z - pz;
    const d = Math.hypot(dx, dz);
    const minD = R + 7;
    if (d < minD && d > 1e-4 && ball.y < ARENA.goalH) {
      const nx = dx / d;
      const nz = dz / d;
      ball.x = px + nx * minD;
      ball.z = pz + nz * minD;
      const vn = ball.vx * nx + ball.vz * nz;
      if (vn < 0) {
        ball.vx -= 1.75 * vn * nx;
        ball.vz -= 1.75 * vn * nz;
        sfx.playBounce(0.7);
      }
    }
  });

  // Goal scored detection
  if (state.goalPause <= 0 && ball.x > ARENA.halfX + R * 0.5 && Math.abs(ball.z) < ARENA.goalHalfW - 8 && ball.y < ARENA.goalH) {
    state.goals++;
    scoreEl.textContent = String(state.goals);
    state.goalPause = 2.4;
    goalBanner.classList.add('show');
    sfx.playGoal();
    spawnConfetti();
    network?.sendState({ goal: state.goals });
  }

  if (state.goalPause > 0) {
    state.goalPause -= dt;
    goalStrip.material.emissiveIntensity = 1.2 + Math.sin(performance.now() * 0.025) * 0.9;
    if (state.goalPause <= 0) {
      goalStrip.material.emissiveIntensity = 0.8;
      resetPositions(true);
    }
  }

  // Ball visual position & realistic ground rolling rotation
  ballMesh.position.set(ball.x, ball.y, ball.z);
  const speed = Math.hypot(ball.vx, ball.vz);
  if (speed > 2) {
    const axis = new THREE.Vector3(ball.vz, 0, -ball.vx).normalize();
    ballMesh.rotateOnWorldAxis(axis, (speed * dt) / ARENA.ballR);
  }

  // Speedometer
  speedEl.textContent = `${(Math.abs(newFwd) / 1000).toFixed(2)} m/s`;
}

// Camera Controller
const camPosTarget = new THREE.Vector3();
const camLookTarget = new THREE.Vector3();

function updateCamera(dt) {
  if (state.camMode === 'orbit') {
    orbit.enabled = true;
    orbit.update();
    return;
  }
  orbit.enabled = false;

  const botS = state.bot;
  const b = state.ball;

  if (state.camMode === 'follow') {
    const fx = Math.cos(botS.heading);
    const fz = -Math.sin(botS.heading);
    // Chase position behind bot, gently biased toward pitch center so arena stays framed
    const desiredX = botS.x - fx * 430;
    const desiredZ = botS.z - fz * 430;
    camPosTarget.set(
      Math.max(-1080, Math.min(950, desiredX)),
      310,
      Math.max(-720, Math.min(720, desiredZ))
    );
    camLookTarget.set(
      botS.x * 0.65 + b.x * 0.35 + fx * 90,
      48,
      botS.z * 0.65 + b.z * 0.35 + fz * 90
    );
  } else if (state.camMode === 'broadcast') {
    camPosTarget.set((botS.x + b.x) * 0.25 - 120, 680, 980);
    camLookTarget.set((botS.x + b.x) * 0.45 + 80, 30, (botS.z + b.z) * 0.35);
  } else if (state.camMode === 'top') {
    camPosTarget.set(0, 1420, 20);
    camLookTarget.set(40, 0, 0);
  }

  const alpha = Math.min(1, dt * 6.5);
  camera.position.lerp(camPosTarget, alpha);
  orbit.target.lerp(camLookTarget, alpha);
  camera.lookAt(orbit.target);
}

// Room Code & QR Pairing
function getOrCreateCode() {
  let code = sessionStorage.getItem('iks_room_code');
  if (!code || !/^\d{5}$/.test(code)) {
    code = String(Math.floor(10000 + Math.random() * 90000));
    sessionStorage.setItem('iks_room_code', code);
  }
  return code;
}

let roomCode = getOrCreateCode();
const PUBLIC_CONTROLLER_URL = 'https://devlogicsumit.github.io/IKSESE/controller.html';
const isLocalHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
const selfControllerUrl = new URL('controller.html', location.href).href;
let lanBaseUrl = selfControllerUrl;
let userEditedUrl = false;
let cloudReady = false;
let network = null;

function renderQr(url) {
  qrBox.innerHTML = '';
  if (typeof window.qrcode === 'undefined') {
    qrBox.innerHTML = `<div class="qr-fallback">Open:<br><code>${url}</code></div>`;
    return;
  }
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    qrBox.innerHTML = qr.createSvgTag(5, 2);
  } catch {
    qrBox.innerHTML = `<div class="qr-fallback">Code: ${roomCode}</div>`;
  }
}

function updatePairingLinks() {
  codeBadge.textContent = roomCode;
  modalCode.textContent = roomCode.split('').join(' ');
  const fallbackBase = isLocalHost ? PUBLIC_CONTROLLER_URL : selfControllerUrl;
  const base = (controllerUrlInput.value || fallbackBase).trim().replace(/\/+$/, '');
  const fullUrl = base.includes('controller.html')
    ? `${base}?code=${roomCode}`
    : `${base}/controller.html?code=${roomCode}`;
  renderQr(fullUrl);
  $('copyUrlBtn').dataset.url = fullUrl;
  const note = $('qrTargetNote');
  if (note) note.textContent = `QR target: ${fullUrl}`;
}

function setConnStatus(status, via = '') {
  connPill.classList.remove('waiting', 'connected');
  if (status === 'connected') {
    connPill.classList.add('connected');
    const viaLabel =
      via === 'ws-lan'
        ? 'LAN Wi-Fi'
        : via === 'webrtc'
        ? 'WebRTC P2P'
        : via === 'ws-tunnel'
        ? 'Tunnel WS'
        : 'Cloud Relay';
    connText.textContent = `Connected (${viaLabel})`;
    bot.setConnectionLed(true);
    modal.classList.add('hidden');
  } else {
    connPill.classList.add('waiting');
    connText.textContent = 'Waiting for Phone';
    bot.setConnectionLed(false);
  }
}

function initNetwork() {
  network?.destroy();
  setConnStatus('waiting');
  network = new ScreenNetwork(roomCode, {
    onPeerJoined: (via) => setConnStatus('connected', via),
    onPeerLeft: () => setConnStatus('waiting'),
    onCloudStatus: (st) => {
      if (st === 'connected') {
        cloudReady = true;
        netHint.textContent = 'Cross-network signaling ready (WebRTC + Cloud WSS).';
        if (isLocalHost && !userEditedUrl) {
          controllerUrlInput.value = PUBLIC_CONTROLLER_URL;
          updatePairingLinks();
        }
      } else {
        cloudReady = false;
        netHint.textContent = 'Local LAN mode (internet signaling unavailable).';
        if (isLocalHost && !userEditedUrl && lanBaseUrl !== selfControllerUrl) {
          controllerUrlInput.value = lanBaseUrl;
          updatePairingLinks();
        }
      }
    },
    onControl: (pkt) => {
      remoteCtrl.f = pkt.f ? 1 : 0;
      remoteCtrl.b = pkt.b ? 1 : 0;
      remoteCtrl.l = pkt.l ? 1 : 0;
      remoteCtrl.r = pkt.r ? 1 : 0;
      remoteCtrl.k = pkt.k ? 1 : 0;
      remoteCtrl.lastAt = performance.now();
    },
  });
}

// Default QR URL: on localhost use Cloud HTTPS URL (works even on AP-isolated campus Wi-Fi & 4G/5G);
// on deployed HTTPS (e.g. GitHub Pages) use its own controller.html path preserving /IKSESE/.
controllerUrlInput.value = isLocalHost ? PUBLIC_CONTROLLER_URL : selfControllerUrl;
updatePairingLinks();

// Fetch LAN IP info from local Python server if running locally
fetch('/api/info')
  .then((r) => (r.ok ? r.json() : null))
  .then((info) => {
    if (info && info.lanControllerBase) {
      lanBaseUrl = info.lanControllerBase;
      lanHint.textContent = `Local LAN URL: ${info.lanControllerBase}`;
      if (!cloudReady && isLocalHost && !userEditedUrl) {
        controllerUrlInput.value = lanBaseUrl;
        updatePairingLinks();
      }
    } else {
      lanHint.textContent = `Controller URL: ${selfControllerUrl}`;
    }
  })
  .catch(() => {
    lanHint.textContent = `Controller URL: ${selfControllerUrl}`;
  });

initNetwork();

// UI Event Wiring
$('openPairBtn').onclick = () => modal.classList.remove('hidden');
$('closePairBtn').onclick = () => modal.classList.add('hidden');
$('newCodeBtn').onclick = () => {
  roomCode = String(Math.floor(10000 + Math.random() * 90000));
  sessionStorage.setItem('iks_room_code', roomCode);
  updatePairingLinks();
  initNetwork();
};
$('useCloudUrlBtn').onclick = () => {
  userEditedUrl = true;
  controllerUrlInput.value = PUBLIC_CONTROLLER_URL;
  updatePairingLinks();
};
$('useLanUrlBtn').onclick = () => {
  userEditedUrl = true;
  controllerUrlInput.value = lanBaseUrl;
  updatePairingLinks();
};
controllerUrlInput.addEventListener('input', () => {
  userEditedUrl = true;
  updatePairingLinks();
});
$('copyUrlBtn').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('copyUrlBtn').dataset.url || '');
    $('copyUrlBtn').textContent = 'Copied!';
    setTimeout(() => ($('copyUrlBtn').textContent = 'Copy Link'), 1400);
  } catch {}
};

$('resetBtn').onclick = () => resetPositions(true);
$('resetBallBtn').onclick = () => resetBallOnly();
$('muteBtn').onclick = () => {
  sfx.setMuted(!sfx.muted);
  $('muteBtn').textContent = sfx.muted ? 'Sound: OFF' : 'Sound: ON';
};

document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.onclick = () => {
    state.camMode = btn.dataset.cam;
    document.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('active', b === btn));
    if (state.camMode === 'orbit') {
      orbit.target.set(state.bot.x, 45, state.bot.z);
    }
  };
});

// CAD Showcase Controls
const cadDrawer = $('cadDrawer');
$('toggleCadBtn').onclick = () => cadDrawer.classList.toggle('open');
$('explodeBtn').onclick = (e) => {
  state.explodeTarget = state.explodeTarget ? 0 : 1;
  e.target.classList.toggle('active', !!state.explodeTarget);
};
document.querySelectorAll('[data-layer]').forEach((cb) => {
  cb.onchange = () => bot.setLayer(cb.dataset.layer, cb.checked);
});
$('labelInput').addEventListener('input', (e) => bot.setLabel(e.target.value));

// Keyboard fallback (WASD / Arrows + Space) for quick desktop testing
const KEY_MAP = {
  KeyW: 'f',
  ArrowUp: 'f',
  KeyS: 'b',
  ArrowDown: 'b',
  KeyA: 'l',
  ArrowLeft: 'l',
  KeyD: 'r',
  ArrowRight: 'r',
  Space: 'k',
};
window.addEventListener('keydown', (e) => {
  if (document.activeElement?.tagName === 'INPUT') return;
  const act = KEY_MAP[e.code];
  if (act) {
    e.preventDefault();
    keyCtrl[act] = 1;
    sfx.unlock();
  }
});
window.addEventListener('keyup', (e) => {
  const act = KEY_MAP[e.code];
  if (act) keyCtrl[act] = 0;
});

// Resize handler
function resize() {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// Main Game Loop
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());

  // Timer
  state.elapsed += dt;
  const mins = String(Math.floor(state.elapsed / 60)).padStart(2, '0');
  const secs = String(Math.floor(state.elapsed % 60)).padStart(2, '0');
  timerEl.textContent = `${mins}:${secs}`;

  // Exploded view smooth tween
  if (Math.abs(state.explodeVal - state.explodeTarget) > 0.001) {
    state.explodeVal += (state.explodeTarget - state.explodeVal) * Math.min(1, dt * 6);
    bot.setExplode(state.explodeVal);
  }

  // Pulse HC-05 Bluetooth LED when waiting
  if (!network?.peerConnected) {
    bot.setConnectionLed(false, 0.5 + 0.5 * Math.sin(performance.now() * 0.006));
  }

  // Confetti update
  for (let i = confettiParticles.length - 1; i >= 0; i--) {
    const p = confettiParticles[i];
    p.life -= dt;
    p.vy -= 720 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    p.mesh.rotation.x += 7 * dt;
    p.mesh.rotation.y += 9 * dt;
    if (p.life <= 0 || p.mesh.position.y < 0) {
      confettiGroup.remove(p.mesh);
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
      confettiParticles.splice(i, 1);
    }
  }

  stepPhysics(dt);
  updateCamera(dt);
  renderer.render(scene, camera);
}

animate();
