import * as THREE from "three";
import {
  STREAK_WINDOW,
  accuracyPercent,
  advanceStreak,
  aimAnglesFromDirection,
  chooseTargetKind,
  clamp,
  clampPitch,
  clampPointToRoom,
  computeRoomBounds,
  directionFromAngles,
  formatClock,
  loadScoreTables,
  normalizeSessionMode,
  pointsForKill,
  radarBlipOffset,
  raySphereDistance,
  recordFleetScore,
  saveScoreTables,
  segmentSphereHit,
  shortestAngleDelta,
  stepAngle,
  streakMultiplier,
  wrapAngle,
  xrSessionInit,
  xrSessionType,
} from "./logic.js";
import {
  WEAPON_STYLES,
  buildTargetInstance,
  buildTurretRig,
  buildVrEnvironment,
  setTurretWeaponTheme,
  targetsForFleet,
} from "./models.js";

const TRIGGER_BUTTON = 0;
const PRIMARY_BUTTON = 4;
const SECONDARY_BUTTON = 5;
const STICK_DEADZONE = 0.16;

const PACE_CONFIG = {
  steady: { maxTargets: 5, spawnGap: 1.9, speedScale: 0.85 },
  busy: { maxTargets: 8, spawnGap: 1.25, speedScale: 1.0 },
  swarm: { maxTargets: 12, spawnGap: 0.8, speedScale: 1.18 },
};

const FLEET_META = [
  { id: "mixed", label: "Mixed armada" },
  { id: "scifi", label: "UFOs & sci-fi" },
  { id: "aviation", label: "Planes & airships" },
];

const setup = document.querySelector("#setup");
const form = document.querySelector("#settings");
const note = document.querySelector("#note");
const enter = document.querySelector("#enter");
const practiceButton = document.querySelector("#practice");
const exit = document.querySelector("#exit");
const overlay = document.querySelector("#overlay");
const statusEl = document.querySelector("#status");
const hintEl = document.querySelector("#hint");
const scoresContainer = document.querySelector("#scores");

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.domElement.classList.add("xr-view");
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType("local-floor");
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.02, 50);

const hemi = new THREE.HemisphereLight(0xf6f9ff, 0x3b473a, 1.15);
const sun = new THREE.DirectionalLight(0xfff3de, 1.65);
sun.position.set(1.4, 3.2, 1.2);
const rimLight = new THREE.DirectionalLight(0x8bc9ff, 0.65);
rimLight.position.set(-1.8, 1.6, -1.6);
scene.add(hemi, sun, rimLight);

const turret = buildTurretRig(WEAPON_STYLES.plasma);
turret.root.visible = false;
turret.reticle.group.visible = false;
scene.add(turret.root, turret.reticle.group, ...turret.beams);

const boltGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1);
boltGeo.rotateX(Math.PI / 2);
const sparkGeo = new THREE.BoxGeometry(0.028, 0.028, 0.028);
const ringGeo = new THREE.RingGeometry(0.06, 0.095, 22);
const flashGeo = new THREE.SphereGeometry(0.085, 8, 6);
const smokeGeo = new THREE.SphereGeometry(0.036, 6, 6);

const clock = { last: 0 };
function nextDelta(nowMs) {
  if (!clock.last) {
    clock.last = nowMs;
    return 0.016;
  }
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - clock.last) / 1000));
  clock.last = nowMs;
  return dt;
}
const targets = [];
const bolts = [];
const debris = [];
const shocks = [];
const flashes = [];
const popups = [];
const detectedPlanes = [];
const activeSelectHands = new Set();
const keys = new Set();

const tmp = {
  v1: new THREE.Vector3(),
  v2: new THREE.Vector3(),
  v3: new THREE.Vector3(),
  v4: new THREE.Vector3(),
  v5: new THREE.Vector3(),
  up: new THREE.Vector3(0, 1, 0),
  quat: new THREE.Quaternion(),
  mat: new THREE.Matrix4(),
  invMat: new THREE.Matrix4(),
  color: new THREE.Color(),
  euler: new THREE.Euler(0, 0, 0, "YXZ"),
  planeNormal: new THREE.Vector3(),
  planePoint: new THREE.Vector3(),
};

let sessionMode = "ar";
let fleetId = "mixed";
let aimMode = "controllers";
let weaponId = "plasma";
let paceId = "busy";
let roundSeconds = 60;
let lasersOn = true;
let soundOn = true;
let scanOn = true;

const xrSupported = { ar: null, vr: null };
let vrEnvironmentGroup = null;

let running = false;
let practicing = false;
let ending = false;
let roundLocked = false;
let scoreCommitted = false;
let storageFailed = false;
let highlightAt = 0;

let seatAnchored = false;
const seatAnchor = new THREE.Vector3(0, 1.35, 0);
let roomBounds = computeRoomBounds(seatAnchor);
let turretYaw = 0;
let turretPitch = 0.04;
let targetYaw = 0;
let targetPitch = 0.04;

let score = 0;
let kills = 0;
let shotsFired = 0;
let shotsHit = 0;
let streak = 0;
let bestStreak = 0;
let bestScore = 0;
let lastKillAt = 0;
let remaining = 60;
let spawnTimer = 0.4;
let fireCooldown = 0;
let nextBarrel = 0;
let prevPrimary = false;
let hudTimer = 0;
let statusTimer = 0;
let lockedTarget = null;
let startedAt = 0;
let scanRequested = false;
let scanning = false;

let practiceRoomGroup = null;
let pointerDown = false;
let pointerAimYaw = 0;
let pointerAimPitch = 0.05;

// Track per-hand state for independent twin guns and controller input.
const handRays = {
  left: { valid: false, origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), trigger: false, source: null },
  right: { valid: false, origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), trigger: false, source: null },
};

let audioCtx = null;
let noiseBuffer = null;

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

form.addEventListener("submit", (event) => event.preventDefault());

const sessionModeSelect = form.querySelector("#session-mode");
sessionModeSelect?.addEventListener("change", () => {
  sessionMode = normalizeSessionMode(sessionModeSelect.value);
  syncLaunchButton();
});

probeXrSupport();

enter.addEventListener("click", () => {
  if (running) return;
  applyForm();
  startAudio();

  // requestSession must run inside the click handler before any await.
  const mode = normalizeSessionMode(sessionMode);
  const sessionPromise = navigator.xr.requestSession(
    xrSessionType(mode),
    xrSessionInit(mode, overlay),
  );

  sessionPromise
    .then((session) => renderer.xr.setSession(session))
    .catch((error) => {
      const label = mode === "vr" ? "immersive VR" : "immersive AR";
      note.textContent = error?.message || `Could not start ${label}.`;
    });
});

practiceButton.addEventListener("click", () => {
  if (running) return;
  applyForm();
  startAudio();
  startPractice();
});

exit.addEventListener("click", () => {
  if (practicing) {
    leaveToSetup();
    return;
  }
  renderer.xr.getSession()?.end();
});

window.addEventListener("keydown", (event) => {
  keys.add(event.code);
  if (!practicing || !running) return;
  if (event.code === "Space" || event.code.startsWith("Arrow")) event.preventDefault();
  if (event.code === "Escape") leaveToSetup();
  if (event.code === "KeyR" && !event.repeat && roundLocked) restartRound();
});

window.addEventListener("keyup", (event) => keys.delete(event.code));

