import * as THREE from "three";

export const WEAPON_STYLES = {
  plasma: {
    id: "plasma",
    label: "Plasma cannons",
    boltColor: 0x4dfcff,
    coreColor: 0xffffff,
    muzzleColor: 0x72ffff,
    speed: 19,
    cooldown: 0.16,
    dualCooldown: 0.105,
    boltLength: 0.36,
    boltRadius: 0.024,
    hitRadius: 0.08,
  },
  autocannon: {
    id: "autocannon",
    label: "Twin autocannons",
    boltColor: 0xffb84d,
    coreColor: 0xfff7d6,
    muzzleColor: 0xffd275,
    speed: 23,
    cooldown: 0.13,
    dualCooldown: 0.085,
    boltLength: 0.3,
    boltRadius: 0.018,
    hitRadius: 0.075,
  },
  laser: {
    id: "laser",
    label: "Laser blasters",
    boltColor: 0xd6ff4a,
    coreColor: 0xfaffdd,
    muzzleColor: 0xd6ff4a,
    speed: 28,
    cooldown: 0.19,
    dualCooldown: 0.125,
    boltLength: 0.56,
    boltRadius: 0.015,
    hitRadius: 0.08,
  },
};

export const TARGET_CATALOG = [
  {
    id: "ufo",
    name: "Saucer UFO",
    fleet: "scifi",
    points: 25,
    hp: 1,
    radius: 0.24,
    speed: 1.55,
    weight: 5,
    flightStyle: "saucer",
    color: 0x3dffe8,
    radarColor: "#3dffe8",
    build: buildUfo,
  },
  {
    id: "drone",
    name: "Recon Drone",
    fleet: "scifi",
    points: 30,
    hp: 1,
    radius: 0.22,
    speed: 1.85,
    weight: 4,
    flightStyle: "saucer",
    color: 0xc084fc,
    radarColor: "#c084fc",
    build: buildDrone,
  },
  {
    id: "rocket",
    name: "Retro Rocket",
    fleet: "scifi",
    points: 35,
    hp: 1,
    radius: 0.22,
    speed: 2.05,
    weight: 3,
    flightStyle: "plane",
    color: 0xff6b8b,
    radarColor: "#ff6b8b",
    build: buildRocket,
  },
  {
    id: "golden-ufo",
    name: "Golden UFO",
    fleet: "scifi",
    points: 75,
    hp: 1,
    radius: 0.2,
    speed: 2.4,
    weight: 1,
    flightStyle: "zipper",
    color: 0xffd84a,
    radarColor: "#ffd84a",
    bonus: true,
    build: buildGoldenUfo,
  },
  {
    id: "biplane",
    name: "Biplane",
    fleet: "aviation",
    points: 20,
    hp: 1,
    radius: 0.25,
    speed: 1.6,
    weight: 5,
    flightStyle: "plane",
    color: 0xff5252,
    radarColor: "#ff6b6b",
    build: buildBiplane,
  },
  {
    id: "chopper",
    name: "Mini Chopper",
    fleet: "aviation",
    points: 25,
    hp: 1,
    radius: 0.24,
    speed: 1.45,
    weight: 4,
    flightStyle: "saucer",
    color: 0x76e06a,
    radarColor: "#76e06a",
    build: buildChopper,
  },
  {
    id: "jet",
    name: "Jet Interceptor",
    fleet: "aviation",
    points: 40,
    hp: 1,
    radius: 0.23,
    speed: 2.35,
    weight: 3,
    flightStyle: "plane",
    color: 0x7cb8ff,
    radarColor: "#7cb8ff",
    build: buildJet,
  },
  {
    id: "zeppelin",
    name: "Sky Airship",
    fleet: "aviation",
    points: 45,
    hp: 2,
    radius: 0.3,
    speed: 0.9,
    weight: 2,
    flightStyle: "cruiser",
    color: 0xffb45a,
    radarColor: "#ffb45a",
    build: buildZeppelin,
  },
];

export function targetsForFleet(fleetId) {
  if (fleetId === "scifi") return TARGET_CATALOG.filter((t) => t.fleet === "scifi");
  if (fleetId === "aviation") return TARGET_CATALOG.filter((t) => t.fleet === "aviation");
  return TARGET_CATALOG;
}

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: extra.roughness ?? 0.42,
    metalness: extra.metalness ?? 0.18,
    ...extra,
  });
}

