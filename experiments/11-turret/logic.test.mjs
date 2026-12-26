import assert from "node:assert/strict";
import {
  accuracyPercent,
  advanceStreak,
  aimAnglesFromDirection,
  chooseTargetKind,
  clampPitch,
  clampPointToRoom,
  computeRoomBounds,
  directionFromAngles,
  emptyScoreTables,
  formatClock,
  insertScore,
  loadScoreTables,
  normalizeScoreTables,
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
  xrSessionInit,
  xrSessionType,
} from "./logic.js";

// Angle round-trips: -Z is yaw 0, pitch 0.
{
  const forward = aimAnglesFromDirection(0, 0, -1);
  assert.ok(Math.abs(forward.yaw) < 1e-10);
  assert.ok(Math.abs(forward.pitch) < 1e-10);

  for (const [yaw, pitch] of [
    [0, 0],
    [0.7, 0.35],
    [-1.4, -0.25],
    [2.8, 0.6],
    [-2.9, 0.1],
  ]) {
    const dir = directionFromAngles(yaw, pitch);
    const back = aimAnglesFromDirection(dir.x, dir.y, dir.z);
    assert.ok(Math.abs(shortestAngleDelta(yaw, back.yaw)) < 1e-10);
    assert.ok(Math.abs(pitch - back.pitch) < 1e-10);
  }
}

// Shortest-arc angle stepping wraps smoothly across ±π.
{
  const delta = shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1);
  assert.ok(Math.abs(delta - 0.2) < 1e-10);
  const stepped = stepAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.15);
  assert.ok(Math.abs(shortestAngleDelta(stepped, -Math.PI + 0.05)) < 1e-10);
  assert.equal(clampPitch(2.0), 1.15);
  assert.equal(clampPitch(-2.0), -0.65);
}

// Swept segment-sphere hit catches fast bolts crossing a target between frames.
{
  const hit = segmentSphereHit(0, 1, 0, 0, 1, -10, 0, 1.05, -4, 0.25);
  assert.ok(hit);
  assert.ok(Math.abs(hit.t - 0.4) < 1e-6);
  assert.ok(hit.distance <= 0.06);

  const miss = segmentSphereHit(0, 1, 0, 0, 1, -10, 1, 1, -4, 0.25);
  assert.equal(miss, null);

  const behind = segmentSphereHit(0, 1, -5, 0, 1, -10, 0, 1, 0, 0.25);
  assert.equal(behind, null);
}

// Ray-sphere distance for lock-on / barrel convergence.
{
  const dist = raySphereDistance(0, 0, 0, 0, 0, -1, 0, 0, -3, 0.5);
  assert.ok(dist !== null && Math.abs(dist - 2.5) < 1e-6);
  assert.equal(raySphereDistance(0, 0, 0, 0, 0, -1, 0, 0, 3, 0.5), null);
  assert.equal(raySphereDistance(0, 0, 0, 0, 0, -1, 2, 0, -3, 0.5), null);
}

// Radar offsets: yaw 0 faces -Z, so -Z is forward and +X is right.
{
  const ahead = radarBlipOffset(0, -3, 0);
  assert.ok(Math.abs(ahead.forward - 3) < 1e-10);
  assert.ok(Math.abs(ahead.right) < 1e-10);

  const right = radarBlipOffset(2, 0, 0);
  assert.ok(Math.abs(right.right - 2) < 1e-10);
  assert.ok(Math.abs(right.forward) < 1e-10);

  // Turned 90° left (+π/2): turret faces -X, so -X is forward and -Z is right.
  const leftAhead = radarBlipOffset(-4, 0, Math.PI / 2);
  assert.ok(Math.abs(leftAhead.forward - 4) < 1e-10);
  assert.ok(Math.abs(leftAhead.right) < 1e-10);
  const leftRight = radarBlipOffset(0, -2, Math.PI / 2);
  assert.ok(Math.abs(leftRight.right - 2) < 1e-10);
}

