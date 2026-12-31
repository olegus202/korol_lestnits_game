// Король Лестниц — entry point: boot, renderer, input, location routing and
// glue between the logic systems, the 3D world and the DOM UI.
import * as THREE from 'three';
import { EffectComposer } from '../vendor/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/three/addons/postprocessing/OutputPass.js';

import MANIFEST from './generated/assets.js';
import { preloadAssets } from './assets.js';
import {
  FIELD, ZONES, RARITIES, PLAYER, FLOORS, UPGRADE_DEFS, UPGRADE_KEYS, WORKER,
  STAIRS, BIOLOGY_CLASS, SETTINGS_KEY, getRarity, getZoneByZ,
} from './core/constants.js';
import { EventBus } from './core/events.js';
import { loadJSON } from './core/storage.js';
import { AudioManager } from './core/audio.js';
import { getUpgradeLevel, getStrength, getStrengthOverride, formatMoney } from './core/rules.js';
import { GameState } from './game/state.js';
import { MultiplayerController, loadPlayerName, sanitizeName } from './net/Multiplayer.js';
import { buildHubWorld } from './render/building.js';
import { buildFieldScene } from './render/fieldScene.js';
import { buildStairsScene } from './render/stairsScene.js';
import { createPlayerCharacter } from './render/character.js';
import { FieldSystem } from './game/field.js';
import { StairsSystem } from './game/stairs.js';
import { EntranceSystem } from './game/entrance.js';
import { UpgradesSystem } from './game/upgrades.js';
import { PlayerController, getLocation } from './game/player.js';
import { RemotePlayers } from './game/remotePlayers.js';
import { BiologySystem } from './game/biology.js';
import { MAZE_START, generateMazeLayout, getMazeLayout, getMazeVersion, getMazeWallSegments } from './core/biologyMaze.js';
import { IntroController } from './ui/intro.js';
import { Hud } from './ui/hud.js';
import { Menus } from './ui/menus.js';
import { BioQuizUI } from './ui/bioQuiz.js';
import { MultiplayerChat } from './ui/chat.js';
import { PerformanceOptimizer, guessLowEndDevice } from './core/PerformanceOptimizer.js';

const $id = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- module state
let renderer = null, scene = null, camera = null;
let composer = null, bloomPass = null, useBloom = true;
let hubWorld = null, fieldScene = null, stairsScene = null;
let character = null, player = null, audio = null, intro = null;
let bus = null, state = null, hud = null, menus = null;
let assets = null, network = null;
let field = null, stairs = null, entrance = null, upgrades = null;
let biology = null, bioQuiz = null;
let mp = null, remotePlayers = null;
let mpName = 'Игрок';
let perf = null, chat = null;

let started = false;
let caughtLock = false;
let fatalShown = false;
let simTime = 0;
let lastTime = 0;
let currentLocation = 'hub';
let lastStairsFloor = 0;
let currentKiosk = null;
let currentSlot = null;
let currentDoorFloor = null;
let currentFieldInfoKey = '';
let currentAmbienceApplied = false;
let resetNoticeUntil = 0;

const keys = new Set();
let jumpQueued = false;
let pointerLocked = false;
let pendingRelock = false; // re-acquire mouse after resuming from pause (any method)
let unlockIntent = false;  // Tab released the mouse on purpose: don't treat it as pause
let dragging = false;
let dragMoved = 0;
let pointerDown = null;
let aimDot = null;
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

// Touch controls (phone / tablet): virtual joystick, action buttons, camera drag.
let touchUiEnabled = false;
let usingTouch = false;
const touchInput = { active: false, pointerId: null, x: 0, y: 0 };

// ---------------------------------------------------------------- fatal errors
function showFatal(message, detail = '') {
  if (fatalShown) return;
  fatalShown = true;
  try { intro?.forceHide(); } catch { /* ignore */ }
  $id('intro')?.classList.add('hidden');
  $id('hud')?.classList.add('hidden');
  const fatal = $id('fatal');
  if (fatal) {
    $id('fatal-text').textContent = message;
    $id('fatal-detail').textContent = detail || '';
    fatal.classList.remove('hidden');
  }
}

window.addEventListener('error', (ev) => {
  if (!ev || !ev.message) return;
  showFatal('Произошла ошибка при запуске игры.', `${ev.message}${ev.filename ? `\n${ev.filename}:${ev.lineno}:${ev.colno}` : ''}`);
});
window.addEventListener('unhandledrejection', (ev) => {
  const r = ev?.reason;
  showFatal('Произошла ошибка при запуске игры.', r?.stack || r?.message || String(r || 'Неизвестная ошибка'));
});

// ---------------------------------------------------------------- helpers
function isSimActive() {
  return started && Boolean(menus) && !menus.isPaused() && !menus.isCaughtOpen() && !menus.isVideoModalOpen()
    && !menus.isGiftModalOpen() && !(biology && biology.isQuizOpen());
}

function isTypingTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return true;
  if (tag === 'INPUT') {
    const type = (target.getAttribute('type') || 'text').toLowerCase();
    return !['range', 'checkbox', 'radio', 'button', 'submit'].includes(type);
  }
  return false;
}

function isUiButton(target) {
  if (!target || !(target instanceof Element)) return false;
  return Boolean(target.closest('button, a, input, select, textarea, label, .upgrade-card'));
}

function canGameplayInput() {
  return started && isSimActive() && !menus.isVideoModalOpen();
}

function getPointerNdc(clientX, clientY, out = ndc) {
  const rect = renderer.domElement.getBoundingClientRect();
  out.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  out.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  return out;
}

// ---------------------------------------------------------------- callbacks: field
function onFieldPickup(slot, rarity, item) {
  void item;
  const zone = slot.zone;
  hud.flash('green');
  hud.toast(`Взял коробку «${rarity.name}» (${rarity.price} ₽)! 0 IQ MONSTER из зоны ${zone.number} проснулся — беги в Центр!`, 'gold', 4200);
  player.shake(0.22);
}

function onFieldDeliver(carried, item) {
  void item;
  const rarity = RARITIES[carried.tier];
  const n = state.inventory.length;
  hud.flash('gold');
  hud.toast(`Коробка «${rarity.name}» доставлена в инвентарь (${n}/10). Продай её на Лестнице!`, 'good', 3600);
}

function pickCaughtEdit() {
  const edits = assets.edits || [];
  // The loading edit ("Загрузка") is the intro/starter clip shown in the index
  // only — it is never played as the losing cutscene.
  const pool = edits.filter((e) => !e.intro && e.src !== MANIFEST.intro.video);
  if (!pool.length) return { edit: null, wasNew: false };
  const locked = pool.filter((e) => !state.isEditViewed(e.id));
  if (locked.length) {
    const edit = locked[Math.floor(Math.random() * locked.length)];
    const wasNew = state.unlockEdit(edit.id);
    return { edit, wasNew };
  }
  return { edit: pool[Math.floor(Math.random() * pool.length)], wasNew: false };
}

function beginCaughtFlow(zoneIndex, { guest = false } = {}) {
  if (caughtLock) return;
  if (!guest && !field.carried) return;
  if (!started || fatalShown) return;
  caughtLock = true;
  const z = ZONES[zoneIndex] || null;
  if (guest) {
    // The host already returned the box to the Field and reset the monster.
    field.onGuestCaught(zoneIndex);
    if (menus.isPaused()) menus.closePause();
  } else {
    // The box stays on the field, the monster goes home, the player wakes up in the Center.
    field.handleCaught(zoneIndex);
  }
  state.recordCaught();
  player.teleport(PLAYER.spawn.x, PLAYER.spawn.y, PLAYER.spawn.z, {
    checkpoint: true, camYaw: PLAYER.spawn.camYaw, yaw: PLAYER.spawn.yaw,
  });
  currentLocation = getLocation(player.x, player.z);
  player.shake(0.6);
  resetInputState();
  refreshLocationUi(true);
  if (document.pointerLockElement) document.exitPointerLock();
  const { edit, wasNew } = pickCaughtEdit();
  audio.play('caught');
  if (wasNew) setTimeout(() => { try { audio.play('unlock'); } catch { /* ignore */ } }, 420);
  hud.flash('red');
  const zoneNumber = z ? z.number : 1;
  const boxLost = true;
  if (edit) {
    menus.showCaught({
      edit, wasNew, boxLost, zoneNumber,
      onContinue: ({ openIndex } = {}) => {
        caughtLock = false;
        currentLocation = getLocation(player.x, player.z);
        lastTime = performance.now();
        if (openIndex) return; // Menus opens the pause/edits tab right after this callback.
        applyAmbienceNow();
        refreshLocationUi(true);
        requestPointerLockSafe();
      },
    });
  } else {
    caughtLock = false;
    hud.toast('0 IQ MONSTER догнал тебя! Коробка осталась на Поле.', 'bad', 3800);
  }
}