function addPart(parent, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.scale.set(sx, sy, sz);
  mesh.frustumCulled = false;
  parent.add(mesh);
  return mesh;
}

function createCanvasPanel(width, height, planeW, planeH) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), material);
  mesh.frustumCulled = false;
  return { canvas, ctx, texture, mesh };
}

export function buildTurretRig(weaponStyle = WEAPON_STYLES.plasma) {
  const root = new THREE.Group();
  const yawGroup = new THREE.Group();
  root.add(yawGroup);

  const darkSteel = mat(0x303a40, { roughness: 0.42, metalness: 0.65 });
  const gunMetal = mat(0x56646e, { roughness: 0.3, metalness: 0.72 });
  const oliveTrim = mat(0x3c4c3d, { roughness: 0.5, metalness: 0.32 });
  const brass = mat(0xd4ad62, { roughness: 0.3, metalness: 0.78 });
  const gripMat = mat(0x1f2426, { roughness: 0.82, metalness: 0.1 });
  const accentGlow = new THREE.MeshBasicMaterial({ color: weaponStyle.boltColor });

  // Open curved lower turret ring framing the seated gunner without blocking passthrough.
  const ringArc = new THREE.TorusGeometry(0.74, 0.022, 10, 44, Math.PI * 1.45);
  addPart(yawGroup, ringArc, darkSteel, 0, -0.52, 0, Math.PI / 2, 0, Math.PI * 0.775);

  const innerTrim = new THREE.TorusGeometry(0.695, 0.008, 8, 38, Math.PI * 1.25);
  addPart(yawGroup, innerTrim, brass, 0, -0.51, 0, Math.PI / 2, 0, Math.PI * 0.875);

  // Slim open canopy side struts & overhead brow arch (wide open centre for clear AR view).
  for (const side of [-1, 1]) {
    addPart(yawGroup, new THREE.CylinderGeometry(0.015, 0.02, 0.44, 8), darkSteel, side * 0.6, -0.34, -0.44, 0.16, 0, side * 0.1);
    addPart(yawGroup, new THREE.CylinderGeometry(0.011, 0.015, 0.58, 8), gunMetal, side * 0.54, 0.12, -0.42, -0.2, 0, side * 0.22);
    // Outboard trunnion cheek mounts supporting the twin cannon cradle.
    addPart(yawGroup, new THREE.BoxGeometry(0.065, 0.11, 0.14), gunMetal, side * 0.44, -0.24, -0.46);
    addPart(yawGroup, new THREE.CylinderGeometry(0.032, 0.032, 0.08, 12), brass, side * 0.44, -0.24, -0.46, 0, 0, Math.PI / 2);
  }

  // Overhead canopy brow bar with status banner angled down towards the gunner's eyes.
  addPart(yawGroup, new THREE.CylinderGeometry(0.01, 0.01, 0.96, 8), darkSteel, 0, 0.48, -0.34, 0, 0, Math.PI / 2);
  const topBanner = createCanvasPanel(768, 128, 0.4, 0.066);
  topBanner.mesh.position.set(0, 0.435, -0.36);
  topBanner.mesh.rotation.x = 0.32;
  yawGroup.add(topBanner.mesh);

  // Angled cockpit instrument dash sitting cleanly between the two cannons, facing UP towards the gunner!
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(0, -0.255, -0.64);
  // Negative X rotation tilts the +Z front face of PlaneGeometry upwards towards the gunner's eyes at (0, 0, 0).
  consoleGroup.rotation.x = -0.42;
  yawGroup.add(consoleGroup);

  addPart(consoleGroup, new THREE.BoxGeometry(0.5, 0.175, 0.022), darkSteel, 0, 0, -0.014);
  addPart(consoleGroup, new THREE.BoxGeometry(0.515, 0.012, 0.028), brass, 0, 0.09, -0.01);
  addPart(consoleGroup, new THREE.BoxGeometry(0.515, 0.012, 0.028), gunMetal, 0, -0.09, -0.01);

  const scorePanel = createCanvasPanel(512, 256, 0.26, 0.135);
  scorePanel.mesh.position.set(-0.105, 0, 0.004);
  consoleGroup.add(scorePanel.mesh);

  const radarPanel = createCanvasPanel(320, 320, 0.155, 0.155);
  radarPanel.mesh.position.set(0.145, 0, 0.004);
  consoleGroup.add(radarPanel.mesh);

  // Pitching weapon cradle pivoted at trunnion axis (clear of the dashboard and sightline).
  const pitchGroup = new THREE.Group();
  pitchGroup.position.set(0, -0.24, -0.46);
  yawGroup.add(pitchGroup);

  // Subtle twin yoke handles tucked below the centre dash (no bar crossing the sightline).
  for (const side of [-1, 1]) {
    addPart(pitchGroup, new THREE.CylinderGeometry(0.013, 0.015, 0.11, 10), gripMat, side * 0.2, -0.1, 0.08, 0.24, 0, side * -0.14);
    addPart(pitchGroup, new THREE.BoxGeometry(0.01, 0.032, 0.02), brass, side * 0.2, -0.09, 0.06);
  }

  // Twin heavy cannons mounted left & right extending forward into the room.
  const leftGun = buildTwinCannon(-1, darkSteel, gunMetal, oliveTrim, brass, accentGlow);
  const rightGun = buildTwinCannon(1, darkSteel, gunMetal, oliveTrim, brass, accentGlow);
  pitchGroup.add(leftGun.group, rightGun.group);

  // World-space holographic target reticle sitting at the aim convergence point.
  const reticle = buildWorldReticle(weaponStyle.boltColor);

  // Subtle twin aiming laser beams from muzzles to convergence point.
  const beams = [createLaserBeam(weaponStyle.boltColor), createLaserBeam(weaponStyle.boltColor)];

  return {
    root,
    yawGroup,
    pitchGroup,
    guns: [leftGun, rightGun],
    scorePanel,
    radarPanel,
    topBanner,
    reticle,
    beams,
    accentGlow,
  };
}