renderer.domElement.addEventListener("pointermove", (event) => {
  if (!practicing || !running) return;
  const nx = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
  const ny = (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  pointerAimYaw = -nx * 1.35;
  pointerAimPitch = clampPitch(-ny * 0.72 + 0.08);
});

renderer.domElement.addEventListener("pointerdown", (event) => {
  if (!practicing || !running) return;
  if (event.button !== 0) return;
  startAudio();
  if (roundLocked) {
    restartRound();
    return;
  }
  pointerDown = true;
});

window.addEventListener("pointerup", () => {
  pointerDown = false;
});

renderer.xr.addEventListener("sessionstart", () => {
  const session = renderer.xr.getSession();
  session?.addEventListener("selectstart", onSelectStart);
  session?.addEventListener("selectend", onSelectEnd);

  practicing = false;
  running = true;
  ending = false;
  startedAt = performance.now();
  scanRequested = false;
  scanning = false;
  activeSelectHands.clear();

  setup.hidden = true;
  overlay.style.display = "block";
  removePracticeRoom();
  removeVrEnvironment();
  if (sessionMode === "vr") {
    renderer.setClearColor(0x050914, 1);
    addVrEnvironment();
  } else {
    // Pure transparent passthrough so your real room shows straight through the turret.
    renderer.setClearColor(0x000000, 0);
  }
  hintEl.textContent = "Triggers fire · A/X recentre · B/Y exit";
  beginSession();
  clock.last = performance.now();
});

renderer.xr.addEventListener("sessionend", () => {
  const session = renderer.xr.getSession();
  session?.removeEventListener("selectstart", onSelectStart);
  session?.removeEventListener("selectend", onSelectEnd);
  if (!running) {
    overlay.style.display = "none";
    setup.hidden = false;
    return;
  }
  leaveToSetup();
});

function onSelectStart(event) {
  const hand = event.inputSource?.handedness === "left" ? "left" : "right";
  activeSelectHands.add(hand);
  if (roundLocked) restartRound();
}

function onSelectEnd(event) {
  const hand = event.inputSource?.handedness === "left" ? "left" : "right";
  activeSelectHands.delete(hand);
}

renderer.setAnimationLoop((time, frame) => {
  const dt = nextDelta(time || performance.now());
  const nowSec = (time || performance.now()) * 0.001;

  if (running) {
    if (frame && !practicing) {
      exitFromControllers(frame);
      if (sessionMode === "ar") syncRoomPlanes(frame);
      updateXrInputs(frame, dt);
    } else if (practicing) {
      updatePracticeInputs(dt);
    }
    stepGame(dt, nowSec);
  }

  renderer.render(scene, camera);
});

applyQuery();
renderScoreTables(0);
if (new URLSearchParams(location.search).has("practice")) {
  applyForm();
  startPractice();
}

function currentWeapon() {
  return WEAPON_STYLES[weaponId] || WEAPON_STYLES.plasma;
}

function applyForm() {
  sessionMode = normalizeSessionMode(form.querySelector("#session-mode")?.value);

  const fleetVal = form.querySelector("#fleet").value;
  fleetId = FLEET_META.some((f) => f.id === fleetVal) ? fleetVal : "mixed";

  const aimVal = form.querySelector("#aim").value;
  aimMode = aimVal === "head" || aimVal === "independent" ? aimVal : "controllers";

  const weaponVal = form.querySelector("#weapon").value;
  weaponId = WEAPON_STYLES[weaponVal] ? weaponVal : "plasma";

  const paceVal = form.querySelector("#pace").value;
  paceId = PACE_CONFIG[paceVal] ? paceVal : "busy";

  const roundVal = form.querySelector("#round").value;
  roundSeconds = roundVal === "endless" ? 0 : Math.max(0, Number(roundVal) || 60);

  lasersOn = form.querySelector("#lasers").checked;
  soundOn = form.querySelector("#sound").checked;
  scanOn = form.querySelector("#scan").checked;

  setTurretWeaponTheme(turret, currentWeapon());
  syncLaunchButton();
}

function applyQuery() {
  const params = new URLSearchParams(location.search);
  const modeParam = params.get("mode");
  if (modeParam && sessionModeSelect && (modeParam === "ar" || modeParam === "vr")) {
    sessionModeSelect.value = modeParam;
    sessionMode = modeParam;
  }
  for (const field of ["fleet", "aim", "weapon", "pace", "round"]) {
    const value = params.get(field);
    const select = form.querySelector(`#${field}`);
    if (!value || !select) continue;
    if ([...select.options].some((opt) => opt.value === value)) select.value = value;
  }
  if (params.get("lasers") === "0") form.querySelector("#lasers").checked = false;
  if (params.get("sound") === "0") form.querySelector("#sound").checked = false;
  syncLaunchButton();
}

function probeXrSupport() {
  if (!navigator.xr) {
    xrSupported.ar = false;
    xrSupported.vr = false;
    syncLaunchButton();
    return;
  }
  for (const mode of ["ar", "vr"]) {
    const support = navigator.xr.isSessionSupported(xrSessionType(mode)).catch(() => false);
    const timeout = new Promise((resolve) => setTimeout(() => resolve("timeout"), 1000));
    Promise.race([support, timeout]).then((result) => {
      if (result === true || result === false) {
        xrSupported[mode] = result;
        syncLaunchButton();
      }
    });
  }
}

function syncLaunchButton() {
  const mode = normalizeSessionMode(sessionModeSelect?.value || sessionMode);
  const label = mode === "vr" ? "VR" : "AR";
  const supported = xrSupported[mode];
  if (supported === false) {
    enter.disabled = true;
    enter.textContent = `${label} not available`;
    practiceButton.hidden = false;
    if (!running && !score) {
      note.textContent =
        mode === "vr"
          ? "This browser cannot start immersive VR. Use Practice on this screen to preview the starlit VR deck, or open the page in the Quest 3 browser."
          : "This browser cannot start immersive AR passthrough. Use Practice on this screen to test the turret with a mouse, or open the page in the Quest 3 browser.";
    }
  } else {
    enter.disabled = false;
    enter.textContent = mode === "vr" ? "Enter VR" : "Enter AR";
    if (xrSupported.ar === false || xrSupported.vr === false) practiceButton.hidden = false;
  }
}

function startPractice() {
  if (running) return;
  practicing = true;
  running = true;
  ending = false;
  pointerDown = false;
  pointerAimYaw = 0;
  pointerAimPitch = 0.05;

  setup.hidden = true;
  overlay.style.display = "block";
  document.body.classList.add("stage");
  renderer.domElement.classList.add("practice-view");
  removePracticeRoom();
  removeVrEnvironment();
  if (sessionMode === "vr") {
    renderer.setClearColor(0x050914, 1);
    addVrEnvironment();
    hintEl.textContent = "VR · Mouse/keys aim · Click/Space fires · Esc";
  } else {
    renderer.setClearColor(0x0d1215, 1);
    addPracticeRoom();
    hintEl.textContent = "AR · Mouse/keys aim · Click/Space fires · Esc";
  }
  seatAnchor.set(0, 1.35, 0);
  seatAnchored = true;
  roomBounds = computeRoomBounds(seatAnchor);
  turretYaw = 0;
  turretPitch = 0.05;
  targetYaw = 0;
  targetPitch = 0.05;

  beginSession();
  updatePracticeCamera();
  clock.last = performance.now();
}

function beginSession() {
  turret.root.visible = true;
  turret.reticle.group.visible = lasersOn;
  for (const beam of turret.beams) beam.visible = lasersOn;
  if (!practicing) seatAnchored = false;
  restartRound();
}

function restartRound() {
  clearDynamicObjects();
  score = 0;
  kills = 0;
  shotsFired = 0;
  shotsHit = 0;
  streak = 0;
  bestStreak = 0;
  lastKillAt = 0;
  roundLocked = false;
  scoreCommitted = false;
  highlightAt = 0;
  remaining = roundSeconds;
  spawnTimer = 0.25;
  fireCooldown = 0;
  nextBarrel = 0;
  lockedTarget = null;
  bestScore = loadScoreTables(localStorage)[fleetId][0]?.score || 0;

  for (const gun of turret.guns) {
    gun.recoil = 0;
    gun.heat = 0;
    gun.recoilGroup.position.z = 0;
    gun.group.rotation.set(0, 0, 0);
  }

  statusEl.textContent = "Turret online — shoot down the flyers";
  if (seatAnchored) spawnOpeningWave();
  drawAllHudPanels();
}

function spawnOpeningWave() {
  const pace = PACE_CONFIG[paceId] || PACE_CONFIG.busy;
  const pool = targetsForFleet(fleetId);
  const count = Math.min(4, pace.maxTargets);
  for (let i = 0; i < count; i += 1) {
    const def = pool[i % pool.length] || chooseTargetKind(pool);
    if (!def) continue;
    const spread = ((i / Math.max(1, count - 1)) - 0.5) * 1.1;
    spawnTarget(def, pace.speedScale, turretYaw + spread);
  }
}

function leaveToSetup() {
  commitScore();
  running = false;
  practicing = false;
  ending = false;
  pointerDown = false;
  activeSelectHands.clear();
  clearDynamicObjects();
  removePracticeRoom();
  removeVrEnvironment();

  turret.root.visible = false;
  turret.reticle.group.visible = false;
  for (const beam of turret.beams) beam.visible = false;

  overlay.style.display = "none";
  setup.hidden = false;
  document.body.classList.remove("stage");
  renderer.domElement.classList.remove("practice-view");
  renderer.setClearColor(0x000000, 0);
  note.textContent = resultNote();
  renderScoreTables(highlightAt);
}

function resultNote() {
  const label = FLEET_META.find((f) => f.id === fleetId)?.label || "Turret";
  if (storageFailed) return `${label} score ${score} could not be saved in this browser.`;
  if (highlightAt) return `${label} score ${score} (${kills} downed) made the high score table.`;
  if (score > 0) return `Round complete: ${score} points, ${kills} targets downed.`;
  const buttonLabel = sessionMode === "vr" ? "Enter VR" : "Enter AR";
  return `Session ended. ${buttonLabel} to climb back into the turret.`;
}

function commitScore() {
  if (scoreCommitted) return;
  scoreCommitted = true;
  highlightAt = 0;
  if (score <= 0) return;

  const at = Date.now();
  const tables = recordFleetScore(loadScoreTables(localStorage), fleetId, {
    score,
    kills,
    streak: bestStreak,
    at,
  });
  try {
    saveScoreTables(localStorage, tables);
    storageFailed = false;
  } catch (error) {
    console.warn(error);
    storageFailed = true;
    return;
  }
  if (tables[fleetId].some((entry) => entry.at === at)) highlightAt = at;
  bestScore = Math.max(bestScore, score);
  renderScoreTables(highlightAt);
}

// ---------------------------------------------------------------------------
// Input & Turret Aiming
// ---------------------------------------------------------------------------

function exitFromControllers(frame) {
  if (ending) return;
  for (const source of frame.session.inputSources) {
    if (!source.gamepad?.buttons[SECONDARY_BUTTON]?.pressed) continue;
    ending = true;
    frame.session.end();
    return;
  }
}

function updateXrInputs(frame, dt) {
  const xrCamera = renderer.xr.getCamera();
  xrCamera.getWorldPosition(tmp.v1);
  xrCamera.getWorldDirection(tmp.v2);

  if (!seatAnchored && tmp.v1.y > 0.35) {
    seatAnchor.copy(tmp.v1);
    seatAnchored = true;
    const headAngles = aimAnglesFromDirection(tmp.v2.x, tmp.v2.y, tmp.v2.z);
    turretYaw = headAngles.yaw;
    targetYaw = headAngles.yaw;
    turretPitch = clampPitch(headAngles.pitch * 0.5);
    targetPitch = turretPitch;
    roomBounds = computeRoomBounds(seatAnchor);
    if (!targets.length && !roundLocked) spawnOpeningWave();
  }

  const referenceSpace = renderer.xr.getReferenceSpace();
  handRays.left.valid = false;
  handRays.right.valid = false;
  handRays.left.trigger = activeSelectHands.has("left");
  handRays.right.trigger = activeSelectHands.has("right");
  handRays.left.source = null;
  handRays.right.source = null;

  let stickX = 0;
  let stickY = 0;
  let primaryPressed = false;

  for (const source of frame.session.inputSources) {
    const hand = source.handedness === "left" ? "left" : source.handedness === "right" ? "right" : null;
    const gp = source.gamepad;
    if (gp) {
      if (gp.buttons[PRIMARY_BUTTON]?.pressed) primaryPressed = true;
      const ax = gp.axes[2] ?? gp.axes[0] ?? 0;
      const ay = gp.axes[3] ?? gp.axes[1] ?? 0;
      if (Math.abs(ax) > STICK_DEADZONE) stickX += ax;
      if (Math.abs(ay) > STICK_DEADZONE) stickY += ay;
      if (hand && gp.buttons[TRIGGER_BUTTON]?.pressed) {
        handRays[hand].trigger = true;
      }
    }

    if (hand && referenceSpace && (source.targetRaySpace || source.gripSpace)) {
      const pose = frame.getPose(source.targetRaySpace || source.gripSpace, referenceSpace);
      if (pose) {
        tmp.mat.fromArray(pose.transform.matrix);
        handRays[hand].origin.setFromMatrixPosition(tmp.mat);
        tmp.quat.setFromRotationMatrix(tmp.mat);
        handRays[hand].dir.set(0, 0, -1).applyQuaternion(tmp.quat).normalize();
        handRays[hand].valid = true;
        handRays[hand].source = source;
      }
    }
  }

  // A or X button: restart finished round, or recentre turret seat.
  if (primaryPressed && !prevPrimary) {
    if (roundLocked) {
      restartRound();
    } else if (tmp.v1.y > 0.35) {
      seatAnchor.copy(tmp.v1);
      roomBounds = computeRoomBounds(seatAnchor);
      statusEl.textContent = "Turret recentred";
    }
  }
  prevPrimary = primaryPressed;

  const headAngles = aimAnglesFromDirection(tmp.v2.x, tmp.v2.y, tmp.v2.z);

  if (aimMode === "head" || aimMode === "independent") {
    targetYaw = headAngles.yaw;
    targetPitch = clampPitch(headAngles.pitch);
  } else {
    // Linked turret controller aiming: average both tracked rays, or prioritise firing hand.
    const left = handRays.left;
    const right = handRays.right;
    if (left.valid && right.valid) {
      if (left.trigger && !right.trigger) {
        tmp.v3.copy(left.dir);
      } else if (right.trigger && !left.trigger) {
        tmp.v3.copy(right.dir);
      } else {
        tmp.v3.copy(left.dir).add(right.dir);
        if (tmp.v3.lengthSq() < 1e-4) tmp.v3.copy(right.dir);
        else tmp.v3.normalize();
      }
      const angles = aimAnglesFromDirection(tmp.v3.x, tmp.v3.y, tmp.v3.z);
      targetYaw = angles.yaw;
      targetPitch = clampPitch(angles.pitch);
    } else if (right.valid) {
      const angles = aimAnglesFromDirection(right.dir.x, right.dir.y, right.dir.z);
      targetYaw = angles.yaw;
      targetPitch = clampPitch(angles.pitch);
    } else if (left.valid) {
      const angles = aimAnglesFromDirection(left.dir.x, left.dir.y, left.dir.z);
      targetYaw = angles.yaw;
      targetPitch = clampPitch(angles.pitch);
    } else {
      // Fallback before controllers wake: follow headset gaze smoothly.
      targetYaw = headAngles.yaw;
      targetPitch = clampPitch(headAngles.pitch);
    }
  }

  // Optional thumbstick fine-steering nudges yaw/pitch smoothly.
  if (Math.abs(stickX) > 0) targetYaw = wrapAngle(targetYaw - stickX * dt * 2.1);
  if (Math.abs(stickY) > 0) targetPitch = clampPitch(targetPitch - stickY * dt * 1.4);

  const yawSpeed = aimMode === "head" ? 9.0 : 8.5;
  turretYaw = stepAngle(turretYaw, targetYaw, yawSpeed * dt);
  turretPitch = clampPitch(turretPitch + clamp(targetPitch - turretPitch, -6.5 * dt, 6.5 * dt));

  handleFiring(dt, handRays.left.trigger, handRays.right.trigger);
}

function updatePracticeInputs(dt) {
  const turnSpeed = 1.9;
  const pitchSpeed = 1.3;
  if (keys.has("ArrowLeft") || keys.has("KeyA")) pointerAimYaw = wrapAngle(pointerAimYaw + turnSpeed * dt);
  if (keys.has("ArrowRight") || keys.has("KeyD")) pointerAimYaw = wrapAngle(pointerAimYaw - turnSpeed * dt);
  if (keys.has("ArrowUp") || keys.has("KeyW")) pointerAimPitch = clampPitch(pointerAimPitch + pitchSpeed * dt);
  if (keys.has("ArrowDown") || keys.has("KeyS")) pointerAimPitch = clampPitch(pointerAimPitch - pitchSpeed * dt);

  targetYaw = pointerAimYaw;
  targetPitch = pointerAimPitch;
  turretYaw = stepAngle(turretYaw, targetYaw, 10 * dt);
  turretPitch = clampPitch(turretPitch + clamp(targetPitch - turretPitch, -8 * dt, 8 * dt));

  updatePracticeCamera();
  const firing = pointerDown || keys.has("Space");
  handleFiring(dt, firing, firing);
}

function updatePracticeCamera() {
  // Position camera right inside the gunner's seat looking out over the twin guns.
  camera.position.copy(seatAnchor);
  const lookDir = directionFromAngles(turretYaw, turretPitch * 0.72);
  tmp.v1.set(
    seatAnchor.x + lookDir.x * 4,
    seatAnchor.y + lookDir.y * 4,
    seatAnchor.z + lookDir.z * 4,
  );
  camera.lookAt(tmp.v1);
}

function syncRoomPlanes(frame) {
  const detected = frame.detectedPlanes;
  const total = detected ? detected.size : 0;

  if (detected && total > 0) {
    const referenceSpace = renderer.xr.getReferenceSpace();
    if (referenceSpace) {
      detectedPlanes.length = 0;
      const samplePoints = [];
      for (const plane of detected) {
        const pose = frame.getPose(plane.planeSpace, referenceSpace);
        if (!pose) continue;
        tmp.mat.fromArray(pose.transform.matrix);
        const centre = new THREE.Vector3().setFromMatrixPosition(tmp.mat);
        const normal = new THREE.Vector3(0, 1, 0).transformDirection(tmp.mat).normalize();
        detectedPlanes.push({ centre, normal, orientation: plane.orientation });

        if (plane.polygon) {
          for (const pt of plane.polygon) {
            const worldPt = new THREE.Vector3(pt.x, pt.y, pt.z).applyMatrix4(tmp.mat);
            samplePoints.push(worldPt);
          }
        } else {
          samplePoints.push(centre);
        }
      }
      if (seatAnchored && samplePoints.length >= 4) {
        roomBounds = computeRoomBounds(seatAnchor, samplePoints);
      }
    }
  }

  if (!scanOn || scanRequested || total > 0 || scanning) return;
  if (performance.now() - startedAt < 4500) return;
  scanRequested = true;
  const session = frame.session;
  if (typeof session.initiateRoomCapture !== "function") return;
  scanning = true;
  statusEl.textContent = "Starting room scan…";
  session
    .initiateRoomCapture()
    .then(() => {
      scanning = false;
    })
    .catch(() => {
      scanning = false;
      statusEl.textContent = "Room scan dismissed — flying in default room space";
    });
}

// ---------------------------------------------------------------------------
// Core Simulation Step
// ---------------------------------------------------------------------------

function stepGame(dt, nowSec) {
  // Place turret rig at seated anchor.
  turret.root.position.copy(seatAnchor);
  if (vrEnvironmentGroup) vrEnvironmentGroup.position.set(seatAnchor.x, 0, seatAnchor.z);
  turret.yawGroup.rotation.y = turretYaw;
  turret.pitchGroup.rotation.x = turretPitch;

  // Independent gun swivels (or zeroed out for linked / gaze modes).
  if (!practicing && aimMode === "independent") {
    updateIndependentGunOrientation(0, handRays.left);
    updateIndependentGunOrientation(1, handRays.right);
  } else {
    turret.guns[0].group.rotation.set(0, 0, 0);
    turret.guns[1].group.rotation.set(0, 0, 0);
  }

  // Spring barrel recoil back to rest.
  for (const gun of turret.guns) {
    if (gun.recoil > 0) {
      gun.recoil = Math.max(0, gun.recoil - dt * 5.8);
      gun.recoilGroup.position.z = gun.recoil * 0.09;
    }
    if (gun.heat > 0) {
      gun.heat = Math.max(0, gun.heat - dt * 2.5);
    }
  }

  turret.root.updateMatrixWorld(true);

  // Compute aim convergence & lock-on reticle.
  const aimData = computeAimConvergence(nowSec);
  updateReticleAndLasers(aimData, nowSec);

  // Round clock & streak decay.
  if (!roundLocked) {
    if (roundSeconds > 0) {
      remaining -= dt;
      if (remaining <= 0) {
        remaining = 0;
        lockRound();
      }
    }
    if (streak > 0 && lastKillAt && (performance.now() - lastKillAt) / 1000 > STREAK_WINDOW) {
      streak = 0;
    }
  }

  // Spawn & animate flying targets.
  if (!roundLocked) maybeSpawnTarget(dt);
  updateTargets(dt, nowSec);
  updateBolts(dt);
  updateEffects(dt);

  // Refresh diegetic cockpit panels & overlay status smoothly.
  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.065;
    drawAllHudPanels();
  }
  statusTimer -= dt;
  if (statusTimer <= 0) {
    statusTimer = 0.25;
    updateStatusLine();
  }
}