function onFieldCaught(zoneIndex) {
  beginCaughtFlow(zoneIndex, { guest: false });
}

function onGuestCaught(zoneIndex) {
  beginCaughtFlow(zoneIndex, { guest: true });
}

// ---------------------------------------------------------------- biology classroom glue (floor 6)
function openBioQuiz(payload) {
  resetInputState();
  hud.setPrompt(null);
  hud.setHoverCard(null);
  unlockIntent = true;
  if (document.pointerLockElement) document.exitPointerLock();
  bioQuiz?.open(payload);
}

function teleportToMazeStart() {
  // Wrong biology answer: return to the safe hall at the maze entrance on the
  // 6th floor (not to the bottom of the staircase). The maze layout stays.
  const floorY = FLOORS[BIOLOGY_CLASS.floor - 1].y;
  player.teleport(MAZE_START.x, floorY, MAZE_START.z, { checkpoint: true, camYaw: 0, yaw: Math.PI });
  lastStairsFloor = BIOLOGY_CLASS.floor;
  currentLocation = getLocation(player.x, player.z);
  setWorldVisibility();
  player.updateCamera(0.016);
  resetInputState();
  if (started) {
    applyAmbienceNow();
    refreshLocationUi(true);
    refreshInteraction();
  }
}

/** Regenerate the biology maze (on every new ascent to floor 6) and rebuild its meshes/colliders. */
function refreshBiologyMazeOnAscent() {
  const info = generateMazeLayout();
  stairsScene?.rebuildMaze?.();
  biology?.onMazeLayoutChanged?.();
  return info;
}

function onBioQuizClosed() {
  bioQuiz?.hide();
  lastTime = performance.now();
  resetInputState();
  if (started) {
    refreshLocationUi(true);
    refreshInteraction();
  }
  pendingRelock = !usingTouch;
  requestPointerLockSafe();
}

// ---------------------------------------------------------------- multiplayer glue
function getNetProfile() {
  const speed = player ? Math.hypot(player.vx || 0, player.vz || 0) : 0;
  return {
    name: mpName,
    paused: !started || !menus || menus.isPaused() || Boolean(caughtLock)
      || Boolean(menus?.isCaughtOpen?.()) || Boolean(menus?.isVideoModalOpen?.()),
    x: player?.x ?? 0,
    y: player?.y ?? 0,
    z: player?.z ?? 0,
    yaw: player?.yaw ?? 0,
    spd: Math.min(40, speed),
    gr: player ? player.grounded : true,
    carry: field && field.carried ? field.carried.tier : null,
    str: state ? getStrength(state.data) : 0,
    inv: state ? state.inventory.length : 0,
  };
}

function getOtherPlayerPositions() {
  if (!mp || mp.role === 'offline') return [];
  const players = mp.world?.players || [];
  const out = [];
  for (const p of players) {
    if (!p || p.id === mp.selfId) continue;
    out.push({ x: Number(p.x) || 0, z: Number(p.z) || 0 });
  }
  return out;
}

function onNetRoleChange(role) {
  if (!field) return;
  // In multiplayer every player runs their own local Field (boxes, 0 IQ
  // MONSTERs, chases) and local Stairs logic, so slow internet never freezes
  // monsters, parkour or obstacles. The network only shares avatars and gifts.
  field.setNetworkMode('local');
  // Host stays in the plain white shirt; guests wear their assigned hoodie.
  try { character?.setHoodie?.(role === 'guest' ? (mp?.selfHoodie || null) : null); } catch { /* ignore */ }
  if (chat) {
    chat.setVisible(role !== 'offline');
    if (role === 'offline') chat.clear();
  }
  remotePlayers?.clear();
  currentSlot = null;
  if (started) {
    refreshLocationUi(true);
    refreshInteraction();
  }
}

async function handleNetworkAction(action, payload) {
  if (!mp) return false;
  switch (action) {
    case 'nameChanged': {
      mpName = sanitizeName(payload);
      if (mp.connected) mp.refreshUi();
      return true;
    }
    case 'hostBroadcast': await mp.hostBroadcast(); return true;
    case 'joinBroadcast': await mp.joinBroadcast(); return true;
    case 'hostWebrtc': await mp.hostWebrtc(); return true;
    case 'joinWebrtc': return await mp.joinWebrtc(String(payload || ''));
    case 'hostWebrtcManual': await mp.hostWebrtcManual(); return true;
    case 'joinWebrtcManual': mp.joinWebrtcManual(); return true;
    case 'createInvite': await mp.createInvite(); return true;
    case 'acceptAnswer': return await mp.acceptAnswer(String(payload || ''));
    case 'createAnswer': return await mp.createAnswer(String(payload || ''));
    case 'leave': mp.leave(); return true;
    default: return false;
  }
}

function handleGiftAction(action, payload) {
  if (!mp) return false;
  if (action === 'send') {
    if (!mp.connected || mp.role === 'offline') {
      hud.toast('Подарки доступны только в сетевой игре.', 'info');
      return false;
    }
    const data = payload || {};
    const toId = String(data.toId || '');
    if (!toId) { hud.toast('Выбери получателя подарка.', 'bad'); return false; }
    const target = (mp.getUiState().players || []).find((p) => p.id === toId);
    const name = target?.name || 'Игрок';
    if (data.kind === 'money') {
      const amount = Math.floor(Number(data.amount));
      if (!Number.isFinite(amount) || amount <= 0) {
        hud.toast('Введи сумму больше нуля.', 'bad');
        return false;
      }
      if (amount > state.coins) {
        hud.toast(`Недостаточно монет: у тебя ${formatMoney(state.coins)} ₽.`, 'bad');
        return false;
      }
      state.addCoins(-amount, 'gift');
      const res = mp.sendGift({ toId, kind: 'money', amount });
      if (!res?.ok) {
        state.addCoins(amount, 'giftRefund');
        state.save();
        hud.toast(res?.error || 'Не удалось отправить подарок.', 'bad');
        return false;
      }
      state.save();
      hud.toast(`Подарок ${formatMoney(amount)} ₽ для ${name} отправлен. Ждём подтверждения.`, 'info', 3600);
      return true;
    }
    if (data.kind === 'box') {
      const uid = String(data.uid || '');
      const item = state.inventory.find((it) => it && it.uid === uid);
      if (!item) { hud.toast('Эта коробка уже не в инвентаре.', 'bad'); return false; }
      const removed = state.removeInventoryItem(uid);
      if (!removed) { hud.toast('Не удалось взять коробку из инвентаря.', 'bad'); return false; }
      const res = mp.sendGift({ toId, kind: 'box', item: removed });
      if (!res?.ok) {
        state.restoreInventoryItem(removed);
        state.save();
        hud.toast(res?.error || 'Не удалось отправить подарок.', 'bad');
        return false;
      }
      state.save();
      hud.toast(`Коробка «${removed.rarity || 'Коробка'}» для ${name} отправлена. Ждём подтверждения.`, 'info', 3600);
      return true;
    }
    return false;
  }
  if (action === 'accept') {
    const gid = String(payload || '');
    const offer = mp.getIncomingGift?.(gid);
    if (!offer) return false;
    if (offer.kind === 'box' && state.inventory.length >= 10) {
      hud.toast('Инвентарь полон (10/10) — освободи место или отклони подарок.', 'bad');
      return false;
    }
    const ok = mp.respondGift(gid, true);
    if (ok) hud.toast('Подарок принят — ждём подтверждения отправителя…', 'good');
    return ok;
  }
  if (action === 'decline') return mp.respondGift(String(payload || ''), false);
  if (action === 'cancel') return mp.cancelGift(String(payload || ''));
  return false;
}