function buildTwinCannon(side, darkSteel, gunMetal, oliveTrim, brass, accentGlow) {
  const group = new THREE.Group();
  group.position.set(side * 0.36, 0.02, 0.0);

  // Sleek tapered receiver & breech housing with high-contrast rails and glowing power strips.
  addPart(group, new THREE.BoxGeometry(0.085, 0.085, 0.28), oliveTrim, 0, 0, -0.11);
  addPart(group, new THREE.BoxGeometry(0.095, 0.024, 0.22), gunMetal, 0, 0.044, -0.1);
  addPart(group, new THREE.BoxGeometry(0.016, 0.012, 0.2), accentGlow, side * -0.044, 0.022, -0.12);
  // Outboard rotary ammo / plasma cell drum.
  addPart(group, new THREE.CylinderGeometry(0.038, 0.038, 0.12, 14), darkSteel, side * 0.068, -0.012, -0.09, Math.PI / 2, 0, 0);
  addPart(group, new THREE.CylinderGeometry(0.04, 0.04, 0.016, 14), accentGlow, side * 0.068, -0.012, -0.09, Math.PI / 2, 0, 0);

  // Recoil assembly that kicks backward along +Z on every shot.
  const recoilGroup = new THREE.Group();
  group.add(recoilGroup);

  // Ventilated barrel shroud & brass cooling fins.
  addPart(recoilGroup, new THREE.CylinderGeometry(0.03, 0.036, 0.34, 12), gunMetal, 0, 0.008, -0.39, Math.PI / 2, 0, 0);
  for (let i = 0; i < 4; i += 1) {
    addPart(recoilGroup, new THREE.TorusGeometry(0.037, 0.0055, 6, 14), i % 2 ? brass : darkSteel, 0, 0.008, -0.28 - i * 0.07);
  }
  // Long rifled main barrel thrusting forward into the room.
  addPart(recoilGroup, new THREE.CylinderGeometry(0.018, 0.023, 0.62, 12), gunMetal, 0, 0.008, -0.58, Math.PI / 2, 0, 0);
  // Under-barrel brass recoil stabiliser rod.
  addPart(recoilGroup, new THREE.CylinderGeometry(0.009, 0.011, 0.46, 8), brass, 0, -0.03, -0.46, Math.PI / 2, 0, 0);
  // Flared muzzle brake + glowing muzzle ring.
  addPart(recoilGroup, new THREE.CylinderGeometry(0.028, 0.022, 0.075, 10), darkSteel, 0, 0.008, -0.88, Math.PI / 2, 0, 0);
  const muzzleGlow = addPart(recoilGroup, new THREE.TorusGeometry(0.025, 0.006, 8, 16), accentGlow, 0, 0.008, -0.915);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.008, -0.935);
  recoilGroup.add(muzzle);

  return {
    side,
    group,
    recoilGroup,
    muzzle,
    muzzleGlow,
    recoil: 0,
    heat: 0,
  };
}