function updateIndependentGunOrientation(index, ray) {
  const gun = turret.guns[index];
  if (!ray.valid) {
    gun.group.rotation.set(0, 0, 0);
    return;
  }
  // Convert world aim direction into pitchGroup local space.
  turret.pitchGroup.updateMatrixWorld(true);
  tmp.invMat.copy(turret.pitchGroup.matrixWorld).invert();
  tmp.v4.copy(ray.dir).transformDirection(tmp.invMat).normalize();
  const localAngles = aimAnglesFromDirection(tmp.v4.x, tmp.v4.y, tmp.v4.z);
  gun.group.rotation.order = "YXZ";
  gun.group.rotation.y = clamp(localAngles.yaw, -0.75, 0.75);
  gun.group.rotation.x = clamp(localAngles.pitch, -0.55, 0.75);
}

function computeAimConvergence() {
  const sightOrigin = tmp.v1.copy(seatAnchor);
  sightOrigin.y -= 0.08;
  const dirObj = directionFromAngles(turretYaw, turretPitch);
  const sightDir = tmp.v2.set(dirObj.x, dirObj.y, dirObj.z).normalize();

  let bestDist = 3.8;
  let bestTarget = null;

  for (const target of targets) {
    if (!target.alive) continue;
    const hitDist = raySphereDistance(
      sightOrigin.x,
      sightOrigin.y,
      sightOrigin.z,
      sightDir.x,
      sightDir.y,
      sightDir.z,
      target.group.position.x,
      target.group.position.y,
      target.group.position.z,
      target.def.radius * 1.4,
    );
    if (hitDist !== null && hitDist > 0.6 && hitDist < bestDist + 2.5) {
      if (!bestTarget || hitDist < bestDist) {
        bestDist = hitDist;
        bestTarget = target;
      }
    }
  }

  lockedTarget = bestTarget;
  const convergence = new THREE.Vector3()
    .copy(sightOrigin)
    .addScaledVector(sightDir, clamp(bestDist, 1.3, 6.5));

  return { sightOrigin: sightOrigin.clone(), sightDir: sightDir.clone(), convergence, locked: Boolean(bestTarget) };
}