function createMultiplayer() {
  mp = new MultiplayerController({
    getProfile: getNetProfile,
    handlers: {
      onRoomChange: (ui) => {
        try { menus?.setNetworkState(ui); } catch { /* UI must not break net */ }
        try {
          chat?.setVisible(ui.role !== 'offline');
          chat?.setEnabled(ui.role !== 'offline' && (ui.role === 'host' || ui.phase === 'connected'));
        } catch { /* chat must not break net */ }
      },
      onNotice: (text, kind) => { try { hud?.toast(text, kind || 'info', 3800); } catch { /* ignore */ } },
      onChatMessage: (msg) => { try { chat?.addMessage(msg); } catch { /* ignore */ } },
      onChatHistory: (list) => { try { chat?.setHistory(list); } catch { /* ignore */ } },
      onChatClear: () => { try { chat?.clear(); } catch { /* ignore */ } },
      onRoleChange: onNetRoleChange,
      onSelfHoodieChange: (key) => {
        try { character?.setHoodie?.(mp?.role === 'guest' ? (key || null) : null); } catch { /* ignore */ }
      },
      onWorldUpdate: () => { try { syncMultiplayerVisuals(0.1); } catch { /* ignore */ } },
      onGiftRefund: (gift) => {
        try {
          if (!gift) return;
          if (gift.kind === 'money') state.addCoins(gift.amount, 'giftRefund');
          else if (gift.kind === 'box' && gift.item) state.restoreInventoryItem(gift.item);
          state.save();
        } catch { /* inventory must not break net */ }
      },
      onGiftReceive: (offer) => {
        try {
          if (!offer) return false;
          if (offer.kind === 'money') {
            state.addCoins(offer.amount, 'gift');
            state.save();
            return true;
          }
          if (offer.kind === 'box') {
            const tier = Math.max(0, Math.min(RARITIES.length - 1, Math.round(Number(offer.item?.tier) || 0)));
            const zone = Math.max(1, Math.min(10, Math.round(Number(offer.item?.zone) || 1)));
            const item = state.makeBoxItem({
              zoneIndex: zone - 1, slotIndex: 0, tier,
              upgraded: Boolean(offer.item?.upgraded),
            });
            const ok = state.addGiftBox(item);
            state.save();
            return ok;
          }
        } catch { /* ignore */ }
        return false;
      },
    },
  });
  network = mp;
  try { menus?.setNetworkState(mp.getUiState()); } catch { /* ignore */ }
}

// ---------------------------------------------------------------- callbacks: stairs / entrance / upgrades
function onPendulumHit(z) {
  void z;
  hud.flash('red');
  hud.toast('Мешок-молот сбил тебя с ног!', 'bad', 2200);
  player.shake(0.55);
}

function onStairsSale(result) {
  const def = FLOORS[(result.floor || 1) - 1];
  hud.flash('gold');
  hud.toast(
    `Продано ${result.count} коробк${result.count === 1 ? 'а' : result.count < 5 ? 'и' : ''} за ${formatMoney(result.total)} ₽ · этаж ${result.floor} «${def.name}» (×${result.floorMult})`,
    'gold', 4200,
  );
}

function onEntranceDecision(result) {
  if (!result) return;
  if (!result.correct) player.shake(0.28);
}

// ---------------------------------------------------------------- ambience & music
function ambienceProfile() {
  if (!started) return 'none';
  if (currentLocation === 'field') return 'field';
  return 'indoor';
}

// Music playlist family: hub (calm/mysterious), field (quiet eerie ambience)
// or chase (active track while escaping 0 IQ MONSTER with a box).
function musicStateNow() {
  if (!started || fatalShown) return 'none';
  if (field && field.carried) {
    const m = field.monsters?.[field.carried.zoneIndex];
    if (m && (m.state === 'waking' || m.state === 'chasing')) return 'chase';
  }
  if (currentLocation === 'field') return 'field';
  return 'hub';
}

// 0 while cutscenes/videos play, 0.45 in the pause menu, 1 during gameplay.
function musicDuckNow() {
  if (!started || fatalShown) return 0;
  if (caughtLock || menus?.isCaughtOpen?.() || menus?.isVideoModalOpen?.()) return 0;
  if (menus?.isPaused() || (biology && biology.isQuizOpen())) return 0.45;
  return 1;
}

function updateMusicNow(dt) {
  if (!audio) return;
  try {
    audio.setMusicState(musicStateNow());
    audio.setMusicDuck(musicDuckNow());
    audio.updateMusic(dt);
  } catch { /* music must never break the game loop */ }
}

// ---------------------------------------------------------------- intro
function onIntroDone() {
  if (started) return;
  started = true;
  caughtLock = false;
  lastTime = performance.now();
  hud.show();
  try { document.activeElement?.blur?.(); } catch { /* ignore */ }
  currentLocation = getLocation(player.x, player.z);
  applyAmbienceNow();
  refreshLocationUi(true);
  hud.flash('gold');
  setTimeout(() => {
    if (started) hud.toast('Ты в Центре. Поле — на юге, Лестница — на севере, Зона входа — на востоке, Прокачки — на западе.', 'info', 5600);
  }, 500);
  setTimeout(() => {
    if (!started) return;
    const help = touchUiEnabled
      ? 'Джойстик слева — бег, свайп по экрану — камера, кнопки справа — действие и прыжок. Пауза — кнопка сверху.'
      : 'Esc / P — меню, настройки и индекс эдитов. WASD — бег, E — действие, Space — прыжок.';
    hud.toast(help, 'info', 5600);
  }, 1500);
  if (state.migrationNote) {
    const note = state.migrationNote;
    state.migrationNote = null;
    setTimeout(() => { if (started) hud.toast(note, 'gold', 6500); }, 4200);
  }
  if (getStrengthOverride() != null) {
    setTimeout(() => {
      if (started) hud.toast('Локальный запуск (не GitHub Pages): сила 100 — все коробки и этажи открыты.', 'info', 5200);
    }, 2800);
  }
}

// ---------------------------------------------------------------- settings
function applySettings(s) {
  if (!renderer || !s) return;
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  const dpr = window.devicePixelRatio || 1;
  let basePR;
  if (s.quality === 'high') basePR = Math.min(dpr, 2);
  else if (s.quality === 'medium') basePR = Math.min(dpr, 1.25);
  else basePR = Math.min(dpr, 0.9);
  basePR = Math.max(0.65, basePR);
  // Dynamic resolution from the weak-device optimizer (applies on top of DPR).
  const pr = Math.max(0.4, basePR * (perf ? perf.scale : 1));
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  if (composer) {
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
  }
  useBloom = s.quality === 'high' && !(perf && perf.bloomOff);
  if (bloomPass) bloomPass.enabled = useBloom;
  if (camera) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
  if (hud) hud.setControlsVisible(s.hints !== false);
  if (!s.pointerLock && document.pointerLockElement) document.exitPointerLock();
}

function onMenusSettingsChanged(s) {
  applySettings(s);
}

function onAmbienceToggle() {
  if (!audio || !audio.ctx) return;
  audio.setAmbience(audio.settings.ambience ? ambienceProfile() : 'none');
}

function onResetProgress() {
  // Withdraw any escrowed outgoing gifts before wiping the local state, so
  // their refunds do not land in the freshly reset save.
  try {
    const outgoing = mp?.getUiState?.().gifts?.outgoing || [];
    for (const g of outgoing) mp.cancelGift(g.gid);
  } catch { /* network must not block reset */ }
  state.reset();
  character?.setPantsAccident?.(false);
  bioQuiz?.hide();
  caughtLock = false;
  resetInputState();
  player.resetToSpawn();
  simTime = 0;
  savedAt = 0;
  renderTime = 0;
  currentLocation = getLocation(player.x, player.z);
  lastStairsFloor = 0;
  currentKiosk = null; currentSlot = null; currentDoorFloor = null;
  if (document.pointerLockElement) document.exitPointerLock();
  applyAmbienceNow();
  refreshLocationUi(true);
  resetNoticeUntil = performance.now() + 1200;
  hud.toast('Прогресс сброшен. Ты снова в Центре — начнём заново!', 'info', 3600);
  if (menus.isPaused()) menus.closePause();
}

// ---------------------------------------------------------------- interaction
function performInteract() {
  if (!canGameplayInput() || caughtLock) return;
  const loc = currentLocation;
  if (loc === 'field') {
    const slot = field.getNearestSlot(2.25);
    if (slot) field.tryPickup(slot);
  } else if (loc === 'stairs') {
    const f = stairs.getNearDoor(player);
    if (f != null) {
      if (!state.inventory.length) {
        audio.play('denied');
        hud.toast('Инвентарь пуст — сначала принеси коробку с Поля.', 'info', 2600);
      } else {
        stairs.sellAtDoor(f);
      }
    }
  } else if (loc === 'upgrades') {
    if (currentKiosk) upgrades.buy(currentKiosk.key, 'world');
  }
}

function decideEntrance(admit, source = 'hud') {
  if (!canGameplayInput() || caughtLock) return false;
  if (currentLocation !== 'entrance') return false;
  return entrance.decide(admit, source);
}

function raycastEntranceButtons(clientX, clientY) {
  if (!hubWorld?.deskButtons) return false;
  getPointerNdc(clientX, clientY);
  raycaster.setFromCamera(ndc, camera);
  return entrance.handleCanvasClick(raycaster);
}