function buildWorldReticle(color) {
  const group = new THREE.Group();
  const outerMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
    depthWrite: false,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });

  const outerRing = addPart(group, new THREE.RingGeometry(0.055, 0.068, 28), outerMat);
  const dot = addPart(group, new THREE.CircleGeometry(0.011, 14), innerMat);

  const ticks = new THREE.Group();
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 2;
    const tick = addPart(ticks, new THREE.PlaneGeometry(0.011, 0.034), outerMat, Math.cos(angle) * 0.088, Math.sin(angle) * 0.088, 0, 0, 0, angle + Math.PI / 2);
    tick.renderOrder = 10;
  }
  group.add(ticks);
  outerRing.renderOrder = 10;
  dot.renderOrder = 11;
  group.frustumCulled = false;

  return { group, outerRing, ticks, outerMat, innerMat };
}

function createLaserBeam(color) {
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -1),
  ]);
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const line = new THREE.Line(geometry, material);
  line.frustumCulled = false;
  return line;
}

export function setTurretWeaponTheme(rig, style) {
  rig.accentGlow.color.setHex(style.boltColor);
  rig.reticle.outerMat.color.setHex(style.boltColor);
  for (const beam of rig.beams) beam.material.color.setHex(style.boltColor);
}

// ---------------------------------------------------------------------------
// Procedural Flying Targets (orientated facing local -Z forward)
// ---------------------------------------------------------------------------

function buildUfo() {
  const group = new THREE.Group();
  const hull = mat(0x9fb3be, { roughness: 0.25, metalness: 0.78 });
  const rim = mat(0x314552, { roughness: 0.35, metalness: 0.65 });
  const dome = mat(0x5ef8ff, { roughness: 0.14, metalness: 0.1, transparent: true, opacity: 0.72, emissive: 0x16808a, emissiveIntensity: 0.55 });
  const glow = new THREE.MeshBasicMaterial({ color: 0x3dffe8 });
  const core = new THREE.MeshBasicMaterial({ color: 0xd6ff4a });

  addPart(group, new THREE.SphereGeometry(0.22, 22, 14), hull, 0, 0, 0, 0, 0, 0, 1, 0.26, 1);
  addPart(group, new THREE.CylinderGeometry(0.15, 0.23, 0.04, 20), rim, 0, -0.025, 0);
  addPart(group, new THREE.SphereGeometry(0.11, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), dome, 0, 0.032, 0);
  addPart(group, new THREE.SphereGeometry(0.045, 10, 8), core, 0, 0.06, 0);
  addPart(group, new THREE.TorusGeometry(0.11, 0.012, 8, 20), glow, 0, -0.055, 0, Math.PI / 2, 0, 0);

  const spinner = new THREE.Group();
  group.add(spinner);
  const bulbGeo = new THREE.SphereGeometry(0.019, 8, 6);
  const amber = new THREE.MeshBasicMaterial({ color: 0xffd25a });
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    addPart(spinner, bulbGeo, i % 2 ? glow : amber, Math.cos(a) * 0.205, 0.004, Math.sin(a) * 0.205);
  }
  group.userData.spinners = [{ object: spinner, axis: "y", speed: 3.4 }];
  return group;
}