function updateReticleAndLasers(aimData, nowSec) {
  turret.reticle.group.visible = lasersOn && !roundLocked;
  for (const beam of turret.beams) beam.visible = lasersOn && !roundLocked;
  if (!lasersOn || roundLocked) return;

  const weapon = currentWeapon();
  turret.reticle.group.position.copy(aimData.convergence);
  turret.reticle.group.lookAt(seatAnchor);
  const dist = aimData.convergence.distanceTo(seatAnchor);
  const scale = clamp(dist * 0.34, 0.55, 2.2) * (aimData.locked ? 0.85 : 1.0);
  turret.reticle.group.scale.setScalar(scale);

  if (aimData.locked) {
    turret.reticle.outerMat.color.setHex(0xff5a4a);
    turret.reticle.ticks.rotation.z = nowSec * 2.4;
  } else {
    turret.reticle.outerMat.color.setHex(weapon.boltColor);
    turret.reticle.ticks.rotation.z = Math.sin(nowSec * 0.9) * 0.12;
  }

  for (let i = 0; i < 2; i += 1) {
    const gun = turret.guns[i];
    const beam = turret.beams[i];
    const start = tmp.v3;
    gun.muzzle.getWorldPosition(start);

    const end = tmp.v4;
    if (!practicing && aimMode === "independent") {
      const ray = i === 0 ? handRays.left : handRays.right;
      if (ray.valid) {
        end.copy(start).addScaledVector(ray.dir, 3.8);
      } else {
        end.copy(aimData.convergence);
      }
    } else {
      end.copy(aimData.convergence);
    }

    const posAttr = beam.geometry.getAttribute("position");
    posAttr.setXYZ(0, start.x, start.y, start.z);
    posAttr.setXYZ(1, end.x, end.y, end.z);
    posAttr.needsUpdate = true;
    beam.material.opacity = aimData.locked ? 0.5 : 0.26;
  }
}

function handleFiring(dt, leftHeld, rightHeld) {
  fireCooldown = Math.max(0, fireCooldown - dt);
  if (roundLocked) return;
  if (!leftHeld && !rightHeld) return;
  if (fireCooldown > 0) return;

  const weapon = currentWeapon();
  const bothHeld = leftHeld && rightHeld;
  fireCooldown = bothHeld ? weapon.dualCooldown : weapon.cooldown;

  let barrelIndex;
  if (aimMode === "independent" && leftHeld !== rightHeld) {
    barrelIndex = leftHeld ? 0 : 1;
  } else {
    // Alternate left and right cannons smoothly so both barrels visibly pump!
    if (leftHeld && !rightHeld && shotsFired === 0) nextBarrel = 0;
    else if (rightHeld && !leftHeld && shotsFired === 0) nextBarrel = 1;
    barrelIndex = nextBarrel;
    nextBarrel = 1 - nextBarrel;
  }

  fireBarrel(barrelIndex);
}