function isHoveringDeskButton(clientX, clientY) {
  if (!hubWorld?.deskButtons || currentLocation !== 'entrance' || entrance.mode !== 'waiting') return false;
  getPointerNdc(clientX, clientY);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects([hubWorld.deskButtons.green.group, hubWorld.deskButtons.red.group], true);
  return hits.length > 0 && hits[0].distance < 14;
}

// ---------------------------------------------------------------- location UI
const WEATHER_ICONS = ['🏠'];

function refreshLocationUi(force = false) {
  if (!started || !hud) return;
  const loc = currentLocation;
  const x = player.x, y = player.y, z = player.z;
  const inField = loc === 'field';
  const inStairs = loc === 'stairs';
  const inEntrance = loc === 'entrance';
  const inUpgrades = loc === 'upgrades';

  entrance.setHudVisible(inEntrance);
  upgrades.setHudVisible(inUpgrades);

  // ---------- zone badge
  if (inField) {
    const zone = getZoneByZ(z) || ZONES[zoneIdxClamp(z)];
    const rarity = getRarity(zone.tier);
    hud.setLocation({
      icon: '🌾',
      eyebrow: `ПОЛЕ · ЗОНА ${zone.number}/${ZONES.length}`,
      title: rarity.name,
      sub: `Коробка ₽${rarity.price} · ${rarity.minutes} мин · сила ${rarity.reqStr}`,
      theme: 'field',
    });
  } else if (inStairs) {
    const f = stairs.floorAtY(y);
    if (f === 0) {
      hud.setLocation({ icon: '🪜', eyebrow: 'ЛЕСТНИЦА · 6 ЭТАЖЕЙ', title: 'Площадка у лестницы', sub: 'Поднимись на этаж и продай коробки у двери', theme: 'stairs' });
    } else {
      const def = FLOORS[f - 1];
      hud.setLocation({ icon: '🪜', eyebrow: `ЛЕСТНИЦА · ЭТАЖ ${f}`, title: `${def.name} · ×${def.mult}`, sub: def.desc, theme: 'stairs' });
    }
  } else if (inEntrance) {
    hud.setLocation({ icon: '🪪', eyebrow: 'ЗОНА ВХОДА', title: 'Проверка документов', sub: 'F — допустить · R — аномалия · Tab — освободить мышь для кнопок', theme: 'entrance' });
  } else if (inUpgrades) {
    hud.setLocation({ icon: '⚡', eyebrow: 'ПРОКАЧКИ', title: 'Зона прокачки', sub: 'Скорость · сила · удача — подойди к киоску и нажми E', theme: 'upgrades' });
  } else if (loc === 'south_corridor') {
    hud.setLocation({ icon: '🌿', eyebrow: 'КОРИДОР', title: 'К Полю', sub: 'Впереди 10 зон, 10 редкостей и 0 IQ MONSTER', theme: 'field' });
  } else if (loc === 'north_corridor') {
    hud.setLocation({ icon: '🪜', eyebrow: 'КОРИДОР', title: 'К Лестнице', sub: '6 этажей · чем выше, тем больше множитель продажи', theme: 'stairs' });
  } else if (loc === 'east_corridor') {
    hud.setLocation({ icon: '🪪', eyebrow: 'КОРИДОР', title: 'К Зоне входа', sub: 'Смена — 15 человек · верно +5, ошибка −10 монет', theme: 'entrance' });
  } else if (loc === 'west_corridor') {
    hud.setLocation({ icon: '⚡', eyebrow: 'КОРИДОР', title: 'К Прокачкам', sub: 'Трать монеты на скорость, силу и удачу', theme: 'upgrades' });
  } else {
    hud.setLocation({ icon: '🏠', eyebrow: 'ЦЕНТР · БЕЗОПАСНАЯ ЗОНА', title: 'Центр', sub: 'Поле — юг · Лестница — север · Вход — восток · Прокачки — запад', theme: '' });
  }

  // ---------- contextual HUD panels
  const chase = field.getChase();
  if (inField) {
    const zone = getZoneByZ(z) || ZONES[0];
    let hint;
    if (chase) hint = '0 IQ MONSTER гонится за тобой! Беги в Центр!';
    else if (field.carried) hint = 'Беги в Центр — там коробка попадёт в инвентарь';
    else if (state.inventory.length >= 10) hint = 'Инвентарь полон (10/10) — продай коробки на Лестнице';
    else hint = 'Подойди к ящику и нажми E. Монстр проснётся и погонится за тобой';
    hud.updateFieldHud({
      zoneIndex: zone.index,
      rarity: getRarity(zone.tier),
      chaseZone: chase ? chase.zoneIndex : null,
      chaseState: chase ? chase.state : '',
      hint,
    });
  } else {
    hud.updateFieldHud(null);
  }

  if (chase) {
    hud.updateChaseHud({
      dist: chase.dist,
      state: chase.state,
      zoneNumber: chase.zone.number,
    });
  } else {
    hud.updateChaseHud(null);
  }

  if (inStairs) {
    hud.updateStairsHud(stairs.getHudState(player, true));
  } else {
    hud.updateStairsHud(null);
  }

  if (force) currentFieldInfoKey = '';
  void force;
  void WEATHER_ICONS;
}

function zoneIdxClamp(z) {
  const idx = Math.floor((z - FIELD.startZ) / FIELD.zoneLength);
  return clamp(idx, 0, ZONES.length - 1);
}

// ---------------------------------------------------------------- prompts
function refreshInteraction() {
  if (!started) return;
  if (!isSimActive() || caughtLock) {
    hud.setPrompt(null);
    hud.setHoverCard(null);
    return;
  }
  const loc = currentLocation;
  if (loc === 'field') {
    const slot = field.getNearestSlot(2.25);
    currentSlot = slot;
    if (!slot) {
      hud.setPrompt(null);
      hud.setHoverCard(null);
      return;
    }
    const rarity = getRarity(slot.tier);
    const canPick = field.canPickSlot(slot);
    const secs = field.timerSeconds(slot);
    const mm = Math.floor(secs / 60);
    const ss = Math.floor(secs % 60);
    const timer = `${mm}:${String(ss).padStart(2, '0')}`;
    const full = state.inventory.length >= 10;
    const carrying = Boolean(field.carried);
    const locked = carrying || full || !canPick;
    let sub = `₽${rarity.price} · ${rarity.minutes} мин · осталось ${timer}`;
    if (!canPick) sub += ` · нужна сила ${rarity.reqStr} (у тебя ${getStrength(state.data)})`;
    else if (full) sub += ' · инвентарь полон (10/10)';
    else if (carrying) sub += ' · сначала донеси текущую коробку';
    hud.setPrompt({
      key: 'E',
      title: `Взять коробку «${rarity.name}»${slot.upgraded ? ' ★' : ''} · зона ${slot.zone.number}`,
      sub,
      locked,
    });
    hud.setHoverCard(null);
  } else if (loc === 'stairs') {
    currentSlot = null;
    const f = stairs.getNearDoor(player);
    currentDoorFloor = f;
    if (f == null) {
      hud.setPrompt(null);
      hud.setHoverCard(null);
      return;
    }
    const def = FLOORS[f - 1];
    const quote = stairs.getDoorQuote(f);
    if (!quote.count) {
      hud.setPrompt({ key: 'E', title: `Дверь продажи · этаж ${f} «${def.name}»`, sub: 'Инвентарь пуст — сначала принеси коробку с Поля', locked: true });
    } else {
      const luckPct = Math.round((quote.luckMult - 1) * 100);
      hud.setPrompt({
        key: 'E',
        title: `Продать ${quote.count} коробк${quote.count === 1 ? 'у' : quote.count < 5 ? 'и' : ''} за ${formatMoney(quote.total)} ₽`,
        sub: `Этаж ${f} «${def.name}» · множитель ×${def.floorMult}${luckPct > 0 ? ` · удача +${luckPct}%` : ''}`,
        locked: false,
      });
    }
    hud.setHoverCard(null);
  } else if (loc === 'upgrades') {
    currentSlot = null; currentDoorFloor = null;
    if (!currentKiosk) {
      hud.setPrompt(null);
      hud.setHoverCard(null);
      return;
    }
    const key = currentKiosk.key;
    const def = UPGRADE_DEFS[key];
    const lvl = state.getUpgradeLevel(key);
    const cost = state.getUpgradeCost(key);
    if (cost == null) {
      hud.setPrompt({
        key: 'E', title: `${def.icon} ${def.name} · максимум`,
        sub: Number.isFinite(def.max) ? `Достигнут максимум: ${lvl} / ${def.max}` : 'Максимальный уровень',
        locked: true,
      });
    } else {
      const afford = state.coins >= cost;
      const idx = UPGRADE_KEYS.indexOf(key) + 1;
      hud.setPrompt({
        key: 'E',
        title: `${def.icon} ${def.name}: ур. ${lvl} → ${lvl + 1} за ${cost} монет`,
        sub: afford ? `Хватает! Также можно нажать ${idx} или кликнуть по карточке` : `Не хватает ${cost - state.coins} монет · клавиша ${idx}`,
        locked: !afford,
      });
    }
    hud.setHoverCard(null);
  } else {
    currentSlot = null; currentDoorFloor = null;
    hud.setPrompt(null);
    hud.setHoverCard(null);
  }
}