function buildGoldenUfo() {
  const group = new THREE.Group();
  const gold = mat(0xffc93b, { roughness: 0.2, metalness: 0.88, emissive: 0x5c3c00, emissiveIntensity: 0.35 });
  const dome = mat(0xff6ef0, { roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.78, emissive: 0x99188c, emissiveIntensity: 0.65 });
  const spark = new THREE.MeshBasicMaterial({ color: 0xfff5a8 });

  addPart(group, new THREE.SphereGeometry(0.19, 20, 14), gold, 0, 0, 0, 0, 0, 0, 1, 0.28, 1);
  addPart(group, new THREE.SphereGeometry(0.095, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), dome, 0, 0.03, 0);
  const halo = addPart(group, new THREE.TorusGeometry(0.24, 0.01, 8, 24), spark, 0, 0, 0, Math.PI / 2 + 0.22, 0, 0);

  const spinner = new THREE.Group();
  group.add(spinner);
  const bulbGeo = new THREE.SphereGeometry(0.018, 8, 6);
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2;
    addPart(spinner, bulbGeo, spark, Math.cos(a) * 0.185, 0.004, Math.sin(a) * 0.185);
  }
  group.userData.spinners = [
    { object: spinner, axis: "y", speed: 6.5 },
    { object: halo, axis: "z", speed: 4.0 },
  ];
  return group;
}

function buildDrone() {
  const group = new THREE.Group();
  const frame = mat(0x282b33, { roughness: 0.4, metalness: 0.55 });
  const shell = mat(0x9b5de5, { roughness: 0.32, metalness: 0.25, emissive: 0x3b126b, emissiveIntensity: 0.35 });
  const eye = new THREE.MeshBasicMaterial({ color: 0xff3b5c });
  const rotorGlow = new THREE.MeshBasicMaterial({ color: 0x8dfcff, transparent: true, opacity: 0.65, side: THREE.DoubleSide });

  addPart(group, new THREE.BoxGeometry(0.12, 0.065, 0.15), shell, 0, 0, 0);
  addPart(group, new THREE.SphereGeometry(0.026, 10, 8), eye, 0, -0.005, -0.075);

  const spinners = [];
  const corners = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  for (const [sx, sz] of corners) {
    const armAngle = Math.atan2(sx, sz);
    addPart(group, new THREE.BoxGeometry(0.018, 0.014, 0.2), frame, sx * 0.08, 0.005, sz * 0.08, 0, armAngle, 0);
    addPart(group, new THREE.TorusGeometry(0.065, 0.008, 6, 16), frame, sx * 0.145, 0.018, sz * 0.145, Math.PI / 2, 0, 0);
    const rotor = new THREE.Group();
    rotor.position.set(sx * 0.145, 0.024, sz * 0.145);
    addPart(rotor, new THREE.BoxGeometry(0.11, 0.005, 0.016), rotorGlow);
    addPart(rotor, new THREE.BoxGeometry(0.016, 0.005, 0.11), rotorGlow);
    group.add(rotor);
    spinners.push({ object: rotor, axis: "y", speed: sx * sz * 18 });
  }
  group.userData.spinners = spinners;
  return group;
}

function buildRocket() {
  const group = new THREE.Group();
  const hull = mat(0xe6edf5, { roughness: 0.28, metalness: 0.55 });
  const red = mat(0xff4d6d, { roughness: 0.35, metalness: 0.22, emissive: 0x4d0b1a, emissiveIntensity: 0.25 });
  const glass = mat(0x69e2ff, { roughness: 0.15, metalness: 0.1, emissive: 0x1a7899, emissiveIntensity: 0.5 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffae34, transparent: true, opacity: 0.88 });
  const coreFlameMat = new THREE.MeshBasicMaterial({ color: 0xfff6b8 });

  addPart(group, new THREE.CylinderGeometry(0.055, 0.065, 0.24, 14), hull, 0, 0, 0.02, Math.PI / 2, 0, 0);
  addPart(group, new THREE.ConeGeometry(0.055, 0.13, 14), red, 0, 0, -0.165, -Math.PI / 2, 0, 0);
  addPart(group, new THREE.CylinderGeometry(0.065, 0.045, 0.06, 12), red, 0, 0, 0.16, Math.PI / 2, 0, 0);
  addPart(group, new THREE.SphereGeometry(0.028, 10, 8), glass, 0, 0.048, -0.02);

  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    const fin = new THREE.Group();
    fin.rotation.z = a;
    addPart(fin, new THREE.BoxGeometry(0.012, 0.095, 0.11), red, 0, 0.08, 0.12, -0.25, 0, 0);
    group.add(fin);
  }

  const flame = new THREE.Group();
  flame.position.set(0, 0, 0.23);
  addPart(flame, new THREE.ConeGeometry(0.038, 0.14, 10), flameMat, 0, 0, 0.04, Math.PI / 2, 0, 0);
  addPart(flame, new THREE.ConeGeometry(0.02, 0.09, 8), coreFlameMat, 0, 0, 0.02, Math.PI / 2, 0, 0);
  group.add(flame);

  group.userData.flicker = flame;
  return group;
}