function fireBarrel(barrelIndex) {
  const weapon = currentWeapon();
  const gun = turret.guns[barrelIndex];
  gun.recoil = 1;
  gun.heat = Math.min(1, gun.heat + 0.35);

  const origin = new THREE.Vector3();
  gun.muzzle.getWorldPosition(origin);

  const direction = new THREE.Vector3();
  if (!practicing && aimMode === "independent") {
    const ray = barrelIndex === 0 ? handRays.left : handRays.right;
    if (ray.valid) {
      direction.copy(ray.dir).normalize();
    } else {
      gun.muzzle.getWorldDirection(direction).negate().normalize();
    }
  } else {
    // Fire from this barrel straight through the convergence reticle!
    direction.copy(turret.reticle.group.position).sub(origin);
    if (direction.lengthSq() < 1e-4) {
      const dirObj = directionFromAngles(turretYaw, turretPitch);
      direction.set(dirObj.x, dirObj.y, dirObj.z);
    }
    direction.normalize();
  }

  // Build glowing dual-layer bolt mesh.
  const boltGroup = new THREE.Group();
  const outerMat = new THREE.MeshBasicMaterial({
    color: weapon.boltColor,
    transparent: true,
    opacity: 0.85,
  });
  const coreMat = new THREE.MeshBasicMaterial({ color: weapon.coreColor });

  const outer = new THREE.Mesh(boltGeo, outerMat);
  outer.scale.set(weapon.boltRadius, weapon.boltRadius, weapon.boltLength);
  const core = new THREE.Mesh(boltGeo, coreMat);
  core.scale.set(weapon.boltRadius * 0.48, weapon.boltRadius * 0.48, weapon.boltLength * 0.92);
  boltGroup.add(outer, core);
  boltGroup.position.copy(origin);
  boltGroup.lookAt(tmp.v5.copy(origin).add(direction));
  boltGroup.frustumCulled = false;
  scene.add(boltGroup);

  bolts.push({
    mesh: boltGroup,
    outerMat,
    coreMat,
    prevPos: origin.clone(),
    pos: origin.clone(),
    velocity: direction.clone().multiplyScalar(weapon.speed),
    hitRadius: weapon.hitRadius,
    color: weapon.boltColor,
    age: 0,
    maxAge: 0.95,
    alive: true,
  });

  // Punchy muzzle flash right at the tip of the cannon.
  spawnFlash(origin, 0xffffff, 0.075, 0.065);
  spawnFlash(origin, weapon.muzzleColor, 0.13, 0.095);

  shotsFired += 1;
  playFireSound(barrelIndex, weapon.id);

  // Crisp haptic kick on the firing hand's controller.
  const hand = barrelIndex === 0 ? handRays.left : handRays.right;
  pulseHaptics(hand.source || handRays.right.source || handRays.left.source, 0.35, 28);
}

// ---------------------------------------------------------------------------
// Flying Targets: Spawning, Flight AI, Hit & Explosion
// ---------------------------------------------------------------------------

function maybeSpawnTarget(dt) {
  const pace = PACE_CONFIG[paceId] || PACE_CONFIG.busy;
  if (targets.length >= pace.maxTargets) return;
  spawnTimer -= dt;
  if (spawnTimer > 0) return;

  spawnTimer = pace.spawnGap * (0.75 + Math.random() * 0.5);
  const pool = targetsForFleet(fleetId);
  const def = chooseTargetKind(pool);
  if (def) spawnTarget(def, pace.speedScale);
}

function spawnTarget(def, speedScale, forcedAngle = null) {
  const group = buildTargetInstance(def);

  // Pick a spawn position around the room perimeter (preferring forward view on desktop practice).
  const arcSpread = practicing ? Math.PI * 0.78 : Math.PI * 1.9;
  const angle = forcedAngle !== null ? forcedAngle : turretYaw + (Math.random() - 0.5) * arcSpread;
  const dist = forcedAngle !== null ? 2.6 + Math.random() * 0.8 : 2.4 + Math.random() * 1.45;
  const rawPos = {
    x: seatAnchor.x - Math.sin(angle) * dist,
    y: roomBounds.minY + Math.random() * (roomBounds.maxY - roomBounds.minY),
    z: seatAnchor.z - Math.cos(angle) * dist,
  };
  const clamped = clampPointToRoom(rawPos, roomBounds, seatAnchor, 1.55);
  group.position.set(clamped.x, clamped.y, clamped.z);
  group.scale.setScalar(0.05);
  scene.add(group);

  const waypoint = pickWaypoint(group.position);
  const initialDir = new THREE.Vector3().subVectors(waypoint, group.position).normalize();

  targets.push({
    def,
    group,
    hp: def.hp,
    maxHp: def.hp,
    alive: true,
    spawnAge: 0,
    age: 0,
    bobPhase: Math.random() * Math.PI * 2,
    speed: def.speed * speedScale * (0.9 + Math.random() * 0.24),
    velocity: initialDir.multiplyScalar(def.speed * speedScale),
    waypoint,
    hoverTimer: 0,
    hitFlash: 0,
    smokeTimer: 0,
    bank: 0,
  });
}

function pickWaypoint(fromPos) {
  const spanX = roomBounds.maxX - roomBounds.minX;
  const spanY = roomBounds.maxY - roomBounds.minY;
  const spanZ = roomBounds.maxZ - roomBounds.minZ;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    let raw;
    if (practicing) {
      // Keep desktop practice flights predominantly inside the forward room hemisphere.
      const angle = (Math.random() - 0.5) * Math.PI * 0.92;
      const dist = 1.85 + Math.random() * 1.9;
      raw = {
        x: seatAnchor.x - Math.sin(angle) * dist,
        y: roomBounds.minY + Math.random() * spanY,
        z: seatAnchor.z - Math.cos(angle) * dist,
      };
    } else {
      raw = {
        x: roomBounds.minX + Math.random() * spanX,
        y: roomBounds.minY + Math.random() * spanY,
        z: roomBounds.minZ + Math.random() * spanZ,
      };
    }
    const candidate = clampPointToRoom(raw, roomBounds, seatAnchor, 1.45);
    const dist = Math.hypot(candidate.x - fromPos.x, candidate.y - fromPos.y, candidate.z - fromPos.z);
    if (dist > 1.35) return new THREE.Vector3(candidate.x, candidate.y, candidate.z);
  }
  return new THREE.Vector3(seatAnchor.x, seatAnchor.y + 0.3, seatAnchor.z - 2.6);
}