// ---------------------------------------------------------------- world state helpers
let jumpBuffer = 0;      // small jump buffer (seconds remaining)
let renderTime = 0;
let savedAt = 0;
let lastPointer = { x: 0, y: 0 };

function resetInputState() {
  keys.clear();
  jumpBuffer = 0;
  dragging = false;
  pointerDown = null;
  dragMoved = 0;
  resetTouchStick();
}

function isSimActiveNow() {
  return started && !fatalShown && Boolean(menus)
    && !menus.isPaused() && !menus.isCaughtOpen() && !menus.isVideoModalOpen() && !menus.isGiftModalOpen() && !caughtLock
    && !(biology && biology.isQuizOpen());
}

function setWorldVisibility() {
  if (!fieldScene || !stairsScene) return;
  // Keep the whole world rendered: doorways line up along the main axis, so
  // hiding the Field or the stairs while standing inside would let the empty
  // background show through (a black/magenta "hole" in the distance).
  fieldScene.root.visible = true;
  stairsScene.root.visible = true;
}

function applyAmbienceNow() {
  if (!audio || !audio.ctx) return;
  audio.setAmbience(ambienceProfile());
}

// ---------------------------------------------------------------- audio unlock
function unlockAudioOnce() {
  if (!audio) return;
  let created = false;
  if (!audio.ctx) { audio.unlock(); created = true; }
  else if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
  if (created) applyAmbienceNow();
}
window.addEventListener('pointerdown', unlockAudioOnce, { capture: true });
window.addEventListener('keydown', unlockAudioOnce, { capture: true });

// ---------------------------------------------------------------- touch controls
function detectTouchPreferred() {
  try {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const noHover = window.matchMedia('(hover: none)').matches;
    const anyFine = window.matchMedia('(any-pointer: fine)').matches;
    return (coarse || (noHover && !anyFine)) && (navigator.maxTouchPoints > 0 || 'ontouchstart' in window);
  } catch { return false; }
}

function resetTouchStick() {
  touchInput.active = false;
  touchInput.pointerId = null;
  touchInput.x = 0;
  touchInput.y = 0;
  const stick = $id('touch-stick');
  const knob = $id('touch-stick-knob');
  if (stick) stick.classList.remove('is-active');
  if (knob) knob.style.transform = '';
}

function setTouchUi(enabled) {
  touchUiEnabled = Boolean(enabled);
  document.documentElement.classList.toggle('touch-device', touchUiEnabled);
  const root = $id('touch-controls');
  if (root) root.setAttribute('aria-hidden', touchUiEnabled ? 'false' : 'true');
  if (!touchUiEnabled) resetTouchStick();
}

function updateTouchStick(ev) {
  const base = $id('touch-stick-base') || $id('touch-stick');
  if (!base) return;
  const rect = base.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const radius = Math.max(28, rect.width * 0.3);
  let dx = (ev.clientX - cx) / radius;
  let dy = (ev.clientY - cy) / radius;
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  const knob = $id('touch-stick-knob');
  if (knob) knob.style.transform = `translate(${(dx * radius).toFixed(1)}px, ${(dy * radius).toFixed(1)}px)`;
  const mag = Math.min(1, Math.hypot(dx, dy));
  const dead = 0.14;
  if (mag < dead) { touchInput.x = 0; touchInput.y = 0; return; }
  const k = (mag - dead) / (1 - dead) / mag;
  touchInput.x = clamp(dx * k, -1, 1);
  touchInput.y = clamp(-dy * k, -1, 1);
}

function bindTouchControls() {
  const stick = $id('touch-stick');
  const jumpBtn = $id('touch-jump');
  const interactBtn = $id('touch-interact');

  stick?.addEventListener('pointerdown', (ev) => {
    if (!canGameplayInput() || caughtLock) return;
    if (touchInput.active && touchInput.pointerId !== ev.pointerId) return;
    touchInput.active = true;
    touchInput.pointerId = ev.pointerId;
    stick.classList.add('is-active');
    try { stick.setPointerCapture(ev.pointerId); } catch { /* synthetic / unsupported */ }
    updateTouchStick(ev);
    ev.preventDefault();
    ev.stopPropagation();
  });

  const pressButton = (btn, fn) => {
    btn?.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!canGameplayInput() || caughtLock) return;
      fn();
    });
    btn?.addEventListener('contextmenu', (ev) => ev.preventDefault());
  };
  pressButton(jumpBtn, () => { jumpBuffer = 0.16; });
  pressButton(interactBtn, () => { performInteract(); });
  stick?.addEventListener('contextmenu', (ev) => ev.preventDefault());

  window.addEventListener('pointermove', (ev) => {
    if (!touchInput.active || ev.pointerId !== touchInput.pointerId) return;
    if (!canGameplayInput() || caughtLock) { resetTouchStick(); return; }
    updateTouchStick(ev);
    ev.preventDefault();
  }, { passive: false });
  const endStick = (ev) => {
    if (!touchInput.active || ev.pointerId !== touchInput.pointerId) return;
    resetTouchStick();
  };
  window.addEventListener('pointerup', endStick);
  window.addEventListener('pointercancel', endStick);
}

// Any real finger touch switches the compact touch UI on (also on hybrid
// laptops/tablets); a mouse pointer switches input back to mouse mode.
window.addEventListener('pointerdown', (ev) => {
  if (ev.pointerType === 'touch') {
    usingTouch = true;
    if (!touchUiEnabled) setTouchUi(true);
  } else if (ev.pointerType === 'mouse') {
    usingTouch = false;
  }
}, { capture: true });

// ---------------------------------------------------------------- pointer lock
function wantsPointerLock() {
  if (!renderer || !started) return false;
  if (usingTouch) return false; // touch devices use drag / joystick instead
  if (!menus.getSettings().pointerLock) return false;
  if (!isSimActiveNow()) return false;
  return true;
}

function requestPointerLockSafe() {
  if (!wantsPointerLock()) { pendingRelock = false; return; }
  const el = renderer.domElement;
  if (document.pointerLockElement === el) { pendingRelock = false; return; }
  try {
    const p = el.requestPointerLock?.();
    if (p && typeof p.catch === 'function') p.catch(() => { /* retried on next user gesture */ });
  } catch { /* ignore */ }
}

document.addEventListener('pointerlockchange', () => {
  const locked = Boolean(renderer) && document.pointerLockElement === renderer.domElement;
  if (locked) {
    pointerLocked = true;
    pendingRelock = false;
    unlockIntent = false;
    dragging = false;
    pointerDown = null;
    return;
  }
  const wasLocked = pointerLocked;
  const intentional = unlockIntent;
  pointerLocked = false;
  unlockIntent = false;
  if (wasLocked && !intentional && started && !fatalShown && menus && !menus.isPaused() && !menus.isCaughtOpen()
    && !menus.isGiftModalOpen() && !caughtLock && !(biology && biology.isQuizOpen())) {
    // Esc exited pointer lock: treat it as a pause request.
    if (menus.getSettings().pointerLock) menus.openPause('main');
  }
});
document.addEventListener('pointerlockerror', () => { pointerLocked = false; });

// If the browser refused to lock from a non-activating key (e.g. Esc), lock
// again on the very next key press or click.
function retryPendingRelock(ev) {
  if (!pendingRelock) return;
  if (!isSimActiveNow() || caughtLock) { pendingRelock = false; return; }
  if (ev.type === 'keydown' && ['Tab', 'Escape', 'KeyP'].includes(ev.code)) return;
  requestPointerLockSafe();
}
window.addEventListener('pointerdown', retryPendingRelock, { capture: true });
window.addEventListener('keydown', retryPendingRelock, { capture: true });