function buildBiplane() {
  const group = new THREE.Group();
  const red = mat(0xe63946, { roughness: 0.36, metalness: 0.18, emissive: 0x450b10, emissiveIntensity: 0.2 });
  const cream = mat(0xf6ead4, { roughness: 0.45, metalness: 0.08 });
  const yellow = mat(0xffc93b, { roughness: 0.35, metalness: 0.25 });
  const strut = mat(0x3a2e28, { roughness: 0.7 });
  const propMat = mat(0xffe7a8, { roughness: 0.3, metalness: 0.3 });

  addPart(group, new THREE.CylinderGeometry(0.045, 0.024, 0.34, 10), red, 0, 0, 0.02, Math.PI / 2, 0, 0);
  addPart(group, new THREE.CylinderGeometry(0.047, 0.045, 0.06, 10), yellow, 0, 0, -0.15, Math.PI / 2, 0, 0);
  addPart(group, new THREE.BoxGeometry(0.46, 0.014, 0.1), red, 0, 0.075, -0.05);
  addPart(group, new THREE.BoxGeometry(0.4, 0.014, 0.095), cream, 0, -0.025, -0.04);
  for (const x of [-0.14, 0.14]) {
    addPart(group, new THREE.CylinderGeometry(0.006, 0.006, 0.1, 6), strut, x, 0.025, -0.045);
  }
  addPart(group, new THREE.BoxGeometry(0.16, 0.01, 0.065), cream, 0, 0.015, 0.17);
  addPart(group, new THREE.BoxGeometry(0.012, 0.09, 0.075), red, 0, 0.055, 0.17);
  addPart(group, new THREE.SphereGeometry(0.024, 8, 8), strut, 0, 0.048, 0.02);

  const prop = new THREE.Group();
  prop.position.set(0, 0, -0.19);
  addPart(prop, new THREE.BoxGeometry(0.17, 0.018, 0.008), propMat);
  addPart(prop, new THREE.SphereGeometry(0.018, 8, 8), yellow);
  group.add(prop);

  group.userData.spinners = [{ object: prop, axis: "z", speed: 22 }];
  return group;
}

function buildChopper() {
  const group = new THREE.Group();
  const body = mat(0x4bc95c, { roughness: 0.35, metalness: 0.22, emissive: 0x103b17, emissiveIntensity: 0.2 });
  const dark = mat(0x232a2e, { roughness: 0.5, metalness: 0.6 });
  const glass = mat(0x9ee8ff, { roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.78 });
  const blade = mat(0xe8f0df, { roughness: 0.35, metalness: 0.4 });

  addPart(group, new THREE.SphereGeometry(0.09, 14, 10), body, 0, 0, -0.02, 0, 0, 0, 0.85, 0.9, 1.35);
  addPart(group, new THREE.SphereGeometry(0.072, 12, 10), glass, 0, 0.015, -0.075, 0, 0, 0, 0.85, 0.75, 0.9);
  addPart(group, new THREE.CylinderGeometry(0.016, 0.026, 0.24, 8), body, 0, 0.01, 0.16, Math.PI / 2, 0, 0);
  addPart(group, new THREE.BoxGeometry(0.012, 0.09, 0.05), body, 0, 0.04, 0.27);
  for (const side of [-1, 1]) {
    addPart(group, new THREE.CylinderGeometry(0.007, 0.007, 0.22, 6), dark, side * 0.068, -0.095, -0.02, Math.PI / 2, 0, 0);
    addPart(group, new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), dark, side * 0.055, -0.072, -0.06, 0, 0, side * -0.3);
    addPart(group, new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), dark, side * 0.055, -0.072, 0.03, 0, 0, side * -0.3);
  }
  addPart(group, new THREE.CylinderGeometry(0.012, 0.014, 0.05, 8), dark, 0, 0.09, -0.02);
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 0.115, -0.02);
  addPart(mainRotor, new THREE.BoxGeometry(0.42, 0.007, 0.026), blade);
  addPart(mainRotor, new THREE.BoxGeometry(0.026, 0.007, 0.42), blade);
  group.add(mainRotor);

  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.022, 0.045, 0.27);
  addPart(tailRotor, new THREE.BoxGeometry(0.006, 0.09, 0.015), blade);
  group.add(tailRotor);

  group.userData.spinners = [
    { object: mainRotor, axis: "y", speed: 18 },
    { object: tailRotor, axis: "x", speed: 24 },
  ];
  return group;
}

