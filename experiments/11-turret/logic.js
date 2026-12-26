export const SCORE_KEY = "webxr-experiments.turret-scores";
export const STREAK_WINDOW = 3.2;
export const MAX_MULTIPLIER = 5;
export const TOP_N = 8;
export const FLEETS = ["mixed", "scifi", "aviation"];
export const SESSION_MODES = ["ar", "vr"];

export function normalizeSessionMode(mode) {
  return mode === "vr" ? "vr" : "ar";
}

export function xrSessionType(mode) {
  return normalizeSessionMode(mode) === "vr" ? "immersive-vr" : "immersive-ar";
}

export function xrSessionInit(mode, overlayRoot = null) {
  if (normalizeSessionMode(mode) === "vr") {
    return {
      requiredFeatures: ["local-floor"],
      optionalFeatures: ["bounded-floor"],
    };
  }
  const init = {
    requiredFeatures: ["local-floor"],
    optionalFeatures: ["plane-detection", "dom-overlay"],
  };
  if (overlayRoot) init.domOverlay = { root: overlayRoot };
  return init;
}

export const MIN_PITCH = -0.65;
export const MAX_PITCH = 1.15;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function clampPitch(pitch, min = MIN_PITCH, max = MAX_PITCH) {
  return clamp(pitch, min, max);
}

export function wrapAngle(angle) {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

export function shortestAngleDelta(from, to) {
  return wrapAngle(to - from);
}

export function stepAngle(current, target, maxStep) {
  const delta = shortestAngleDelta(current, target);
  if (Math.abs(delta) <= maxStep) return wrapAngle(target);
  return wrapAngle(current + Math.sign(delta) * maxStep);
}

export function aimAnglesFromDirection(dx, dy, dz) {
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-8) return { yaw: 0, pitch: 0 };
  const nx = dx / len;
  const ny = clamp(dy / len, -1, 1);
  const nz = dz / len;
  const yaw = Math.atan2(-nx, -nz);
  const pitch = Math.asin(ny);
  return { yaw: wrapAngle(yaw), pitch };
}

export function directionFromAngles(yaw, pitch) {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

export function segmentSphereHit(ax, ay, az, bx, by, bz, cx, cy, cz, radius) {
  if (!(radius > 0)) return null;
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (abLenSq > 1e-10) {
    t = clamp((acx * abx + acy * aby + acz * abz) / abLenSq, 0, 1);
  }
  const px = ax + abx * t;
  const py = ay + aby * t;
  const pz = az + abz * t;
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq > radius * radius) return null;
  return {
    t,
    distance: Math.sqrt(distSq),
    point: { x: px, y: py, z: pz },
  };
}

export function raySphereDistance(ox, oy, oz, dx, dy, dz, cx, cy, cz, radius) {
  if (!(radius > 0)) return null;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-8) return null;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  const ocx = ox - cx;
  const ocy = oy - cy;
  const ocz = oz - cz;
  const b = ocx * ux + ocy * uy + ocz * uz;
  const c = ocx * ocx + ocy * ocy + ocz * ocz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const t1 = -b - root;
  if (t1 >= 0) return t1;
  const t2 = -b + root;
  return t2 >= 0 ? t2 : null;
}

export function computeRoomBounds(seat, planePoints = []) {
  const sx = seat?.x || 0;
  const sy = seat?.y || 1.3;
  const sz = seat?.z || 0;

  let minX = sx - 3.6;
  let maxX = sx + 3.6;
  let minZ = sz - 3.6;
  let maxZ = sz + 3.6;
  let minY = Math.max(0.65, sy - 0.55);
  let maxY = Math.max(2.45, sy + 1.25);

  if (Array.isArray(planePoints) && planePoints.length >= 4) {
    let pxMin = Infinity;
    let pxMax = -Infinity;
    let pyMin = Infinity;
    let pyMax = -Infinity;
    let pzMin = Infinity;
    let pzMax = -Infinity;

    for (const p of planePoints) {
      if (!p) continue;
      if (p.x < pxMin) pxMin = p.x;
      if (p.x > pxMax) pxMax = p.x;
      if (p.y < pyMin) pyMin = p.y;
      if (p.y > pyMax) pyMax = p.y;
      if (p.z < pzMin) pzMin = p.z;
      if (p.z > pzMax) pzMax = p.z;
    }

    const pad = 0.42;
    const widthX = pxMax - pxMin;
    const widthZ = pzMax - pzMin;
    if (Number.isFinite(widthX) && widthX > 2.2) {
      minX = clamp(pxMin + pad, sx - 5.2, sx - 1.5);
      maxX = clamp(pxMax - pad, sx + 1.5, sx + 5.2);
    }
    if (Number.isFinite(widthZ) && widthZ > 2.2) {
      minZ = clamp(pzMin + pad, sz - 5.2, sz - 1.5);
      maxZ = clamp(pzMax - pad, sz + 1.5, sz + 5.2);
    }
    if (Number.isFinite(pyMin) && Number.isFinite(pyMax) && pyMax - pyMin > 1.4) {
      minY = clamp(pyMin + 0.55, 0.55, sy + 0.1);
      maxY = clamp(pyMax - 0.35, minY + 1.1, sy + 2.2);
    }
  }

  return { minX, maxX, minY, maxY, minZ, maxZ };
}