// ---------------------------------------------------------------- keyboard
function onKeyDown(ev) {
  if (fatalShown) return;
  const code = ev.code;
  if (isTypingTarget(ev.target)) return;
  if (!started) return;

  // Incoming gift modal: the recipient must accept or decline with its
  // buttons, so gameplay keys and pause toggles are blocked while it is open.
  if (menus.isGiftModalOpen()) {
    if (code === 'Escape' || code === 'KeyP' || code === 'Tab') ev.preventDefault();
    return;
  }

  // Biology quiz modal is open: answer with 1..4, continue with Enter/Space;
  // Escape/P/Tab are blocked so the pause menu cannot overlap the question.
  if (biology && biology.isQuizOpen()) {
    if (code === 'Escape' || code === 'KeyP' || code === 'Tab') { ev.preventDefault(); return; }
    const m = /^(?:Digit|Numpad)([1-4])$/.exec(code);
    if (m) {
      ev.preventDefault();
      if (!biology.isAnswered()) biology.answer(Number(m[1]) - 1);
      return;
    }
    if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
      ev.preventDefault();
      if (biology.isAnswered()) biology.closeQuiz();
      return;
    }
    return;
  }

  if (code === 'Escape' || code === 'KeyP') {
    if (menus.isCaughtOpen()) return;
    ev.preventDefault();
    if (menus.isVideoModalOpen()) { menus.closeVideoModal(); return; }
    if (menus.isPaused()) menus.closePause(); else menus.openPause('main');
    return;
  }
  if (!canGameplayInput() || caughtLock) return;

  // Enter opens multiplayer chat and focuses the input (Esc closes it).
  if ((code === 'Enter' || code === 'NumpadEnter') && mp && mp.role !== 'offline' && chat?.canFocus()) {
    ev.preventDefault();
    chat.openAndFocus();
    return;
  }

  // Do not let Space/Enter re-trigger a previously clicked HUD control.
  const ae = document.activeElement;
  if (ae && ae !== document.body && typeof ae.blur === 'function' && !isTypingTarget(ae)) {
    try { ae.blur(); } catch { /* ignore */ }
  }
  if (code === 'Tab') {
    ev.preventDefault();
    if (document.pointerLockElement === renderer.domElement) {
      unlockIntent = true;
      pendingRelock = false;
      document.exitPointerLock();
    } else {
      requestPointerLockSafe();
    }
    return;
  }
  if (ev.repeat) return;

  switch (code) {
    case 'KeyW': case 'KeyA': case 'KeyS': case 'KeyD':
    case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown':
      keys.add(code);
      ev.preventDefault();
      break;
    case 'Space':
      jumpBuffer = 0.16;
      ev.preventDefault();
      break;
    case 'KeyE':
      ev.preventDefault();
      performInteract();
      break;
    case 'KeyF':
      ev.preventDefault();
      decideEntrance(true, 'key');
      break;
    case 'KeyR':
      ev.preventDefault();
      decideEntrance(false, 'key');
      break;
    case 'Digit1': case 'Digit2': case 'Digit3':
    case 'Numpad1': case 'Numpad2': case 'Numpad3': {
      if (currentLocation === 'upgrades') {
        const n = Number(code.slice(-1));
        if (n >= 1 && n <= 3) upgrades.buyByIndex(n - 1);
      }
      break;
    }
    default: break;
  }
}

function onKeyUp(ev) {
  keys.delete(ev.code);
}

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => { resetInputState(); });

// ---------------------------------------------------------------- mouse / touch camera + 3D buttons
function onCanvasPointerDown(ev) {
  if (!renderer || !started || fatalShown) return;
  if (!canGameplayInput() || caughtLock) return;
  if (document.pointerLockElement === renderer.domElement) return;
  if (ev.button !== 0 && ev.button !== 1) return;
  if (ev.button === 1) return;
  if (dragging && pointerDown && pointerDown.id != null && pointerDown.id !== ev.pointerId) return;
  dragging = true;
  dragMoved = 0;
  pointerDown = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, type: ev.pointerType || 'mouse' };
  lastPointer = { x: ev.clientX, y: ev.clientY };
  // Green/red buttons on the 3D desk are clickable directly.
  if (currentLocation === 'entrance') {
    if (raycastEntranceButtons(ev.clientX, ev.clientY)) {
      dragging = false;
      pointerDown = null;
      ev.preventDefault();
      return;
    }
  }
  ev.preventDefault();
}

function onWindowPointerMove(ev) {
  if (!renderer || !started) return;
  const mult = (menus?.getSettings?.().sens ?? 100) / 100;

  if (document.pointerLockElement === renderer.domElement) {
    if (canGameplayInput() && !caughtLock) {
      const dx = ev.movementX || 0;
      const dy = ev.movementY || 0;
      if (dx || dy) player.rotateCamera(-dx * 0.0022 * mult, dy * 0.0018 * mult);
    }
    return;
  }

  if (dragging && pointerDown && (pointerDown.id == null || pointerDown.id === ev.pointerId)) {
    const dx = ev.clientX - lastPointer.x;
    const dy = ev.clientY - lastPointer.y;
    lastPointer = { x: ev.clientX, y: ev.clientY };
    if (dx || dy) {
      dragMoved += Math.abs(dx) + Math.abs(dy);
      if (canGameplayInput() && !caughtLock) {
        player.rotateCamera(-dx * 0.0034 * mult, dy * 0.0026 * mult);
      }
    }
  }

  // Cursor feedback over the 3D desk buttons in the Entrance zone.
  const canvas = renderer.domElement;
  if (currentLocation === 'entrance' && canGameplayInput() && !caughtLock) {
    const hover = isHoveringDeskButton(ev.clientX, ev.clientY);
    canvas.style.cursor = hover ? 'pointer' : (dragging ? 'grabbing' : 'grab');
  } else if (canvas.style.cursor) {
    canvas.style.cursor = '';
  }
}

function onWindowPointerUp(ev) {
  if (!pointerDown && !dragging) return;
  if (pointerDown && pointerDown.id != null && pointerDown.id !== ev.pointerId) return;
  const moved = dragMoved;
  const wasDown = Boolean(pointerDown);
  const downType = pointerDown?.type || 'mouse';
  dragging = false;
  pointerDown = null;
  dragMoved = 0;
  if (!renderer || !started || !wasDown) return;
  if (ev.button !== 0) return;
  if (!canGameplayInput() || caughtLock) return;
  if (moved > 6) return; // camera drag, not a click
  if (currentLocation === 'entrance') {
    if (raycastEntranceButtons(ev.clientX, ev.clientY)) return;
  }
  if (downType !== 'mouse') return; // touch tap: never request pointer lock
  requestPointerLockSafe();
}

function bindInput() {
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', (ev) => {
    if (pointerDown && pointerDown.id != null && pointerDown.id !== ev.pointerId) return;
    dragging = false; pointerDown = null; dragMoved = 0;
  });
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', onCanvasPointerDown);
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  bindTouchControls();
}

// ---------------------------------------------------------------- frame loop
let lastFrameAt = 0;
let lastWatchdogAt = 0;
let visualFrame = 0;
let lowPowerFieldDt = 0;
let lowPowerStairsDt = 0;
let lowPowerEntranceDt = 0;