// Room bounds adapt to detected planes while keeping safe flight space.
{
  const seat = { x: 0, y: 1.35, z: 0 };
  const fallback = computeRoomBounds(seat, []);
  assert.ok(fallback.maxX - fallback.minX > 4);
  assert.ok(fallback.maxY > fallback.minY + 1);

  const room = computeRoomBounds(seat, [
    { x: -2.5, y: 0, z: -3.0 },
    { x: 2.8, y: 0, z: 2.4 },
    { x: -2.5, y: 2.7, z: 2.4 },
    { x: 2.8, y: 2.7, z: -3.0 },
  ]);
  assert.ok(room.minX > -2.5 && room.maxX < 2.8);
  assert.ok(room.maxY < 2.7 && room.minY >= 0.55);

  const safe = clampPointToRoom({ x: 0.1, y: 1.5, z: -0.1 }, room, seat, 1.35);
  assert.ok(Math.hypot(safe.x - seat.x, safe.z - seat.z) >= 1.34);
}

// Scoring, streak multipliers, accuracy, and clock formatting.
{
  assert.equal(advanceStreak(0, 0.2), 1);
  assert.equal(advanceStreak(1, 1.5), 2);
  assert.equal(advanceStreak(3, 5.0), 1);
  assert.equal(streakMultiplier(1), 1);
  assert.equal(streakMultiplier(4), 4);
  assert.equal(streakMultiplier(9), 5);
  assert.equal(pointsForKill(25, 1), 25);
  assert.equal(pointsForKill(25, 3), 75);
  assert.equal(pointsForKill(25, 9), 125);
  assert.equal(accuracyPercent(0, 0), 0);
  assert.equal(accuracyPercent(7, 10), 70);
  assert.equal(accuracyPercent(12, 10), 100);
  assert.equal(formatClock(0), "0:00");
  assert.equal(formatClock(61), "1:01");
  assert.equal(formatClock(59.1), "1:00");
}

// Weighted target selection & high score tables.
{
  const pool = [
    { id: "ufo", weight: 3 },
    { id: "golden", weight: 1 },
  ];
  assert.equal(chooseTargetKind(pool, () => 0.1)?.id, "ufo");
  assert.equal(chooseTargetKind(pool, () => 0.9)?.id, "golden");

  const memory = () => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
    };
  };
  const storage = memory();
  assert.deepEqual(loadScoreTables(storage), emptyScoreTables());

  const updated = recordFleetScore(emptyScoreTables(), "mixed", {
    score: 420,
    kills: 12,
    streak: 4,
    at: 100,
  });
  saveScoreTables(storage, updated);
  const reloaded = loadScoreTables(storage);
  assert.equal(reloaded.mixed.length, 1);
  assert.equal(reloaded.mixed[0].score, 420);
  assert.equal(reloaded.mixed[0].kills, 12);

  const ranked = insertScore(
    [
      { score: 300, kills: 8, streak: 2, at: 1 },
      { score: 500, kills: 10, streak: 3, at: 2 },
    ],
    { score: 500, kills: 14, streak: 4, at: 3 },
  );
  assert.equal(ranked[0].kills, 14);

  const clean = normalizeScoreTables({
    mixed: [{ score: "90", kills: "3", streak: "2", at: "5" }, { score: -5 }, null],
    scifi: "bad",
    unknown: [{ score: 999 }],
  });
  assert.equal(clean.mixed.length, 1);
  assert.equal(clean.scifi.length, 0);
  assert.equal("unknown" in clean, false);
}

// Session mode defaults to AR passthrough and cleanly switches to VR.
{
  assert.equal(normalizeSessionMode("ar"), "ar");
  assert.equal(normalizeSessionMode("vr"), "vr");
  assert.equal(normalizeSessionMode("anything"), "ar");
  assert.equal(xrSessionType("ar"), "immersive-ar");
  assert.equal(xrSessionType("vr"), "immersive-vr");
  const arInit = xrSessionInit("ar", { id: "overlay" });
  assert.deepEqual(arInit.requiredFeatures, ["local-floor"]);
  assert.ok(arInit.optionalFeatures.includes("plane-detection"));
  assert.ok(arInit.domOverlay);
  const vrInit = xrSessionInit("vr", { id: "overlay" });
  assert.deepEqual(vrInit.requiredFeatures, ["local-floor"]);
  assert.equal("domOverlay" in vrInit, false);
}

console.log("turret logic ok");