function updateTargets(dt, nowSec) {
  for (let i = targets.length - 1; i >= 0; i -= 1) {
    const t = targets[i];
    if (!t.alive) {
      targets.splice(i, 1);
      continue;
    }

    t.age += dt;
    t.spawnAge = Math.min(1, t.spawnAge + dt * 3.2);
    const easeScale = 1 - (1 - t.spawnAge) ** 3;
    t.group.scale.setScalar(easeScale);

    // Animate spinning rotors, propellers, UFO rims, and flickering flames.
    const spinners = t.group.userData.spinners;
    if (spinners) {
      for (const s of spinners) {
        if (s.axis === "x") s.object.rotation.x += s.speed * dt;
        else if (s.axis === "y") s.object.rotation.y += s.speed * dt;
        else if (s.axis === "z") s.object.rotation.z += s.speed * dt;
      }
    }
    const flicker = t.group.userData.flicker;
    if (flicker) {
      const f = 0.8 + Math.sin(nowSec * 36 + t.bobPhase) * 0.28;
      flicker.scale.set(1, 1, f);
    }

    // Brief white damage flash decay.
    if (t.hitFlash > 0) {
      t.hitFlash = Math.max(0, t.hitFlash - dt * 6);
      applyFlashTint(t.group, t.hitFlash);
    }

    // Damaged multi-HP targets (like airships) trail little smoke puffs.
    if (t.hp < t.maxHp) {
      t.smokeTimer -= dt;
      if (t.smokeTimer <= 0) {
        t.smokeTimer = 0.08;
        spawnSmokePuff(t.group.position);
      }
    }

    // Steer towards waypoint cleanly inside the room.
    const toTarget = tmp.v1.subVectors(t.waypoint, t.group.position);
    const dist = toTarget.length();
    if (dist < 0.45) {
      if (t.def.flightStyle === "saucer" && t.hoverTimer <= 0 && Math.random() < 0.45) {
        t.hoverTimer = 0.45 + Math.random() * 0.65;
      } else {
        t.waypoint.copy(pickWaypoint(t.group.position));
      }
    }

    if (t.hoverTimer > 0) {
      t.hoverTimer -= dt;
      t.velocity.multiplyScalar(Math.max(0, 1 - dt * 5));
      if (t.hoverTimer <= 0) t.waypoint.copy(pickWaypoint(t.group.position));
    } else if (dist > 1e-4) {
      const desired = tmp.v2.copy(toTarget).divideScalar(dist).multiplyScalar(t.speed);
      const turnRate = t.def.flightStyle === "zipper" ? 4.8 : t.def.flightStyle === "cruiser" ? 1.5 : 2.9;
      t.velocity.lerp(desired, clamp(dt * turnRate, 0, 1));
    }

    // Keep targets outside the gunner's personal standoff sphere.
    const fromSeat = tmp.v3.subVectors(t.group.position, seatAnchor);
    fromSeat.y = 0;
    const horizDist = fromSeat.length();
    if (horizDist < 1.35) {
      if (horizDist < 1e-3) fromSeat.set(0, 0, -1);
      else fromSeat.divideScalar(horizDist);
      t.velocity.addScaledVector(fromSeat, dt * 4.5);
    }

    t.group.position.addScaledVector(t.velocity, dt);
    if (t.def.flightStyle === "saucer" || t.def.flightStyle === "cruiser") {
      t.group.position.y += Math.sin(nowSec * 3.1 + t.bobPhase) * 0.0022;
    }

    // Keep strictly within room box.
    t.group.position.x = clamp(t.group.position.x, roomBounds.minX, roomBounds.maxX);
    t.group.position.y = clamp(t.group.position.y, roomBounds.minY, roomBounds.maxY);
    t.group.position.z = clamp(t.group.position.z, roomBounds.minZ, roomBounds.maxZ);

    // Orientate the craft nicely along its flight direction (models face -Z).
    const speedSq = t.velocity.lengthSq();
    if (speedSq > 0.02) {
      if (t.def.flightStyle === "saucer" || t.def.flightStyle === "zipper") {
        // Saucers stay level with playful tilt into velocity.
        t.group.rotation.x = clamp(t.velocity.z * 0.14, -0.35, 0.35);
        t.group.rotation.z = clamp(-t.velocity.x * 0.14, -0.35, 0.35);
        t.group.rotation.y += dt * (t.def.flightStyle === "zipper" ? 2.4 : 0.7);
      } else {
        // Planes, jets, rockets, airships point nose along velocity and bank into turns.
        const ahead = tmp.v4.copy(t.group.position).sub(t.velocity);
        const prevYaw = t.group.rotation.y;
        t.group.lookAt(ahead);
        const yawTurn = shortestAngleDelta(prevYaw, t.group.rotation.y);
        const targetBank = clamp(-yawTurn * 6, -0.75, 0.75);
        t.bank += (targetBank - t.bank) * clamp(dt * 6, 0, 1);
        t.group.rotateZ(t.bank);
      }
    }
  }
}

function applyFlashTint(group, intensity) {
  group.traverse((obj) => {
    if (!obj.isMesh || !obj.material || !obj.material.emissive) return;
    if (obj.userData.baseEmissiveIntensity === undefined) {
      obj.userData.baseEmissiveIntensity = obj.material.emissiveIntensity || 0;
    }
    obj.material.emissiveIntensity = obj.userData.baseEmissiveIntensity + intensity * 1.4;
  });
}

function updateBolts(dt) {
  for (let i = bolts.length - 1; i >= 0; i -= 1) {
    const bolt = bolts[i];
    bolt.age += dt;
    if (bolt.age >= bolt.maxAge) {
      removeBolt(i);
      continue;
    }

    bolt.prevPos.copy(bolt.pos);
    bolt.pos.addScaledVector(bolt.velocity, dt);
    bolt.mesh.position.copy(bolt.pos);

    // Swept segment-sphere check against every flying target.
    let hit = false;
    for (const target of targets) {
      if (!target.alive) continue;
      const result = segmentSphereHit(
        bolt.prevPos.x,
        bolt.prevPos.y,
        bolt.prevPos.z,
        bolt.pos.x,
        bolt.pos.y,
        bolt.pos.z,
        target.group.position.x,
        target.group.position.y,
        target.group.position.z,
        target.def.radius + bolt.hitRadius,
      );
      if (result) {
        onTargetHit(target, result.point, bolt.color);
        removeBolt(i);
        hit = true;
        break;
      }
    }
    if (hit) continue;

    // Spark off detected room walls / floor / ceiling in AR passthrough!
    if (!practicing && detectedPlanes.length > 0) {
      for (const plane of detectedPlanes) {
        const dPrev = tmp.v1.subVectors(bolt.prevPos, plane.centre).dot(plane.normal);
        const dCurr = tmp.v2.subVectors(bolt.pos, plane.centre).dot(plane.normal);
        if (dPrev * dCurr <= 0 && Math.abs(dPrev - dCurr) > 1e-4) {
          const frac = clamp(dPrev / (dPrev - dCurr), 0, 1);
          const impact = tmp.v3.lerpVectors(bolt.prevPos, bolt.pos, frac);
          if (impact.distanceTo(plane.centre) < 4.5) {
            spawnWallSpark(impact, bolt.color);
            removeBolt(i);
            break;
          }
        }
      }
    }
  }
}

function removeBolt(index) {
  const bolt = bolts[index];
  scene.remove(bolt.mesh);
  bolt.outerMat.dispose();
  bolt.coreMat.dispose();
  bolts.splice(index, 1);
}

function onTargetHit(target, impactPoint, boltColor) {
  shotsHit += 1;
  target.hp -= 1;

  if (target.hp > 0) {
    // Partial armour hit on tougher craft (e.g. Sky Airship).
    target.hitFlash = 1;
    spawnFlash(impactPoint, 0xffffff, 0.12, 0.14);
    spawnSparkBurst(impactPoint, boltColor, 8, 2.2);
    playHitTick();
    pulseHaptics(handRays.right.source || handRays.left.source, 0.45, 35);
    return;
  }

  // Target destroyed!
  target.alive = false;
  const pos = target.group.position.clone();
  scene.remove(target.group);
  disposeObject3D(target.group);

  const nowMs = performance.now();
  const gap = lastKillAt ? (nowMs - lastKillAt) / 1000 : 99;
  streak = advanceStreak(streak, gap, STREAK_WINDOW);
  bestStreak = Math.max(bestStreak, streak);
  lastKillAt = nowMs;

  const mult = streakMultiplier(streak);
  const gained = pointsForKill(target.def.points, streak);
  score += gained;
  kills += 1;

  // Juicy explosion: flash, expanding shockwave ring, spinning glowing debris!
  spawnFlash(pos, target.def.color, 0.28, 0.22);
  spawnShockwave(pos, target.def.color);
  spawnSparkBurst(pos, target.def.color, target.def.bonus ? 34 : 22, target.def.bonus ? 4.2 : 3.1);

  const lines = target.def.bonus
    ? [`BONUS +${gained}`, `${target.def.name.toUpperCase()}`]
    : mult > 1
      ? [`+${gained}`, `×${mult} STREAK`]
      : [`+${gained}`];
  spawnPopup(pos, lines, target.def.bonus ? "#ffd84a" : mult >= 3 ? "#d6ff4a" : "#ffffff", target.def.bonus ? 1.45 : 1.05);

  playExplosion(target.def.bonus, mult);
  pulseHaptics(handRays.left.source, 0.7, 65);
  pulseHaptics(handRays.right.source, 0.7, 65);
}

function lockRound() {
  if (roundLocked) return;
  roundLocked = true;
  commitScore();
  statusEl.textContent = `Round over · ${score} pts · ${kills} downed`;
  const popupPos = seatAnchor.clone().addScaledVector(
    new THREE.Vector3(-Math.sin(turretYaw), 0.06, -Math.cos(turretYaw)),
    1.9,
  );
  spawnPopup(popupPos, ["ROUND OVER", `${score} PTS`], "#d6ff4a", 2.2);
  playRoundOverFanfare();
  drawAllHudPanels();
}

// ---------------------------------------------------------------------------
// Visual Effects: Explosions, Sparks, Shockwaves, Floating Score Popups
// ---------------------------------------------------------------------------

function spawnFlash(pos, colorHex, radius = 0.14, duration = 0.14) {
  const material = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(flashGeo, material);
  mesh.position.set(pos.x, pos.y, pos.z);
  mesh.scale.setScalar(radius / 0.085);
  mesh.frustumCulled = false;
  scene.add(mesh);
  flashes.push({ mesh, material, age: 0, duration, baseScale: radius / 0.085 });
}

function spawnWallSpark(pos, colorHex) {
  spawnFlash(pos, colorHex, 0.055, 0.09);
  spawnSparkBurst(pos, colorHex, 6, 1.8);
}