/** Update remote player avatars from the latest network world. */
function syncMultiplayerVisuals(dt) {
  if (!mp) return;
  // Field boxes/monsters are local per player now; only avatars are networked.
  if (remotePlayers) remotePlayers.update(dt, mp.world?.players || null, mp.selfId);
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!renderer || !started || fatalShown) return;
  lastFrameAt = now;
  if (!lastTime) lastTime = now;
  const rawDt = Math.max(0, (now - lastTime) / 1000);
  lastTime = now;
  const dt = Math.max(0.0001, Math.min(0.05, rawDt));
  renderTime += dt;

  const active = isSimActiveNow();
  const settings = menus.getSettings();

  // Multiplayer: host broadcasts snapshots even while paused; guests send
  // their position/state and apply the latest host snapshot.
  if (mp) {
    mp.tick(dt);
    syncMultiplayerVisuals(dt);
  }
  updateMusicNow(dt);

  if (active) {
    const mult = settings.sens / 100;
    // Arrow keys orbit the camera.
    let yawIn = 0, pitchIn = 0;
    if (keys.has('ArrowLeft')) yawIn += 1;
    if (keys.has('ArrowRight')) yawIn -= 1;
    if (keys.has('ArrowUp')) pitchIn += 1;
    if (keys.has('ArrowDown')) pitchIn -= 1;
    if (yawIn !== 0 || pitchIn !== 0) {
      // In first-person (biology maze) ArrowUp looks up, matching the mouse.
      const pitchSign = player.isFirstPerson?.() ? -1 : 1;
      player.rotateCamera(yawIn * 1.9 * mult * dt, pitchIn * 0.95 * mult * pitchSign * dt);
    }

    // Player movement & physics (keyboard + virtual joystick).
    const keyFwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const keyRight = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const fwd = clamp(keyFwd + (touchUiEnabled ? touchInput.y : 0), -1, 1);
    const right = clamp(keyRight + (touchUiEnabled ? touchInput.x : 0), -1, 1);
    const wantJump = jumpBuffer > 0;
    const vyBefore = player.vy;
    player.update(dt, { forward: fwd, right, jump: wantJump });
    if (wantJump) {
      if (player.vy > vyBefore + 1) jumpBuffer = 0;
      else jumpBuffer = Math.max(0, jumpBuffer - dt);
    }

    simTime += dt;

    const loc = getLocation(player.x, player.z);
    if (loc !== currentLocation) {
      currentLocation = loc;
      applyAmbienceNow();
      // Release the cursor in the Entrance office so its HUD/3D buttons are
      // easy to click; the player can re-lock at any time with Tab or a click.
      if (loc === 'entrance' && document.pointerLockElement === renderer.domElement) {
        unlockIntent = true;
        document.exitPointerLock();
      }
    }

    // Every new ascent to floor 6 regenerates the biology maze layout.
    if (currentLocation === 'stairs') {
      const sf = stairs.floorAtY(player.y);
      if (sf !== lastStairsFloor) {
        if (sf === BIOLOGY_CLASS.floor && lastStairsFloor !== BIOLOGY_CLASS.floor) {
          refreshBiologyMazeOnAscent();
        }
        lastStairsFloor = sf;
      }
    } else {
      lastStairsFloor = 0;
    }

    // Weak-device optimization: purely visual systems of distant rooms are
    // updated at a reduced rate; gameplay collisions and movement stay exact.
    const perfLow = Boolean(perf && perf.lowPower);
    visualFrame += 1;
    if (!perfLow || (visualFrame & 1) === 0) hubWorld.update(simTime);
    field.update(dt, simTime);
    if (!perfLow || currentLocation === 'stairs') {
      stairs.update(dt, simTime, currentLocation === 'stairs');
      lowPowerStairsDt = 0;
    } else {
      lowPowerStairsDt += dt;
      if ((visualFrame % 3) === 0 || lowPowerStairsDt >= 0.14) {
        stairs.update(Math.min(0.2, lowPowerStairsDt), simTime, false);
        lowPowerStairsDt = 0;
      }
    }
    biology?.update(dt, simTime, currentLocation === 'stairs');
    if (!perfLow || currentLocation === 'entrance') {
      entrance.update(dt, simTime);
      lowPowerEntranceDt = 0;
    } else {
      lowPowerEntranceDt += dt;
      if ((visualFrame % 3) === 0 || lowPowerEntranceDt >= 0.14) {
        entrance.update(Math.min(0.2, lowPowerEntranceDt), simTime);
        lowPowerEntranceDt = 0;
      }
    }
    currentKiosk = upgrades.update(dt, simTime, currentLocation === 'upgrades');
    if (!perfLow) {
      fieldScene.update(dt, simTime);
      lowPowerFieldDt = 0;
    } else {
      lowPowerFieldDt += dt;
      if ((visualFrame % 3) === 0 || lowPowerFieldDt >= 0.14) {
        fieldScene.update(Math.min(0.2, lowPowerFieldDt), simTime);
        lowPowerFieldDt = 0;
      }
    }
  }

  setWorldVisibility();
  player.updateCamera(dt);

  if (active && isSimActiveNow()) {
    refreshLocationUi();
    refreshInteraction();
  } else {
    // Hide the interaction prompt while paused / watching an edit / caught.
    hud.setPrompt(null);
    hud.setHoverCard(null);
  }

  if (useBloom && composer) composer.render(dt);
  else renderer.render(scene, camera);

  // Adaptive resolution / bloom for weak devices (measures active frames).
  if (perf) {
    const ev = perf.sample(rawDt, { measure: active });
    if (ev && ev.changed) applySettings(settings);
  }

  // Periodic autosave (state mutations also save immediately).
  if (active && simTime - savedAt > 12) {
    savedAt = simTime;
    state.save();
  }
}

// ---------------------------------------------------------------- menus callbacks
function handlePauseButton() {
  if (menus.isVideoModalOpen()) { menus.closeVideoModal(); return true; }
  return false;
}

function handlePauseChange(paused) {
  resetInputState();
  if (paused) {
    try { chat?.closeInput(); } catch { /* ignore */ }
    pendingRelock = false;
    if (document.pointerLockElement) document.exitPointerLock();
  } else {
    lastTime = performance.now();
    if (started) {
      applyAmbienceNow();
      // Always re-acquire the mouse after resuming, no matter how pause was
      // closed. If the browser needs a real gesture (Esc), retry on the next
      // key press / click via retryPendingRelock. Touch input never locks.
      pendingRelock = !usingTouch;
      requestPointerLockSafe();
    }
  }
}

// ---------------------------------------------------------------- debug hooks
function installDebugHooks() {
  window.__KOROL__ = {
    get booted() { return true; },
    get started() { return started; },
    get location() { return currentLocation; },
    get player() { return player; },
    get character() { return character; },
    get state() { return state; },
    get bus() { return bus; },
    get audio() { return audio; },
    get hud() { return hud; },
    get menus() { return menus; },
    get intro() { return intro; },
    get field() { return field; },
    get stairs() { return stairs; },
    get entrance() { return entrance; },
    get upgrades() { return upgrades; },
    get network() { return network; },
    get multiplayer() { return mp; },
    get remotePlayers() { return remotePlayers; },
    get biology() { return biology; },
    get bioQuiz() { return bioQuiz; },
    get scenes() { return { hubWorld, fieldScene, stairsScene }; },
    get renderer() { return renderer; },
    get touchUi() { return touchUiEnabled; },
    get usingTouch() { return usingTouch; },
    touchState() {
      return {
        enabled: touchUiEnabled,
        usingTouch,
        active: touchInput.active,
        x: touchInput.x,
        y: touchInput.y,
        pointerId: touchInput.pointerId,
      };
    },
    teleport(x, y, z, opts = {}) {
      const prevFloor = lastStairsFloor;
      player.teleport(x, y, z, opts);
      currentLocation = getLocation(x, z);
      const newFloor = currentLocation === 'stairs' && stairs ? stairs.floorAtY(player.y) : 0;
      if (newFloor === BIOLOGY_CLASS.floor && prevFloor !== BIOLOGY_CLASS.floor) {
        refreshBiologyMazeOnAscent();
      }
      lastStairsFloor = newFloor;
      setWorldVisibility();
      player.updateCamera(0.016);
      if (menus?.isPaused()) menus.closePause();
      if (started) { applyAmbienceNow(); refreshLocationUi(true); refreshInteraction(); }
    },
    randomizeMaze() { return refreshBiologyMazeOnAscent(); },
    get mazeLayout() { return getMazeLayout(); },
    get mazeVersion() { return getMazeVersion(); },
    get mazeSegments() { return getMazeWallSegments(); },
    skipIntro() { intro?.finishImmediately(); },
    refresh() { if (started) { refreshLocationUi(true); refreshInteraction(); } },
    debug() {
      return {
        started,
        location: currentLocation,
        simTime, renderTime,
        player: {
          x: player.x, y: player.y, z: player.z, vy: player.vy,
          grounded: player.grounded, camYaw: player.camYaw, camPitch: player.camPitch,
          maxSpeed: +Number(player.maxSpeed || 0).toFixed(2),
          firstPerson: player.isFirstPerson?.() ?? false,
        },
        coins: state.coins,
        inventory: state.inventory.length,
        paused: menus.isPaused(),
        caughtOpen: menus.isCaughtOpen(),
        videoOpen: menus.isVideoModalOpen(),
        touch: { enabled: touchUiEnabled, usingTouch, active: touchInput.active, x: touchInput.x, y: touchInput.y },
        field: field.debugState(),
        stairs: stairs.debugInfo(),
        entrance: entrance.debugState(),
        upgrades: upgrades.debugState(),
        net: mp ? mp.getUiState() : null,
        remotes: remotePlayers ? remotePlayers.debugState() : [],
        biology: biology ? biology.debugState() : null,
        maze: getMazeLayout(),
        music: audio?.musicInfo ? audio.musicInfo() : null,
        perf: perf ? perf.debug() : null,
        chat: chat ? chat.debugState() : null,
      };
    },
  };
  window.__KOROL_BOOTED__ = true;
}