function buildJet() {
  const group = new THREE.Group();
  const hull = mat(0x78b0f0, { roughness: 0.28, metalness: 0.62, emissive: 0x102848, emissiveIntensity: 0.25 });
  const trim = mat(0x28384d, { roughness: 0.4, metalness: 0.6 });
  const canopy = mat(0xffe17d, { roughness: 0.12, metalness: 0.2, emissive: 0x6b4f08, emissiveIntensity: 0.4 });
  const burner = new THREE.MeshBasicMaterial({ color: 0xff8b2e, transparent: true, opacity: 0.9 });

  addPart(group, new THREE.CylinderGeometry(0.032, 0.048, 0.3, 10), hull, 0, 0, 0.02, Math.PI / 2, 0, 0);
  addPart(group, new THREE.ConeGeometry(0.032, 0.14, 10), trim, 0, 0, -0.2, -Math.PI / 2, 0, 0);
  for (const side of [-1, 1]) {
    addPart(group, new THREE.BoxGeometry(0.22, 0.012, 0.16), hull, side * 0.11, -0.005, 0.03, 0, side * 0.48, 0);
    addPart(group, new THREE.BoxGeometry(0.012, 0.085, 0.095), trim, side * 0.055, 0.045, 0.13, 0, 0, side * -0.28);
    addPart(
      group,
      new THREE.SphereGeometry(0.013, 6, 6),
      new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff3b3b : 0x4dff6b }),
      side * 0.21,
      -0.005,
      0.085,
    );
  }
  addPart(group, new THREE.SphereGeometry(0.032, 10, 8), canopy, 0, 0.032, -0.06, 0, 0, 0, 0.7, 0.6, 1.8);

  const flame = new THREE.Group();
  flame.position.set(0, 0, 0.18);
  addPart(flame, new THREE.ConeGeometry(0.032, 0.15, 10), burner, 0, 0, 0.05, Math.PI / 2, 0, 0);
  group.add(flame);
  group.userData.flicker = flame;
  return group;
}

function buildZeppelin() {
  const group = new THREE.Group();
  const hull = mat(0xf4e3c1, { roughness: 0.55, metalness: 0.08 });
  const stripe = mat(0xff8c38, { roughness: 0.45, metalness: 0.15, emissive: 0x4a2005, emissiveIntensity: 0.2 });
  const gondola = mat(0x4c3726, { roughness: 0.6, metalness: 0.35 });
  const brass = mat(0xd4af5a, { roughness: 0.35, metalness: 0.75 });

  addPart(group, new THREE.SphereGeometry(0.145, 18, 14), hull, 0, 0.03, 0, 0, 0, 0, 0.88, 0.88, 2.05);
  addPart(group, new THREE.TorusGeometry(0.128, 0.014, 8, 20), stripe, 0, 0.03, -0.06);
  addPart(group, new THREE.TorusGeometry(0.128, 0.014, 8, 20), stripe, 0, 0.03, 0.06);
  addPart(group, new THREE.BoxGeometry(0.012, 0.24, 0.11), stripe, 0, 0.03, 0.23);
  addPart(group, new THREE.BoxGeometry(0.24, 0.012, 0.11), stripe, 0, 0.03, 0.23);
  addPart(group, new THREE.BoxGeometry(0.07, 0.055, 0.16), gondola, 0, -0.125, -0.02);
  addPart(group, new THREE.BoxGeometry(0.076, 0.018, 0.12), brass, 0, -0.118, -0.02);

  const prop = new THREE.Group();
  prop.position.set(0, -0.125, 0.07);
  addPart(prop, new THREE.BoxGeometry(0.085, 0.012, 0.008), brass);
  group.add(prop);

  group.userData.spinners = [{ object: prop, axis: "z", speed: 15 }];
  return group;
}