function spawnSmokePuff(pos) {
  const material = new THREE.MeshBasicMaterial({
    color: 0x393d40,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(smokeGeo, material);
  mesh.position.copy(pos);
  mesh.frustumCulled = false;
  scene.add(mesh);
  flashes.push({ mesh, material, age: 0, duration: 0.55, baseScale: 0.7, rise: 0.45 });
}

function spawnShockwave(pos, colorHex) {
  const material = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(ringGeo, material);
  mesh.position.copy(pos);
  mesh.lookAt(seatAnchor);
  mesh.frustumCulled = false;
  scene.add(mesh);
  shocks.push({ mesh, material, age: 0, duration: 0.36 });
}

function spawnSparkBurst(pos, colorHex, count = 20, speed = 3.0) {
  for (let i = 0; i < count; i += 1) {
    const shade = i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xffc857 : colorHex;
    const material = new THREE.MeshBasicMaterial({
      color: shade,
      transparent: true,
      opacity: 1,
    });
    const mesh = new THREE.Mesh(sparkGeo, material);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.scale.setScalar(0.6 + Math.random() * 1.1);
    mesh.frustumCulled = false;
    scene.add(mesh);

    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const spd = speed * (0.35 + Math.random() * 0.85);
    debris.push({
      mesh,
      material,
      vel: new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.cos(phi) * spd + 0.5,
        Math.sin(phi) * Math.sin(theta) * spd,
      ),
      spin: new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
      ),
      age: 0,
      duration: 0.45 + Math.random() * 0.35,
    });
  }
}

function spawnPopup(pos, lines, color = "#ffffff", duration = 1.05) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 220;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.font = "800 84px ui-sans-serif, system-ui, sans-serif";
  ctx.lineWidth = 10;
  ctx.strokeStyle = "rgba(10, 14, 12, 0.85)";
  const y0 = lines.length > 1 ? 82 : 112;
  ctx.strokeText(lines[0], 256, y0);
  ctx.fillStyle = color;
  ctx.fillText(lines[0], 256, y0);

  if (lines[1]) {
    ctx.font = "700 44px ui-monospace, Menlo, monospace";
    ctx.lineWidth = 7;
    ctx.strokeText(lines[1], 256, 158);
    ctx.fillStyle = "#e8f0df";
    ctx.fillText(lines[1], 256, 158);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.position.copy(pos);
  sprite.scale.set(0.75, 0.32, 1);
  sprite.renderOrder = 15;
  scene.add(sprite);
  popups.push({ sprite, texture, material, age: 0, duration });
}

function updateEffects(dt) {
  for (let i = flashes.length - 1; i >= 0; i -= 1) {
    const f = flashes[i];
    f.age += dt;
    const t = f.age / f.duration;
    if (t >= 1) {
      scene.remove(f.mesh);
      f.material.dispose();
      flashes.splice(i, 1);
      continue;
    }
    f.mesh.scale.setScalar(f.baseScale * (1 + t * 1.9));
    if (f.rise) f.mesh.position.y += f.rise * dt;
    f.material.opacity = Math.max(0, 1 - t);
  }

  for (let i = shocks.length - 1; i >= 0; i -= 1) {
    const s = shocks[i];
    s.age += dt;
    const t = s.age / s.duration;
    if (t >= 1) {
      scene.remove(s.mesh);
      s.material.dispose();
      shocks.splice(i, 1);
      continue;
    }
    s.mesh.scale.setScalar(1 + t * 5.2);
    s.material.opacity = Math.max(0, (1 - t) * 0.9);
  }

  for (let i = debris.length - 1; i >= 0; i -= 1) {
    const d = debris[i];
    d.age += dt;
    const t = d.age / d.duration;
    if (t >= 1) {
      scene.remove(d.mesh);
      d.material.dispose();
      debris.splice(i, 1);
      continue;
    }
    d.vel.y -= 4.2 * dt;
    d.mesh.position.addScaledVector(d.vel, dt);
    d.mesh.rotation.x += d.spin.x * dt;
    d.mesh.rotation.y += d.spin.y * dt;
    d.mesh.rotation.z += d.spin.z * dt;
    d.material.opacity = Math.max(0, 1 - t * t);
  }

  for (let i = popups.length - 1; i >= 0; i -= 1) {
    const p = popups[i];
    p.age += dt;
    const t = p.age / p.duration;
    if (t >= 1) {
      scene.remove(p.sprite);
      p.texture.dispose();
      p.material.dispose();
      popups.splice(i, 1);
      continue;
    }
    p.sprite.position.y += 0.42 * dt;
    p.material.opacity = t < 0.7 ? 1 : Math.max(0, 1 - (t - 0.7) / 0.3);
  }
}

// ---------------------------------------------------------------------------
// Diegetic Turret Console HUD & 360° Room Radar
// ---------------------------------------------------------------------------

function drawAllHudPanels() {
  drawScorePanel();
  drawRadarPanel();
  drawTopBanner();
}

function drawScorePanel() {
  const { ctx, canvas, texture } = turret.scorePanel;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "rgba(12, 18, 16, 0.92)";
  roundRect(ctx, 4, 4, w - 8, h - 8, 18);
  ctx.fill();
  ctx.strokeStyle = "#3a4f44";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = "#93a89a";
  ctx.font = "600 24px ui-monospace, Menlo, monospace";
  ctx.textAlign = "left";
  ctx.fillText("SCORE", 28, 42);

  ctx.fillStyle = "#d6ff4a";
  ctx.font = "800 84px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(String(score), 26, 126);

  const mult = streakMultiplier(streak);
  ctx.textAlign = "right";
  ctx.fillStyle = mult > 1 ? "#ffd84a" : "#738a7c";
  ctx.font = "700 32px ui-monospace, Menlo, monospace";
  ctx.fillText(mult > 1 ? `×${mult} STREAK` : "×1", w - 26, 46);

  ctx.fillStyle = "#c8ded0";
  ctx.font = "600 24px ui-monospace, Menlo, monospace";
  ctx.fillText(`BEST ${Math.max(bestScore, score)}`, w - 26, 92);

  // Bottom stat strip.
  ctx.strokeStyle = "#26362d";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(24, 162);
  ctx.lineTo(w - 24, 162);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#93a89a";
  ctx.font = "600 22px ui-monospace, Menlo, monospace";
  ctx.fillText(`DOWNED  ${kills}`, 28, 206);

  ctx.textAlign = "right";
  ctx.fillText(`ACC  ${accuracyPercent(shotsHit, shotsFired)}%`, w - 28, 206);

  texture.needsUpdate = true;
}

function drawRadarPanel() {
  const { ctx, canvas, texture } = turret.radarPanel;
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const r = w * 0.44;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "rgba(10, 20, 16, 0.94)";
  ctx.beginPath();
  ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#3f6350";
  ctx.lineWidth = 5;
  ctx.stroke();

  // Range rings & crosshairs.
  ctx.strokeStyle = "rgba(106, 170, 132, 0.28)";
  ctx.lineWidth = 2;
  for (const frac of [0.33, 0.66, 1]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx, cy + r);
  ctx.stroke();

  // Forward turret firing cone.
  ctx.fillStyle = "rgba(214, 255, 74, 0.12)";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, -Math.PI / 2 - 0.36, -Math.PI / 2 + 0.36);
  ctx.closePath();
  ctx.fill();

  // Blips for all active targets in the room.
  const radarRange = 4.6;
  for (const t of targets) {
    if (!t.alive) continue;
    const dx = t.group.position.x - seatAnchor.x;
    const dz = t.group.position.z - seatAnchor.z;
    const off = radarBlipOffset(dx, dz, turretYaw);
    let nx = off.right / radarRange;
    let ny = -off.forward / radarRange;
    const mag = Math.hypot(nx, ny);
    if (mag > 0.92) {
      nx = (nx / mag) * 0.92;
      ny = (ny / mag) * 0.92;
    }
    const bx = cx + nx * r;
    const by = cy + ny * r;

    ctx.fillStyle = t === lockedTarget ? "#ff5a4a" : t.def.radarColor;
    ctx.beginPath();
    ctx.arc(bx, by, t.def.bonus ? 9 : 7, 0, Math.PI * 2);
    ctx.fill();

    if (t === lockedTarget) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bx, by, 13, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Centre gunner wedge.
  ctx.fillStyle = "#d6ff4a";
  ctx.beginPath();
  ctx.moveTo(cx, cy - 11);
  ctx.lineTo(cx - 8, cy + 8);
  ctx.lineTo(cx + 8, cy + 8);
  ctx.closePath();
  ctx.fill();

  texture.needsUpdate = true;
}