export function clampPointToRoom(point, bounds, seat, minRadius = 1.35) {
  let x = clamp(point.x, bounds.minX, bounds.maxX);
  let y = clamp(point.y, bounds.minY, bounds.maxY);
  let z = clamp(point.z, bounds.minZ, bounds.maxZ);

  const dx = x - seat.x;
  const dz = z - seat.z;
  const horiz = Math.hypot(dx, dz);
  if (horiz < minRadius) {
    const angle = horiz > 1e-4 ? Math.atan2(dz, dx) : -Math.PI / 2;
    x = clamp(seat.x + Math.cos(angle) * minRadius, bounds.minX, bounds.maxX);
    z = clamp(seat.z + Math.sin(angle) * minRadius, bounds.minZ, bounds.maxZ);
  }
  return { x, y, z };
}

export function radarBlipOffset(dx, dz, turretYaw) {
  // Turret forward is (-sin(yaw), -cos(yaw)); turret right is (cos(yaw), -sin(yaw)).
  const sin = Math.sin(turretYaw);
  const cos = Math.cos(turretYaw);
  return {
    right: dx * cos - dz * sin,
    forward: -dx * sin - dz * cos,
  };
}

export function advanceStreak(streak, gapSeconds, windowSeconds = STREAK_WINDOW) {
  if (!streak || gapSeconds > windowSeconds) return 1;
  return streak + 1;
}

export function streakMultiplier(streak) {
  const safe = Math.max(1, Math.floor(Number(streak) || 1));
  return Math.min(MAX_MULTIPLIER, safe);
}

export function pointsForKill(basePoints, streak = 1) {
  const base = Math.max(1, Math.round(Math.abs(Number(basePoints) || 0)));
  return Math.max(1, Math.round(base * streakMultiplier(streak)));
}

export function accuracyPercent(hits, shots) {
  if (!(shots > 0)) return 0;
  return clamp(Math.round((hits / shots) * 100), 0, 100);
}

export function formatClock(seconds) {
  const safe = Math.max(0, Math.ceil(Number(seconds) || 0));
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

export function chooseTargetKind(items, random = Math.random) {
  if (!Array.isArray(items) || !items.length) return null;
  let total = 0;
  for (const item of items) total += item.weight > 0 ? item.weight : 1;
  if (total <= 0) return null;
  let roll = random() * total;
  for (const item of items) {
    roll -= item.weight > 0 ? item.weight : 1;
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

export function emptyScoreTables() {
  return { mixed: [], scifi: [], aviation: [] };
}

export function compareScores(a, b) {
  return b.score - a.score || b.kills - a.kills || b.streak - a.streak || a.at - b.at;
}

export function normalizeScoreTables(raw) {
  const tables = emptyScoreTables();
  if (!raw || typeof raw !== "object") return tables;

  for (const fleet of FLEETS) {
    const list = Array.isArray(raw[fleet]) ? raw[fleet] : [];
    tables[fleet] = list
      .filter((entry) => entry && Number.isFinite(Number(entry.score)) && Number(entry.score) > 0)
      .map((entry) => ({
        score: Math.round(Number(entry.score)),
        kills: Math.max(0, Math.round(Number(entry.kills) || 0)),
        streak: Math.max(0, Math.round(Number(entry.streak) || 0)),
        at: Number(entry.at) || 0,
      }))
      .sort(compareScores)
      .slice(0, TOP_N);
  }
  return tables;
}

export function insertScore(list, entry, limit = TOP_N) {
  if (!entry || !(Number(entry.score) > 0)) return list.slice(0, limit);
  return list
    .concat({
      score: Math.round(Number(entry.score)),
      kills: Math.max(0, Math.round(Number(entry.kills) || 0)),
      streak: Math.max(0, Math.round(Number(entry.streak) || 0)),
      at: Number(entry.at) || 0,
    })
    .sort(compareScores)
    .slice(0, limit);
}

export function loadScoreTables(storage, key = SCORE_KEY) {
  try {
    const raw = storage.getItem(key);
    return normalizeScoreTables(raw ? JSON.parse(raw) : null);
  } catch {
    return emptyScoreTables();
  }
}

export function saveScoreTables(storage, tables, key = SCORE_KEY) {
  storage.setItem(key, JSON.stringify(normalizeScoreTables(tables)));
}

export function recordFleetScore(tables, fleet, entry) {
  const next = normalizeScoreTables(tables);
  if (!FLEETS.includes(fleet)) return next;
  next[fleet] = insertScore(next[fleet], entry);
  return next;
}
