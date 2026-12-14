import { ControllerNetwork } from './net.js';

const $ = (id) => document.getElementById(id);

const connectScreen = $('connectScreen');
const padScreen = $('padScreen');
const codeInput = $('codeInput');
const connectBtn = $('connectBtn');
const statusMsg = $('statusMsg');
const roomBadge = $('roomBadge');
const pingBadge = $('pingBadge');
const viaBadge = $('viaBadge');
const goalBadge = $('goalBadge');
const goalToast = $('goalToast');
const layoutBtn = $('layoutBtn');
const rcZoneLeft = $('rcZoneLeft');
const rcZoneRight = $('rcZoneRight');
const dpadZoneLeft = $('dpadZoneLeft');
const dpadZoneRight = $('dpadZoneRight');

let net = null;
let wakeLock = null;
let layoutMode = 'rc'; // 'rc' (Left: Fwd/Rev, Right: Left/Right + Kick) | 'dpad' (Left: 4-way slide pad, Right: Kick)

const ctrlState = { f: 0, b: 0, l: 0, r: 0, k: 0 };
const activePointers = new Map(); // pointerId -> action ('f'|'b'|'l'|'r'|'k'|null)
let holdHeartbeat = null;

function setStatus(text, isErr = false) {
  statusMsg.textContent = text;
  statusMsg.classList.toggle('err', isErr);
}

function updateButtonsVisual() {
  document.querySelectorAll('[data-act]').forEach((el) => {
    const act = el.dataset.act;
    el.classList.toggle('active', !!ctrlState[act]);
  });
}

function recomputeAndSend(force = false) {
  const next = { f: 0, b: 0, l: 0, r: 0, k: 0 };
  for (const act of activePointers.values()) {
    if (act && act in next) next[act] = 1;
  }

  const changed =
    force ||
    next.f !== ctrlState.f ||
    next.b !== ctrlState.b ||
    next.l !== ctrlState.l ||
    next.r !== ctrlState.r ||
    next.k !== ctrlState.k;

  if (!changed) return;

  if (next.k && !ctrlState.k) {
    navigator.vibrate?.(22);
  }

  Object.assign(ctrlState, next);
  updateButtonsVisual();
  net?.sendControl(ctrlState);
}

function actionFromPoint(x, y) {
  const el = document.elementFromPoint(x, y);
  const btn = el?.closest?.('[data-act]');
  return btn ? btn.dataset.act : null;
}

// Multi-touch zero-delay pointer tracking (supports sliding & simultaneous holds)
function onPointerDown(e) {
  const act = actionFromPoint(e.clientX, e.clientY);
  if (!act) return;
  e.preventDefault();
  activePointers.set(e.pointerId, act);
  recomputeAndSend();
}

function onPointerMove(e) {
  if (!activePointers.has(e.pointerId)) return;
  e.preventDefault();
  const prev = activePointers.get(e.pointerId);
  // Allow sliding smoothly across direction buttons; keep Kick latched until release unless moved off
  const act = actionFromPoint(e.clientX, e.clientY);
  if (act !== prev) {
    activePointers.set(e.pointerId, act);
    recomputeAndSend();
  }
}

function onPointerEnd(e) {
  if (!activePointers.has(e.pointerId)) return;
  e.preventDefault();
  activePointers.delete(e.pointerId);
  recomputeAndSend();
}

padScreen.addEventListener('pointerdown', onPointerDown, { passive: false });
padScreen.addEventListener('pointermove', onPointerMove, { passive: false });
padScreen.addEventListener('pointerup', onPointerEnd, { passive: false });
padScreen.addEventListener('pointercancel', onPointerEnd, { passive: false });
padScreen.addEventListener('contextmenu', (e) => e.preventDefault());
document.querySelector('.pad-body')?.addEventListener('touchstart', (e) => {
  if (e.target?.closest?.('[data-act]')) e.preventDefault();
}, { passive: false });

window.addEventListener('blur', () => {
  activePointers.clear();
  recomputeAndSend(true);
});

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch {}
}

function showPad(code) {
  connectScreen.classList.add('hidden');
  padScreen.classList.remove('hidden');
  roomBadge.textContent = `CODE ${code}`;
  requestWakeLock();

  clearInterval(holdHeartbeat);
  holdHeartbeat = setInterval(() => {
    if (ctrlState.f || ctrlState.b || ctrlState.l || ctrlState.r || ctrlState.k) {
      net?.sendControl(ctrlState);
    }
  }, 85);
}

function showConnect() {
  clearInterval(holdHeartbeat);
  activePointers.clear();
  Object.assign(ctrlState, { f: 0, b: 0, l: 0, r: 0, k: 0 });
  updateButtonsVisual();
  net?.destroy();
  net = null;
  padScreen.classList.add('hidden');
  connectScreen.classList.remove('hidden');
  connectBtn.disabled = false;
  try { wakeLock?.release(); } catch {}
}

function startConnect(rawCode) {
  const code = String(rawCode || '').trim().replace(/\s+/g, '');
  if (!/^\d{4,6}$/.test(code)) {
    setStatus('Please enter the 5-digit code shown on the Big Screen.', true);
    return;
  }

  connectBtn.disabled = true;
  setStatus(`Connecting to room ${code}...`);

  net?.destroy();
  net = new ControllerNetwork(code, {
    onStatus: (msg) => setStatus(msg),
    onConnected: (via) => {
      viaBadge.textContent = via;
      navigator.vibrate?.([30, 40, 30]);
      showPad(code);
    },
    onTransportChange: (via) => {
      viaBadge.textContent = via;
    },
    onPing: (rtt, via) => {
      pingBadge.textContent = `${rtt} ms`;
      viaBadge.textContent = via;
    },
    onState: (st) => {
      if (typeof st.goal === 'number') {
        goalBadge.textContent = `Goals: ${st.goal}`;
        goalToast.textContent = `GOAL #${st.goal}!`;
        goalToast.classList.add('show');
        navigator.vibrate?.([50, 50, 120]);
        setTimeout(() => goalToast.classList.remove('show'), 2100);
      }
    },
    onError: (msg) => {
      setStatus(msg, true);
      connectBtn.disabled = false;
      net?.destroy();
      net = null;
    },
    onDisconnect: (msg) => {
      showConnect();
      setStatus(msg || 'Disconnected from Big Screen.', true);
    },
  });

  net.connect();
}

connectBtn.onclick = () => startConnect(codeInput.value);
codeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') startConnect(codeInput.value);
});

$('disconnectBtn').onclick = () => {
  showConnect();
  setStatus('Disconnected.');
};

$('fsBtn').onclick = async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch {}
};

layoutBtn.onclick = () => {
  layoutMode = layoutMode === 'rc' ? 'dpad' : 'rc';
  const isRc = layoutMode === 'rc';
  rcZoneLeft.style.display = isRc ? 'flex' : 'none';
  rcZoneRight.style.display = isRc ? 'flex' : 'none';
  dpadZoneLeft.style.display = isRc ? 'none' : 'flex';
  dpadZoneRight.style.display = isRc ? 'none' : 'flex';
  layoutBtn.textContent = isRc ? 'Layout: Split RC' : 'Layout: D-Pad';
};

// Auto-connect if ?code=XXXXX is present (from QR scan)
const params = new URLSearchParams(location.search);
const prefill = params.get('code');
if (prefill) {
  codeInput.value = prefill;
  startConnect(prefill);
}