function drawTopBanner() {
  const { ctx, canvas, texture } = turret.topBanner;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "rgba(12, 18, 16, 0.85)";
  roundRect(ctx, 4, 8, w - 8, h - 16, 16);
  ctx.fill();
  ctx.strokeStyle = lockedTarget ? "#ff6854" : "#3a4f44";
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textBaseline = "middle";
  ctx.font = "700 40px ui-monospace, Menlo, monospace";

  ctx.textAlign = "left";
  ctx.fillStyle = roundLocked ? "#ffb45a" : "#d6ff4a";
  const clockLabel = roundSeconds > 0 ? formatClock(remaining) : "ENDLESS";
  ctx.fillText(roundLocked ? "TIME UP" : clockLabel, 30, h / 2);

  ctx.textAlign = "right";
  ctx.font = "600 30px ui-monospace, Menlo, monospace";
  if (roundLocked) {
    ctx.fillStyle = "#e8f0df";
    ctx.fillText(practicing ? "CLICK / R TO PLAY AGAIN" : "PRESS A / X TO PLAY AGAIN", w - 30, h / 2);
  } else if (lockedTarget) {
    ctx.fillStyle = "#ff7a68";
    ctx.fillText(`LOCK · ${lockedTarget.def.name.toUpperCase()}`, w - 30, h / 2);
  } else {
    ctx.fillStyle = "#93a89a";
    ctx.fillText(`${targets.length} IN ROOM`, w - 30, h / 2);
  }

  texture.needsUpdate = true;
}

function updateStatusLine() {
  if (scanning) return;
  if (roundLocked) {
    statusEl.textContent = `Round over · ${score} pts · ${kills} downed`;
    return;
  }
  const clockPart = roundSeconds > 0 ? `${formatClock(remaining)} · ` : "";
  const mult = streakMultiplier(streak);
  const streakPart = mult > 1 ? ` · ×${mult}` : "";
  statusEl.textContent = `${clockPart}Score ${score}${streakPart} · ${kills} downed`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// High Score Table UI on Setup Page
// ---------------------------------------------------------------------------

function renderScoreTables(freshAt) {
  const tables = loadScoreTables(localStorage);
  scoresContainer.innerHTML = "";
  for (const fleet of FLEET_META) {
    const section = document.createElement("section");
    section.className = "score-mode";
    const heading = document.createElement("h3");
    heading.textContent = fleet.label;
    section.append(heading);

    const rows = tables[fleet.id];
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "score-empty";
      empty.textContent = "No scores yet.";
      section.append(empty);
    } else {
      const table = document.createElement("table");
      table.innerHTML =
        "<thead><tr><th>#</th><th>Points</th><th>Downed</th><th>Streak</th><th>Date</th></tr></thead><tbody></tbody>";
      const tbody = table.querySelector("tbody");
      rows.forEach((entry, index) => {
        const tr = document.createElement("tr");
        if (freshAt && entry.at === freshAt && fleet.id === fleetId) tr.className = "fresh";
        tr.innerHTML = `<td>${index + 1}</td><td class="pts">${entry.score}</td><td>${entry.kills}</td><td>×${Math.max(1, entry.streak)}</td><td>${formatWhen(entry.at)}</td>`;
        tbody.append(tr);
      });
      section.append(table);
    }
    scoresContainer.append(section);
  }
}

function formatWhen(at) {
  if (!at) return "";
  return new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

// ---------------------------------------------------------------------------
// Practice Room Backdrop (Desktop Only)
// ---------------------------------------------------------------------------

function addPracticeRoom() {
  removePracticeRoom();
  practiceRoomGroup = new THREE.Group();

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 9),
    new THREE.MeshStandardMaterial({ color: 0x161d1c, roughness: 0.92 }),
  );
  floor.rotation.x = -Math.PI / 2;
  practiceRoomGroup.add(floor);

  const grid = new THREE.GridHelper(8.4, 14, 0x2c4036, 0x1d2924);
  grid.position.y = 0.005;
  practiceRoomGroup.add(grid);

  const roomBox = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(8.2, 3.0, 8.2)),
    new THREE.LineBasicMaterial({ color: 0x2c4036, transparent: true, opacity: 0.45 }),
  );
  roomBox.position.y = 1.5;
  practiceRoomGroup.add(roomBox);

  scene.add(practiceRoomGroup);
}

function removePracticeRoom() {
  if (!practiceRoomGroup) return;
  scene.remove(practiceRoomGroup);
  disposeObject3D(practiceRoomGroup);
  practiceRoomGroup = null;
}

function addVrEnvironment() {
  removeVrEnvironment();
  vrEnvironmentGroup = buildVrEnvironment();
  scene.add(vrEnvironmentGroup);
}

function removeVrEnvironment() {
  if (!vrEnvironmentGroup) return;
  scene.remove(vrEnvironmentGroup);
  disposeObject3D(vrEnvironmentGroup);
  vrEnvironmentGroup = null;
}

// ---------------------------------------------------------------------------
// Audio Synthesis & Haptics
// ---------------------------------------------------------------------------

function startAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  try {
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume();
    if (!noiseBuffer) {
      noiseBuffer = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * 0.35), audioCtx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    }
  } catch (error) {
    console.warn(error);
    audioCtx = null;
  }
}

function playFireSound(barrelIndex, kind) {
  if (!soundOn || !audioCtx) return;
  const now = audioCtx.currentTime;
  const pitchOffset = barrelIndex === 0 ? 1.0 : 1.07;

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  if (kind === "autocannon") {
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(165 * pitchOffset, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.085);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
  } else if (kind === "laser") {
    osc.type = "triangle";
    osc.frequency.setValueAtTime(980 * pitchOffset, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.11);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
  } else {
    osc.type = "square";
    osc.frequency.setValueAtTime(440 * pitchOffset, now);
    osc.frequency.exponentialRampToValueAtTime(105, now + 0.095);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
  }
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.12);

  if (noiseBuffer) {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = kind === "autocannon" ? 900 : 1600;
    filter.Q.value = 0.8;
    const nGain = audioCtx.createGain();
    nGain.gain.setValueAtTime(kind === "autocannon" ? 0.13 : 0.06, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    src.connect(filter).connect(nGain).connect(audioCtx.destination);
    src.start(now);
    src.stop(now + 0.08);
  }
}

function playHitTick() {
  if (!soundOn || !audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(640, now);
  osc.frequency.exponentialRampToValueAtTime(320, now + 0.07);
  gain.gain.setValueAtTime(0.09, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.08);
}

function playExplosion(bonus, mult) {
  if (!soundOn || !audioCtx) return;
  const now = audioCtx.currentTime;

  if (noiseBuffer) {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.28);
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    src.connect(filter).connect(gain).connect(audioCtx.destination);
    src.start(now);
    src.stop(now + 0.32);
  }

  // Rising score chime.
  const chime = audioCtx.createOscillator();
  const cGain = audioCtx.createGain();
  chime.type = "triangle";
  const baseFreq = bonus ? 660 : 390 + Math.min(mult, 5) * 65;
  chime.frequency.setValueAtTime(baseFreq, now + 0.03);
  chime.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, now + 0.16);
  cGain.gain.setValueAtTime(0.07, now + 0.03);
  cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
  chime.connect(cGain).connect(audioCtx.destination);
  chime.start(now + 0.03);
  chime.stop(now + 0.21);
}

function playRoundOverFanfare() {
  if (!soundOn || !audioCtx) return;
  const notes = [440, 554, 659];
  const now = audioCtx.currentTime;
  notes.forEach((freq, i) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, now + i * 0.09);
    gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.22);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now + i * 0.09);
    osc.stop(now + i * 0.09 + 0.24);
  });
}

function pulseHaptics(source, strength, duration) {
  const actuator = source?.gamepad?.hapticActuators?.[0];
  try {
    actuator?.pulse?.(strength, duration);
  } catch {
    // Ignore headsets or browsers that do not expose haptics yet.
  }
}

// ---------------------------------------------------------------------------
// Cleanup Helpers
// ---------------------------------------------------------------------------

function clearDynamicObjects() {
  while (targets.length) {
    const t = targets.pop();
    scene.remove(t.group);
    disposeObject3D(t.group);
  }
  while (bolts.length) removeBolt(bolts.length - 1);
  while (debris.length) {
    const d = debris.pop();
    scene.remove(d.mesh);
    d.material.dispose();
  }
  while (shocks.length) {
    const s = shocks.pop();
    scene.remove(s.mesh);
    s.material.dispose();
  }
  while (flashes.length) {
    const f = flashes.pop();
    scene.remove(f.mesh);
    f.material.dispose();
  }
  while (popups.length) {
    const p = popups.pop();
    scene.remove(p.sprite);
    p.texture.dispose();
    p.material.dispose();
  }
  detectedPlanes.length = 0;
}

function disposeObject3D(root) {
  const geometries = new Set();
  const materials = new Set();
  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    const list = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of list) if (m) materials.add(m);
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
}