export function buildTargetInstance(def) {
  const mesh = def.build();
  mesh.traverse((obj) => {
    obj.frustumCulled = false;
  });
  return mesh;
}

export function buildVrEnvironment() {
  const group = new THREE.Group();

  // Gradient twilight-to-midnight sky dome (only added in VR mode, never in AR passthrough).
  const domeGeo = new THREE.SphereGeometry(42, 32, 20);
  const pos = domeGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const topColor = new THREE.Color(0x050914);
  const midColor = new THREE.Color(0x0e1d36);
  const horizonColor = new THREE.Color(0x283652);
  const groundColor = new THREE.Color(0x0b1018);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i += 1) {
    const ny = pos.getY(i) / 42;
    if (ny >= 0) {
      if (ny < 0.28) tmpColor.copy(horizonColor).lerp(midColor, ny / 0.28);
      else tmpColor.copy(midColor).lerp(topColor, (ny - 0.28) / 0.72);
    } else {
      tmpColor.copy(horizonColor).lerp(groundColor, Math.min(1, -ny * 3));
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  domeGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(
    domeGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false }),
  );
  group.add(dome);

  // Starfield scattered across the upper hemisphere.
  const starCount = 460;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const starPalette = [
    new THREE.Color(0xffffff),
    new THREE.Color(0xbfe3ff),
    new THREE.Color(0xffe7b8),
    new THREE.Color(0x98f5ff),
  ];
  for (let i = 0; i < starCount; i += 1) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.05 + Math.random() * 0.95);
    const r = 34 + Math.random() * 5;
    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    const c = starPalette[i % starPalette.length];
    const bright = 0.55 + Math.random() * 0.45;
    starColors[i * 3] = c.r * bright;
    starColors[i * 3 + 1] = c.g * bright;
    starColors[i * 3 + 2] = c.b * bright;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute("color", new THREE.BufferAttribute(starColors, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ size: 0.22, vertexColors: true, transparent: true, opacity: 0.9 }),
  );
  group.add(stars);

  // Distant ringed planet landmark in the upper sky for 360° orientation.
  const planetGroup = new THREE.Group();
  planetGroup.position.set(-14, 15, -24);
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 20, 16),
    new THREE.MeshBasicMaterial({ color: 0x5c7eb8 }),
  );
  const planetRing = new THREE.Mesh(
    new THREE.RingGeometry(3.4, 4.7, 36),
    new THREE.MeshBasicMaterial({ color: 0xc2d8ff, transparent: true, opacity: 0.48, side: THREE.DoubleSide }),
  );
  planetRing.rotation.set(Math.PI * 0.42, 0.35, 0.2);
  planetGroup.add(planet, planetRing);
  group.add(planetGroup);

  // Elevated octagonal gunnery deck beneath the turret seat.
  const deckMat = mat(0x1e262c, { roughness: 0.72, metalness: 0.45 });
  const rimMat = mat(0x3a4a54, { roughness: 0.45, metalness: 0.65 });
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.7, 0.16, 8), deckMat);
  deck.position.y = -0.08;
  group.add(deck);

  const deckRim = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.045, 8, 8), rimMat);
  deckRim.rotation.x = Math.PI / 2;
  deckRim.rotation.z = Math.PI / 8;
  deckRim.position.y = 0.01;
  group.add(deckRim);

  const beaconMat = new THREE.MeshBasicMaterial({ color: 0x4dfcff });
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), beaconMat);
    beacon.position.set(Math.cos(a) * 2.4, 0.06, Math.sin(a) * 2.4);
    group.add(beacon);
  }

  // Subtle distant horizon grid far below the sky deck.
  const lowerGrid = new THREE.GridHelper(36, 24, 0x26445a, 0x162838);
  lowerGrid.position.y = -2.6;
  group.add(lowerGrid);

  return group;
}