// ---------------------------------------------------------------- boot
async function boot() {
  // Enable compact touch UI up front on phones/tablets (coarse pointer).
  if (detectTouchPreferred()) {
    usingTouch = true;
    setTouchUi(true);
  }
  // Renderer with graceful WebGL failure message. On likely weak devices (or
  // when the saved quality is "low") skip MSAA and scene-heavy decorations up
  // front; the optimizer will further lower resolution/bloom if needed.
  let savedSettings = {};
  try { savedSettings = loadJSON(SETTINGS_KEY, {}) || {}; } catch { savedSettings = {}; }
  const lowEndGuess = guessLowEndDevice() || savedSettings.quality === 'low';
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: $id('game-canvas'),
      antialias: !lowEndGuess,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
  } catch (err) {
    showFatal('Не удалось запустить WebGL. Обнови браузер или включи аппаратное ускорение.', String(err?.message || err));
    return;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x0a0c10, 1);
  perf = new PerformanceOptimizer(renderer, { lowEndGuess });
  renderer.domElement.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    showFatal('WebGL-контекст потерян. Перезагрузи страницу (F5).', '');
  });

  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  renderer.setPixelRatio(Math.max(0.45, Math.min(window.devicePixelRatio || 1, 2) * perf.scale));
  renderer.setSize(w, h, false);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0c10);
  camera = new THREE.PerspectiveCamera(PLAYER.camera.fov, w / h, 0.1, 1400);
  camera.position.set(0, 3, 8);

  // Optional bloom post-processing (enabled on High quality in settings).
  try {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.26, 0.55, 0.86);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  } catch (err) {
    console.warn('[korol] composer disabled:', err);
    composer = null;
    bloomPass = null;
  }

  // ---- static 3D world (low-detail decorations on weak devices)
  hubWorld = buildHubWorld(scene);
  fieldScene = buildFieldScene(scene, { lowDetail: lowEndGuess || perf.lowPower });
  stairsScene = buildStairsScene(scene);
  character = createPlayerCharacter();
  scene.add(character.root);
  remotePlayers = new RemotePlayers({ scene });
  mpName = loadPlayerName();

  // ---- audio + intro (start preloading right away)
  audio = new AudioManager();
  intro = new IntroController({ onDone: onIntroDone, audio });
  intro.setProgress(0.02, 'Загрузка ресурсов…');

  try {
    assets = await preloadAssets(MANIFEST, (ratio) => {
      intro.setProgress(0.05 + ratio * 0.9, `Загрузка ресурсов… ${Math.round(ratio * 100)}%`);
    });
  } catch (err) {
    showFatal('Не удалось загрузить ресурсы игры. Проверь, что папка assets на месте.', String(err?.message || err));
    return;
  }
  intro.setProgress(0.98, 'Сборка мира…');

  // ---- state, UI, networking boundary
  bus = new EventBus();
  state = new GameState(assets, bus);
  hud = new Hud({ state, bus, assets });

  menus = new Menus({
    state, assets, audio, bus,
    callbacks: {
      onSettingsChange: onMenusSettingsChanged,
      onAmbienceToggle,
      onResetProgress,
      onPauseChange: handlePauseChange,
      onPauseButton: handlePauseButton,
      onNetworkAction: handleNetworkAction,
      onNetworkToast: (text, kind) => { try { hud?.toast(text, kind || 'info', 3200); } catch { /* ignore */ } },
      onGiftAction: handleGiftAction,
      onGiftModalChange: (open) => {
        resetInputState();
        if (open) {
          pendingRelock = false;
          if (document.pointerLockElement) {
            unlockIntent = true;
            document.exitPointerLock();
          }
        } else if (started) {
          lastTime = performance.now();
          pendingRelock = !usingTouch;
          requestPointerLockSafe();
        }
      },
    },
  });

  // ---- player controller
  player = new PlayerController({ hubWorld, fieldScene, stairsScene, audio, character, state });
  player.camera = camera;
  player.getCarry = () => (field && field.carried ? { tier: field.carried.tier } : null);
  player.onFall = () => {
    hud.flash('red');
    hud.toast('Неудача на Лестнице! Ты снова в самом низу, у подножия лестницы.', 'bad', 2600);
    player.shake(0.35);
  };

  // ---- logic systems
  field = new FieldSystem({
    fieldScene, assets, state, audio, bus, player,
    callbacks: {
      toast: (text, kind, duration) => hud.toast(text, kind || 'info', duration || 3200),
      onPickup: onFieldPickup,
      onDeliver: onFieldDeliver,
      onCaught: onFieldCaught,
      getOtherPositions: getOtherPlayerPositions,
    },
  });
  stairs = new StairsSystem({
    stairsScene, state, audio, bus, player,
    callbacks: {
      onPendulumHit,
      onSale: onStairsSale,
    },
  });
  // Floor 6 biology classroom: teacher, quiz and trousers accident.
  bioQuiz = new BioQuizUI({
    onAnswer: (idx) => { biology?.answer(idx); },
    onContinue: () => { biology?.closeQuiz(); },
  });
  biology = new BiologySystem({
    stairsRoot: stairsScene.root, state, audio, bus, player,
    callbacks: {
      onQuizShow: (payload) => openBioQuiz(payload),
      onQuizResult: (result) => {
        bioQuiz?.showResult(result);
        if (result.correct) hud.flash('gold'); else hud.flash('red');
      },
      onQuizClose: () => onBioQuizClosed(),
      onWrongTeleport: () => teleportToMazeStart(),
      onPantsAccident: (active) => { character?.setPantsAccident?.(Boolean(active)); },
    },
  });
  entrance = new EntranceSystem({
    scene, hubWorld, state, audio, bus, hud,
    callbacks: { onDecision: onEntranceDecision },
  });
  upgrades = new UpgradesSystem({
    scene, hubWorld, state, audio, bus, hud,
    callbacks: {
      getPlayerPos: () => ({ x: player.x, z: player.z }),
    },
  });

  // In-game multiplayer chat HUD.
  chat = new MultiplayerChat({
    onSend: (text) => {
      if (!mp) return false;
      const ok = mp.sendChat(text);
      if (!ok) {
        try { hud?.toast('Сообщение не отправлено — проверь подключение или подожди секунду.', 'bad', 2200); } catch { /* ignore */ }
      }
      return ok;
    },
    onFocusChange: (focused) => {
      resetInputState();
      if (focused) {
        pendingRelock = false;
        if (document.pointerLockElement) {
          unlockIntent = true;
          document.exitPointerLock();
        }
      } else if (started) {
        lastTime = performance.now();
        pendingRelock = !usingTouch;
        requestPointerLockSafe();
      }
    },
  });
  createMultiplayer();
  // Background / stalled-tab watchdog. Browsers throttle or pause
  // requestAnimationFrame in hidden or occluded tabs; keep the multiplayer
  // heartbeat (avatars, gifts) going. Field/Stairs simulation is local to each
  // player and never depends on the host's loop.
  lastFrameAt = performance.now();
  lastWatchdogAt = lastFrameAt;
  setInterval(() => {
    if (!mp || !started || fatalShown) return;
    const now = performance.now();
    if (now - lastFrameAt < 220) { lastWatchdogAt = now; return; } // rAF loop is alive
    const elapsed = Math.max(0.05, Math.min(0.6, (now - lastWatchdogAt) / 1000));
    lastWatchdogAt = now;
    try {
      mp.tick(elapsed);
      syncMultiplayerVisuals(Math.min(0.1, elapsed));
    } catch { /* network/sim must never break the game */ }
  }, 150);

  // ---- initial camera / visibility warm-up
  currentLocation = getLocation(player.x, player.z);
  setWorldVisibility();
  player.updateCamera(0.016);
  refreshLocationUi(true);
  installDebugHooks();
  bindInput();

  window.addEventListener('resize', () => {
    if (menus) applySettings(menus.getSettings());
  });
  const saveNow = () => { try { state?.save(); } catch { /* ignore */ } };
  const leaveNow = () => {
    try { mp?.leave({ silent: true }); } catch { /* ignore */ }
    saveNow();
  };
  window.addEventListener('beforeunload', leaveNow);
  window.addEventListener('pagehide', leaveNow);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveNow();
    else lastTime = performance.now();
  });

  // Warm up shaders while the loader is still on screen.
  try {
    if (useBloom && composer) composer.render(0.016);
    else renderer.render(scene, camera);
  } catch (err) {
    console.warn('[korol] warm-up render failed:', err);
    composer = null;
    bloomPass = null;
    useBloom = false;
  }
  intro.setProgress(1, 'Готово!');

  // Render loop runs from now on; gameplay starts when the intro finishes.
  lastTime = performance.now();
  requestAnimationFrame(frame);

  intro.playSequence(assets).catch((err) => {
    console.warn('[korol] intro failed, starting game:', err);
    if (!started) { try { intro.finishImmediately(); } catch { /* ignore */ } }
    if (!started) onIntroDone();
  });
}

boot().catch((err) => {
  console.error('[korol] boot failed:', err);
  showFatal('Не удалось запустить игру.', err?.stack || err?.message || String(err || 'Неизвестная ошибка'));
});


