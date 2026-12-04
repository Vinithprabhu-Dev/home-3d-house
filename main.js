import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';

/* ---------- renderer / scene ---------- */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xbfdcff, 70, 230);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
camera.position.set(24, 15, 30);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 2.5, 0);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2 - 0.02;
controls.maxDistance = 90;
controls.minDistance = 2;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.5;

/* ---------- materials ---------- */
const mcache = {};
function M(color, o = {}) {
  const k = color + JSON.stringify(o);
  return mcache[k] || (mcache[k] = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...o }));
}
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1, emissive: 0xffc27a, emissiveIntensity: 0 });
const emissives = []; // ceiling lamp discs
const lamps = [];     // point lights

/* ---------- helpers ---------- */
function mesh(geo, mat, parent, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (shadow) { m.castShadow = true; m.receiveShadow = true; }
  parent.add(m);
  return m;
}
// box with bottom at y, centered x,z
function bx(parent, w, h, d, color, x, y, z, o) {
  return mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'number' ? M(color, o) : color, parent, x, y + h / 2, z);
}
function cy(parent, r, h, color, x, y, z, o, seg = 20) {
  return mesh(new THREE.CylinderGeometry(r, r, h, seg), typeof color === 'number' ? M(color, o) : color, parent, x, y + h / 2, z);
}
function grp(parent, x = 0, y = 0, z = 0, ry = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g); return g;
}

const house = new THREE.Group(); scene.add(house);
const gGround = grp(house), gUpper = grp(house), gRoof = grp(house), gOut = grp(scene);
const colliders = []; // {x0,x1,z0,z1,lv}
const doors = [];

/* ---------- walls ---------- */
const WALL_INT = 0xf3eee6, WALL_EXT = 0xe9dcc8;
function wall(parent, x1, z1, x2, z2, o) {
  const { y0, h, t = 0.12, ext = false, lv = 0, ops = [] } = o;
  const L = Math.hypot(x2 - x1, z2 - z1), dx = (x2 - x1) / L, dz = (z2 - z1) / L;
  const g = grp(parent, x1, y0, z1, -Math.atan2(dz, dx));
  const mat = M(ext ? WALL_EXT : WALL_INT, { roughness: 0.9 });
  const piece = (u0, u1, a, b, col = true) => {
    if (u1 - u0 < 0.002 || b - a < 0.002) return;
    mesh(new THREE.BoxGeometry(u1 - u0, b - a, t), mat, g, (u0 + u1) / 2, (a + b) / 2, 0);
  };
  const solid = (u0, u1) => {
    if (u1 - u0 < 0.02) return;
    const ax = x1 + dx * u0, az = z1 + dz * u0, bx_ = x1 + dx * u1, bz = z1 + dz * u1;
    const alongX = Math.abs(dz) < 1e-6, e = t / 2;
    colliders.push({
      x0: Math.min(ax, bx_) - (alongX ? 0 : e), x1: Math.max(ax, bx_) + (alongX ? 0 : e),
      z0: Math.min(az, bz) - (alongX ? e : 0), z1: Math.max(az, bz) + (alongX ? e : 0), lv
    });
  };
  const sorted = [...ops].sort((a, b) => a.at - b.at);
  let cur = 0;
  for (const op of sorted) {
    const l = op.at - op.w / 2, r = op.at + op.w / 2;
    piece(cur, l, 0, h); solid(cur, l);
    const kind = op.kind;
    if (kind === 'win') {
      const s = op.sill ?? 0.9, oh = op.h ?? 1.3;
      piece(l, r, 0, s); piece(l, r, s + oh, h);
      solid(l, r);
      glass(g, l, r, s, s + oh, t);
    } else {
      const top = op.h ?? (kind === 'garage' ? 2.5 : kind === 'slider' ? 2.4 : kind === 'gap' ? 2.3 : 2.15);
      piece(l, r, top, h);
      if (kind === 'door') addDoor(g, l, r, top, op, t, ext);
      if (kind === 'slider') glass(g, l, r, 0.02, top, t, true);
      if (kind === 'garage') addGarage(g, l, r, top, t);
    }
    cur = r;
  }
  piece(cur, L, 0, h); solid(cur, L);
  return g;
}
function glass(g, l, r, a, b, t, frame = false) {
  mesh(new THREE.BoxGeometry(r - l, b - a, 0.03), glassMat, g, (l + r) / 2, (a + b) / 2, 0, false);
  const fm = M(0xf7f7f7, { roughness: 0.4 });
  const ft = 0.06;
  mesh(new THREE.BoxGeometry(r - l, ft, t * 0.8), fm, g, (l + r) / 2, a + ft / 2, 0, false);
  mesh(new THREE.BoxGeometry(r - l, ft, t * 0.8), fm, g, (l + r) / 2, b - ft / 2, 0, false);
  mesh(new THREE.BoxGeometry(ft, b - a, t * 0.8), fm, g, l + ft / 2, (a + b) / 2, 0, false);
  mesh(new THREE.BoxGeometry(ft, b - a, t * 0.8), fm, g, r - ft / 2, (a + b) / 2, 0, false);
  mesh(new THREE.BoxGeometry(ft * 0.7, b - a, t * 0.8), fm, g, (l + r) / 2, (a + b) / 2, 0, false);
  if (!frame) mesh(new THREE.BoxGeometry(r - l + 0.1, 0.05, t + 0.12), M(0xffffff), g, (l + r) / 2, a - 0.02, 0, false);
}
function addDoor(g, l, r, top, op, t, ext) {
  const w = r - l, flip = !!op.flip;
  const pivot = grp(g, flip ? r : l, 0, 0);
  const col = ext ? 0x6b3f22 : 0xb58a5c;
  const panel = bx(pivot, w - 0.03, top - 0.02, 0.05, col, flip ? -w / 2 : w / 2, 0, 0);
  bx(pivot, 0.08, 0.04, 0.12, 0xcfd3d8, flip ? -w + 0.12 : w - 0.12, 1.0, 0);
  const d = { pivot, open: false, ang: 0, dir: (flip ? 1 : -1) * (op.swing || 1), type: 'door' };
  panel.userData.door = d; pivot.children.forEach(c => c.userData.door = d);
  d.world = new THREE.Vector3(); g.updateWorldMatrix(true, false);
  d.world.set((l + r) / 2, 0, 0).applyMatrix4(g.matrixWorld);
  doors.push(d);
}
function addGarage(g, l, r, top, t) {
  const pivot = grp(g, 0, 0, 0);
  const w = r - l;
  const panel = bx(pivot, w - 0.02, top - 0.02, 0.06, 0xdfe3e8, (l + r) / 2, 0, 0);
  for (let i = 1; i < 5; i++) bx(pivot, w - 0.02, 0.02, 0.08, 0xaab0b8, (l + r) / 2, (top / 5) * i, 0);
  const d = { pivot, open: false, ang: 0, type: 'garage', top, world: new THREE.Vector3() };
  pivot.children.forEach(c => c.userData.door = d);
  g.updateWorldMatrix(true, false);
  d.world.set((l + r) / 2, 0, 0).applyMatrix4(g.matrixWorld);
  doors.push(d);
}

/* ---------- structure ---------- */
const GY = 0, UY = 3.2, WH = 3.0;
// foundation + slabs
bx(gGround, 16.4, 0.3, 10.4, 0x8d8d8d, 0, -0.3, 0);
bx(gGround, 16, 0.02, 10, 0xb8b2a6, 0, 0, 0); // ground slab
// upper slab with stair hole (x 6.4..8, z 0..4.9)
const slabM = M(0xd9cdb8);
function slab(x0, x1, z0, z1) { bx(gUpper, x1 - x0, 0.2, z1 - z0, slabM, (x0 + x1) / 2, 3.0, (z0 + z1) / 2); }
slab(-8, 6.4, -5, 5); slab(6.4, 8, -5, 0); slab(6.4, 8, 4.9, 5);
colliders.push(); // floors handled by level

// room floors
const floorMats = {
  wood: M(0xb98a5a, { roughness: 0.55 }), tile: M(0xe6e8ea, { roughness: 0.25 }), dark: M(0x555555, { roughness: 0.7 }),
  carpet: M(0xb9b4c9, { roughness: 1 }), gym: M(0x3a3f47, { roughness: 0.8 }), concrete: M(0x9a9a98, { roughness: 0.95 })
};
function floor(parent, x0, x1, z0, z1, y, kind) {
  bx(parent, x1 - x0, 0.03, z1 - z0, floorMats[kind], (x0 + x1) / 2, y + 0.02, (z0 + z1) / 2, undefined);
}
// ground floors
floor(gGround, -8, -3, -5, 5, 0, 'concrete');
floor(gGround, -3, 3, 0, 5, 0, 'wood');
floor(gGround, -3, 3, -5, 0, 0, 'tile');
floor(gGround, 3, 8, -5, 0, 0, 'wood');
floor(gGround, 3, 8, 0, 5, 0, 'tile');
// upper floors (slab top at UY=3.2; covers avoid stair hole)
floor(gUpper, -8, -5, 2.5, 5, UY, 'wood'); floor(gUpper, -5, -1, 0, 5, UY, 'wood'); floor(gUpper, -8, -5, 0, 2.5, UY, 'tile');
floor(gUpper, -1, 3.5, 0, 5, UY, 'carpet'); floor(gUpper, 3.5, 6.4, 0, 5, UY, 'tile');
floor(gUpper, -8, -2.5, -5, -1.6, UY, 'carpet'); floor(gUpper, -2.5, 2.5, -5, -1.6, UY, 'wood'); floor(gUpper, 2.5, 8, -5, -1.6, UY, 'gym');
floor(gUpper, -8, 8, -1.6, 0, UY, 'wood');

const G = { y0: GY, h: WH, lv: 0 }, U = { y0: UY, h: WH, lv: 1 };
// ground exterior
wall(gGround, -8, 5, 8, 5, { ...G, t: 0.22, ext: true, ops: [
  { at: 2.5, w: 4.2, kind: 'garage' }, { at: 8, w: 4.2, kind: 'win', sill: 0.3, h: 2.2 }, { at: 12.6, w: 1.1, kind: 'door', flip: false, swing: 1 }, { at: 14.3, w: 0.6, kind: 'win', sill: 0.3, h: 2.2 }] });
wall(gGround, 8, -5, -8, -5, { ...G, t: 0.22, ext: true, ops: [
  { at: 2.5, w: 3.2, kind: 'slider' }, { at: 7.5, w: 1.0, kind: 'win', sill: 1.0, h: 1.0 }, { at: 13.4, w: 1.4, kind: 'win', sill: 1.0, h: 1.0 }] });
wall(gGround, -8, -5, -8, 5, { ...G, t: 0.22, ext: true, ops: [{ at: 4, w: 1.4, kind: 'win', sill: 1.2, h: 1.0 }, { at: 8, w: 1.4, kind: 'win', sill: 1.2, h: 1.0 }] });
wall(gGround, 8, 5, 8, -5, { ...G, t: 0.22, ext: true, ops: [{ at: 2.5, w: 1.2, kind: 'win', sill: 0.7, h: 1.3 }, { at: 7, w: 2.0, kind: 'win', sill: 0.8, h: 1.4 }] });
// ground interior
wall(gGround, -3, -5, -3, 5, { ...G, ops: [{ at: 8, w: 1.0, kind: 'door' }] });
wall(gGround, 3, 0, 3, 5, { ...G, ops: [{ at: 3.9, w: 1.8, kind: 'gap' }] });
wall(gGround, 3, -5, 3, 0, { ...G, ops: [{ at: 2.5, w: 2.6, kind: 'gap' }] });
wall(gGround, 3, 0, 8, 0, { ...G, ops: [{ at: 1.8, w: 1.4, kind: 'gap' }] });
wall(gGround, 4.8, 0, 4.8, 2.2, { ...G, ops: [{ at: 1.1, w: 0.9, kind: 'door' }] });
wall(gGround, 3, 2.2, 4.8, 2.2, G);
// upper exterior
wall(gUpper, -8, 5, 8, 5, { ...U, t: 0.22, ext: true, ops: [
  { at: 3.75, w: 2.6, kind: 'slider' }, { at: 9.2, w: 2.0, kind: 'win', sill: 0.7, h: 1.5 }, { at: 12.5, w: 1.0, kind: 'win', sill: 1.2, h: 0.9 }] });
wall(gUpper, 8, -5, -8, -5, { ...U, t: 0.22, ext: true, ops: [
  { at: 2.75, w: 1.6, kind: 'win', sill: 0.9, h: 1.3 }, { at: 9.2, w: 2.0, kind: 'win', sill: 0.9, h: 1.3 }, { at: 14.5, w: 1.6, kind: 'win', sill: 0.9, h: 1.3 }] });
wall(gUpper, -8, -5, -8, 5, { ...U, t: 0.22, ext: true, ops: [{ at: 3.5, w: 1.4, kind: 'win', sill: 0.9, h: 1.3 }, { at: 8.2, w: 0.9, kind: 'win', sill: 1.2, h: 0.9 }] });
wall(gUpper, 8, 5, 8, -5, { ...U, t: 0.22, ext: true, ops: [{ at: 8.2, w: 1.4, kind: 'win', sill: 0.9, h: 1.3 }, { at: 4.5, w: 1.2, kind: 'win', sill: 0.5, h: 1.8 }] });
// upper interior
wall(gUpper, -8, 0, 6.4, 0, { ...U, ops: [{ at: 5.5, w: 1.0, kind: 'door' }, { at: 9.5, w: 1.0, kind: 'door' }, { at: 13.0, w: 0.9, kind: 'door' }] });
wall(gUpper, -8, -1.6, 8, -1.6, { ...U, ops: [{ at: 4, w: 1.0, kind: 'door' }, { at: 8, w: 1.0, kind: 'door' }, { at: 13.2, w: 1.0, kind: 'door' }] });
wall(gUpper, -1, 0, -1, 5, U);
wall(gUpper, 3.5, 0, 3.5, 5, U);
wall(gUpper, 6.4, 0, 6.4, 5, U);
wall(gUpper, -2.5, -5, -2.5, -1.6, U);
wall(gUpper, 2.5, -5, 2.5, -1.6, U);
wall(gUpper, -5, 0, -5, 2.5, { ...U, ops: [{ at: 1.5, w: 0.9, kind: 'door', flip: true }] });
wall(gUpper, -8, 2.5, -5, 2.5, U);
// ceiling (top of upper floor)
bx(gUpper, 16.2, 0.12, 10.2, M(0xf8f6f0), 0, 6.2, 0);

/* stairs */
for (let i = 0; i < 16; i++) {
  const top = (i + 1) * 0.2;
  bx(gGround, 1.5, top, 0.3, 0xa8774a, 7.2, 0, 4.75 - 0.3 * i);
}
// stair rail (lower floor side) and landing rail
bx(gUpper, 0.05, 1.0, 4.8, 0x2b2b2b, 6.5, UY, 2.5, { metalness: 0.5 });

/* roof */
{
  const s = new THREE.Shape();
  s.moveTo(-5.7, 0); s.lineTo(5.7, 0); s.lineTo(0, 2.7); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 17.2, bevelEnabled: false });
  geo.rotateY(Math.PI / 2); geo.translate(-8.6, 0, 0);
  mesh(geo, M(0x8a3b2e, { roughness: 0.7 }), gRoof, 0, 6.26, 0);
  const ang = Math.atan2(2.7, 5.7);
  // solar panels on front slope
  const solar = M(0x1a2d5a, { roughness: 0.2, metalness: 0.6 });
  for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) {
    const sPos = 1.5 + j * 1.8; // distance along z from ridge
    const p = bx(gRoof, 2.2, 0.06, 1.55, solar, -5.8 + i * 2.35 + 1.1, 0, 0);
    const y = 6.26 + 2.7 * (1 - sPos / 5.7) + 0.05;
    p.position.set(-5.8 + i * 2.35 + 1.1, y, sPos + 0.0); p.rotation.x = ang;
  }
  // chimney + vent
  bx(gRoof, 0.9, 3.4, 0.9, 0x7a4a3a, -5.5, 6.2, -2.3);
  cy(gRoof, 0.18, 0.4, 0x666666, 4, 8.5, -2.8);
  // fascia
}

/* ---------- furniture ---------- */
function sofa(p, x, y, z, ry, w = 2.2, col = 0x4d6a8a) {
  const g = grp(p, x, y, z, ry);
  bx(g, w, 0.4, 0.95, col, 0, 0.1, 0); bx(g, w, 0.55, 0.25, col, 0, 0.4, -0.38);
  bx(g, 0.25, 0.3, 0.9, col, -w / 2 + 0.125, 0.5, 0.0); bx(g, 0.25, 0.3, 0.9, col, w / 2 - 0.125, 0.5, 0);
  return g;
}
function table(p, x, y, z, w, d, h = 0.75, col = 0x7a5230, ry = 0) {
  const g = grp(p, x, y, z, ry);
  bx(g, w, 0.06, d, col, 0, h - 0.06, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bx(g, 0.06, h - 0.06, 0.06, col, sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08));
  return g;
}
function chair(p, x, y, z, ry, col = 0x8a6a45) {
  const g = grp(p, x, y, z, ry);
  bx(g, 0.42, 0.05, 0.42, col, 0, 0.44, 0); bx(g, 0.42, 0.5, 0.05, col, 0, 0.5, -0.2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bx(g, 0.04, 0.44, 0.04, col, sx * 0.18, 0, sz * 0.18);
  return g;
}
function bed(p, x, y, z, ry, w = 1.8, l = 2.1, col = 0xdfe6ef) {
  const g = grp(p, x, y, z, ry); // head at -z
  bx(g, w, 0.35, l, 0x6b4a2b, 0, 0, 0); bx(g, w - 0.1, 0.22, l - 0.15, col, 0, 0.35, 0.05);
  bx(g, w + 0.1, 1.0, 0.1, 0x6b4a2b, 0, 0, -l / 2);
  const n = w > 1.3 ? 2 : 1;
  for (let i = 0; i < n; i++) bx(g, w / (n + 0.6), 0.12, 0.45, 0xffffff, (i - (n - 1) / 2) * (w / (n + 0.3)), 0.57, -l / 2 + 0.4);
  bx(g, w - 0.1, 0.05, l * 0.45, 0x5b7a99, 0, 0.57, l * 0.2);
  return g;
}
function wardrobe(p, x, y, z, ry, w = 1.8, col = 0xc9b79c) {
  const g = grp(p, x, y, z, ry);
  bx(g, w, 2.1, 0.6, col, 0, 0, 0);
  bx(g, 0.02, 1.9, 0.02, 0x555555, 0, 0.1, 0.31);
  return g;
}
function toilet(p, x, y, z, ry) {
  const g = grp(p, x, y, z, ry);
  bx(g, 0.4, 0.4, 0.55, 0xffffff, 0, 0, 0.05, { roughness: 0.2 }); bx(g, 0.4, 0.5, 0.18, 0xffffff, 0, 0.3, -0.22, { roughness: 0.2 });
  return g;
}
function vanity(p, x, y, z, ry, w = 1.0) {
  const g = grp(p, x, y, z, ry);
  bx(g, w, 0.8, 0.5, 0x8d6e4a, 0, 0, 0); bx(g, w, 0.04, 0.52, 0xf2f2f2, 0, 0.8, 0, { roughness: 0.2 });
  bx(g, w * 0.5, 0.05, 0.3, 0xdde6ee, 0, 0.82, 0, { roughness: 0.1 });
  cy(g, 0.02, 0.2, 0xb0b8c0, 0, 0.84, -0.18, { metalness: 0.9 }, 8);
  bx(g, w * 0.8, 0.7, 0.03, 0xcfe8ff, 0, 1.2, -0.24, { roughness: 0.05, metalness: 0.8 });
  return g;
}
function tub(p, x, y, z, ry, l = 1.7) {
  const g = grp(p, x, y, z, ry);
  bx(g, l, 0.55, 0.75, 0xffffff, 0, 0, 0, { roughness: 0.2 }); bx(g, l - 0.2, 0.02, 0.55, 0xbfe3ff, 0, 0.54, 0, { roughness: 0.05 });
  return g;
}
function shower(p, x, y, z, ry, s = 0.95) {
  const g = grp(p, x, y, z, ry);
  bx(g, s, 0.05, s, 0xdadde0, 0, 0, 0); mesh(new THREE.BoxGeometry(s, 2.0, 0.03), glassMat, g, 0, 1.05, s / 2, false);
  mesh(new THREE.BoxGeometry(0.03, 2.0, s), glassMat, g, s / 2, 1.05, 0, false);
  cy(g, 0.1, 0.03, 0xb0b8c0, -s / 4, 2.0, -s / 4, { metalness: 0.9 }, 12);
  return g;
}
function plant(p, x, y, z, s = 1) {
  cy(p, 0.18 * s, 0.35 * s, 0xb5651d, x, y, z, undefined, 12);
  mesh(new THREE.IcosahedronGeometry(0.35 * s, 1), M(0x2e7d32), p, x, y + 0.6 * s, z);
}
function lamp(p, x, y, z, col = 0xffd9a0, intensity = 8, dist = 9) {
  const d = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 20), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: col, emissiveIntensity: 0 }), p, x, y, z, false);
  emissives.push(d);
  const l = new THREE.PointLight(col, 0, dist, 1.6); l.position.set(x, y - 0.3, z); p.add(l);
  l.userData.i = intensity; lamps.push(l);
}
function tv(p, x, y, z, ry, w = 1.4) {
  const g = grp(p, x, y, z, ry);
  bx(g, w, 0.8, 0.05, 0x0c0c0e, 0, 0, 0, { roughness: 0.2, metalness: 0.4 });
  return g;
}
function shelf(p, x, y, z, ry, w = 1.6, h = 2.0) {
  const g = grp(p, x, y, z, ry);
  bx(g, w, h, 0.35, 0x6b4a2b, 0, 0, 0);
  const cols = [0xc0392b, 0x2980b9, 0x27ae60, 0xf39c12, 0x8e44ad];
  for (let r = 0; r < 4; r++) for (let i = 0; i < 8; i++) bx(g, 0.1, 0.3, 0.22, cols[(i + r) % 5], -w / 2 + 0.18 + i * (w - 0.3) / 8, 0.2 + r * (h - 0.3) / 4 + 0.05, 0.08);
  return g;
}
function car(p, x, y, z, ry, col = 0xc0392b) {
  const g = grp(p, x, y, z, ry);
  bx(g, 4.4, 0.6, 1.8, col, 0, 0.35, 0, { metalness: 0.6, roughness: 0.3 });
  bx(g, 2.4, 0.55, 1.6, col, -0.1, 0.95, 0, { metalness: 0.6, roughness: 0.3 });
  mesh(new THREE.BoxGeometry(2.3, 0.45, 1.62), glassMat, g, -0.1, 1.2, 0, false);
  for (const sx of [-1.4, 1.4]) for (const sz of [-0.9, 0.9]) {
    const w = mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 20), M(0x111111), g, sx, 0.36, sz); w.rotation.x = Math.PI / 2;
  }
  return g;
}
function tree(p, x, z, s = 1, col = 0x2f7d32) {
  cy(p, 0.18 * s, 1.6 * s, 0x6b4a2b, x, 0, z, undefined, 8);
  mesh(new THREE.ConeGeometry(1.2 * s, 2.4 * s, 10), M(col), p, x, 2.4 * s, z);
  mesh(new THREE.ConeGeometry(0.9 * s, 1.8 * s, 10), M(col), p, x, 3.4 * s, z);
}

// ---- Living room
const A = gGround;
sofa(A, 0.6, 0, 2.6, -Math.PI / 2, 2.6); // faces -x
sofa(A, -0.5, 0, 4.4, Math.PI, 1.6, 0x7a4d4d);
bx(A, 3.0, 0.02, 2.4, 0xa13f3f, -0.8, 0.035, 2.4);
table(A, -0.9, 0, 2.5, 1.2, 0.7, 0.4, 0xd0b48a);
bx(A, 0.5, 0.5, 2.2, 0x3a2f28, -2.75, 0, 2.0); tv(A, -2.9, 1.0, 2.0, Math.PI / 2, 1.5);
// fireplace
bx(A, 0.4, 1.2, 1.4, 0x6e6e6e, -2.8, 0, 3.9); bx(A, 0.05, 0.6, 0.9, 0xff7a1a, -2.58, 0.15, 3.9, { emissive: 0xff5500, emissiveIntensity: 0.8 });
shelf(A, 2.7, 0, 0.9, -Math.PI / 2, 1.5, 2.0); plant(A, 2.5, 0, 4.6, 1.3); plant(A, -2.5, 0, 0.5, 1.1);
cy(A, 0.03, 1.5, 0x333333, -2.4, 0, 4.7, undefined, 8); cy(A, 0.2, 0.25, 0xfff2cc, -2.4, 1.5, 4.7, { emissive: 0xffcc66, emissiveIntensity: 0.3 });
lamp(A, 0, 2.95, 2.5, 0xffd9a0, 10, 11);
// ---- Kitchen
bx(A, 5.2, 0.9, 0.6, 0xf2f2f2, -0.3, 0, -4.65); bx(A, 5.2, 0.04, 0.62, 0x2b2b2b, -0.3, 0.9, -4.65, { roughness: 0.2 });
bx(A, 1.4, 0.7, 0.35, 0xf2f2f2, -2.2, 1.6, -4.8); bx(A, 1.4, 0.7, 0.35, 0xf2f2f2, 1.9, 1.6, -4.8);
bx(A, 0.8, 1.9, 0.7, 0xc9ced3, 2.5, 0, -4.6, { metalness: 0.7, roughness: 0.3 }); // fridge
bx(A, 0.6, 0.02, 0.5, 0x111111, 0.9, 0.92, -4.65, { metalness: 0.5 }); // hob
bx(A, 0.7, 0.05, 0.45, 0xb9c2c9, -1.2, 0.91, -4.65, { metalness: 0.8 }); // sink
bx(A, 2.4, 0.9, 1.0, 0xdcd5c8, -0.3, 0, -2.2); bx(A, 2.5, 0.05, 1.1, 0xf5f5f5, -0.3, 0.9, -2.2, { roughness: 0.2 });
for (let i = 0; i < 3; i++) { cy(A, 0.2, 0.02, 0x333333, -1.0 + i * 0.7, 0.72, -1.4, undefined, 14); cy(A, 0.03, 0.7, 0x333333, -1.0 + i * 0.7, 0, -1.4, undefined, 8); }
bx(A, 0.8, 0.3, 0.5, 0xb9b9b9, 0.9, 2.2, -4.75, { metalness: 0.7 }); // hood
lamp(A, 0, 2.95, -2.5, 0xfff0d0, 10, 11);
// ---- Dining
table(A, 5.5, 0, -2.4, 2.2, 1.1, 0.76, 0x6b4a2b);
for (let i = 0; i < 3; i++) { chair(A, 4.8 + i * 0.7, 0, -3.3, 0); chair(A, 4.8 + i * 0.7, 0, -1.5, Math.PI); }
cy(A, 0.01, 0.9, 0x222222, 5.5, 2.1, -2.4, undefined, 6); mesh(new THREE.SphereGeometry(0.28, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd9a0, emissiveIntensity: 0 }), A, 5.5, 2.0, -2.4, false); emissives.push(A.children[A.children.length - 1]);
bx(A, 0.45, 0.8, 1.8, 0x5a3f28, 7.7, 0, -3.5);
lamp(A, 5.5, 2.95, -2.4, 0xffd9a0, 9, 10);
// ---- Hall + guest bath
bx(A, 1.2, 0.8, 0.35, 0x6b4a2b, 5.3, 0, 0.3);
bx(A, 0.9, 1.3, 0.03, 0xcfe8ff, 5.3, 1.1, 0.12, { metalness: 0.8, roughness: 0.05 });
plant(A, 4.1, 0, 4.6, 1.2);
toilet(A, 3.5, 0, 1.0, Math.PI / 2 * -1); vanity(A, 4.35, 0, 1.6, Math.PI, 0.8);
lamp(A, 5.0, 2.95, 2.5, 0xfff0d0, 8, 9); lamp(A, 3.9, 2.95, 1.1, 0xffffff, 3, 4);
// ---- Garage
car(A, -5.4, 0, 1.0, Math.PI / 2 * 0 + Math.PI / 2, 0xb83227);
bx(A, 0.6, 0.9, 2.0, 0x5d6b78, -7.65, 0, -2.6); bx(A, 0.65, 0.04, 2.05, 0x9aa5ae, -7.65, 0.9, -2.6);
bx(A, 0.7, 0.9, 0.7, 0xffffff, -7.4, 0, -4.6); bx(A, 0.7, 0.9, 0.7, 0xffffff, -6.6, 0, -4.6); // washer, dryer
cy(A, 0.13, 0.04, 0x222222, -7.4, 0.9, -4.25, undefined, 16);
cy(A, 0.28, 1.4, 0xb9c2c9, -4.0, 0, -4.6, { metalness: 0.6 }, 16); // water heater
bx(A, 0.25, 0.5, 0.12, 0x2ecc71, -3.2, 1.0, 3.5, { emissive: 0x2ecc71, emissiveIntensity: 0.3 }); // EV charger
lamp(A, -5.5, 2.95, 0, 0xffffff, 9, 11); lamp(A, -5.5, 2.95, -3.2, 0xffffff, 5, 6);

// ---- UPPER
const B = gUpper;
// master
bed(B, -2.4, UY, 2.8, -Math.PI / 2, 1.9, 2.2); // head at +x? adjust below
bx(B, 0.45, 0.5, 0.45, 0x6b4a2b, -1.4, UY, 1.5); bx(B, 0.45, 0.5, 0.45, 0x6b4a2b, -1.4, UY, 4.1);
wardrobe(B, -7.65, UY, 3.9, Math.PI / 2, 2.0);
bx(B, 2.4, 0.02, 1.8, 0x8aa0b8, -3.7, UY + 0.035, 2.8);
bx(B, 1.2, 0.5, 0.45, 0x6b4a2b, -4.5, UY, 0.35); tv(B, -4.5, UY + 0.9, 0.15, 0, 1.3);
plant(B, -1.6, UY, 4.6, 1.1);
lamp(B, -4.3, 6.1, 2.8, 0xffd9a0, 9, 10);
// ensuite
toilet(B, -7.6, UY, 0.7, Math.PI / 2); tub(B, -6.6, UY, 0.45, 0, 1.6); shower(B, -7.4, UY, 1.95, 0); vanity(B, -5.6, UY, 2.2, Math.PI, 0.9);
lamp(B, -6.5, 6.1, 1.2, 0xffffff, 6, 6);
// bedroom 2
bed(B, 1.0, UY, 3.85, Math.PI, 1.0, 2.0, 0xe7c9d4);
// head against z=5 wall? rotate so head at +z
wardrobe(B, 3.1, UY, 3.3, -Math.PI / 2, 1.6); table(B, -0.4, UY, 0.9, 1.0, 0.5, 0.75, 0x9c7a52); chair(B, -0.4, UY, 1.5, Math.PI);
lamp(B, 1.2, 6.1, 2.5, 0xffe1b8, 8, 9);
// family bath
toilet(B, 5.9, UY, 2.2, -Math.PI / 2); tub(B, 4.2, UY, 4.5, 0, 1.6); vanity(B, 4.3, UY, 0.4, 0, 0.9);
lamp(B, 5.0, 6.1, 2.5, 0xffffff, 6, 8);
// bedroom 3
bed(B, -5.2, UY, -3.5, 0, 1.4, 2.0, 0xd6e6d0); wardrobe(B, -7.65, UY, -3.5, Math.PI / 2, 1.5); table(B, -3.2, UY, -4.5, 1.0, 0.5, 0.75, 0x9c7a52);
lamp(B, -5.2, 6.1, -3.2, 0xffe1b8, 8, 8);
// study
table(B, 0, UY, -4.2, 1.8, 0.8, 0.76, 0x4b3724); bx(B, 0.7, 0.45, 0.03, 0x111418, 0, UY + 0.85, -4.3); chair(B, 0, UY, -3.5, Math.PI, 0x2c2c2c);
shelf(B, -2.3, UY, -3.4, Math.PI / 2, 1.8, 2.2); plant(B, 2.0, UY, -2.1, 1.0);
lamp(B, 0, 6.1, -3.3, 0xfff0d0, 8, 8);
// gym
bx(B, 2.2, 0.15, 0.8, 0x222222, 6.5, UY, -4.3); bx(B, 0.1, 1.2, 0.1, 0x222222, 5.6, UY, -4.3); bx(B, 0.8, 0.1, 0.1, 0x222222, 5.5, UY + 1.2, -4.3);
bx(B, 1.4, 0.4, 0.4, 0x2b2b2b, 4.0, UY, -2.8); cy(B, 0.12, 0.08, 0xaaaaaa, 3.6, UY + 0.4, -2.8, { metalness: 0.8 });
bx(B, 0.04, 1.6, 2.2, 0xcfe8ff, 7.9, UY + 0.5, -2.8, { metalness: 0.8, roughness: 0.05 });
bx(B, 1.7, 0.02, 0.6, 0xb03a8f, 6.0, UY + 0.035, -2.3);
lamp(B, 5.2, 6.1, -3.3, 0xffffff, 8, 9);
// corridor
plant(B, 7.4, UY, -1.0, 1.1); plant(B, -7.5, UY, -1.0, 1.1);
lamp(B, -3.0, 6.1, -0.8, 0xfff0d0, 5, 7); lamp(B, 3.0, 6.1, -0.8, 0xfff0d0, 5, 7);

// balcony
{
  bx(gUpper, 4.8, 0.2, 2.0, 0xc9bfae, -4.25, 3.0, 6.0);
  const r = M(0x2b2b2b, { metalness: 0.6 });
  bx(gUpper, 4.8, 0.05, 0.05, r, -4.25, UY + 1.0, 7.0);
  bx(gUpper, 0.05, 0.05, 2.0, r, -6.65, UY + 1.0, 6.0); bx(gUpper, 0.05, 0.05, 2.0, r, -1.85, UY + 1.0, 6.0);
  mesh(new THREE.BoxGeometry(4.8, 0.9, 0.03), glassMat, gUpper, -4.25, UY + 0.5, 7.0, false);
  table(gUpper, -4.2, UY, 6.2, 0.7, 0.7, 0.7, 0x333333); chair(gUpper, -4.9, UY, 6.3, Math.PI / 2 * -1); chair(gUpper, -3.5, UY, 6.3, Math.PI / 2);
  plant(gUpper, -6.2, UY, 6.7, 1); plant(gUpper, -2.3, UY, 6.7, 1);
  // support posts
  bx(gGround, 0.15, 3.0, 0.15, 0xe9dcc8, -6.6, 0, 6.95); bx(gGround, 0.15, 3.0, 0.15, 0xe9dcc8, -1.9, 0, 6.95);
}
// porch
bx(gGround, 3.2, 0.12, 1.6, 0xc9bfae, 4.6, 0, 5.8); bx(gGround, 3.0, 0.1, 0.9, 0xdadada, 4.6, 0.12, 5.4, undefined);
bx(gGround, 0.14, 2.8, 0.14, 0xf4f4f4, 3.1, 0, 6.5); bx(gGround, 0.14, 2.8, 0.14, 0xf4f4f4, 6.1, 0, 6.5); bx(gGround, 3.4, 0.14, 1.9, 0x8a3b2e, 4.6, 2.8, 5.9);
lamp(gGround, 4.6, 2.75, 6.0, 0xffe2a8, 6, 8);
bx(gGround, 0.5, 0.08, 0.2, 0xffffff, 6.9, 1.5, 5.12, { emissive: 0xffffff, emissiveIntensity: 0 }); // house number plate

/* ---------- outdoors ---------- */
// ground
{
  const gm = mesh(new THREE.PlaneGeometry(1200, 1200), M(0x5b9b45, { roughness: 1 }), gOut, 0, -0.31, 0, false);
  gm.rotation.x = -Math.PI / 2; gm.receiveShadow = true;
  bx(gOut, 34, 0.05, 32, 0x69a84f, 0, -0.31, 1); // lawn
  bx(gOut, 4.4, 0.08, 13, 0x8c8c8c, -5.5, -0.31, 11.5); // driveway
  bx(gOut, 1.6, 0.08, 9, 0xc9c0b0, 4.6, -0.31, 10); // path
  bx(gOut, 34, 0.08, 3.5, 0x777777, 0, -0.31, 18.8); // street
  for (let i = -7; i < 8; i++) bx(gOut, 1.4, 0.09, 0.15, 0xf0e68c, i * 2.3, -0.3, 18.8);
  // fence
  const fm = M(0xf2efe6);
  for (let i = -17; i <= 17; i += 1) {
    if (i > -8 && i < -3) { /* driveway gap */ } else if (i >= 3 && i <= 6) { /* walkway gate gap */ } else bx(gOut, 0.12, 1.1, 0.06, fm, i, -0.31, 16);
  }
  for (let z = -15; z <= 16; z += 1) { bx(gOut, 0.06, 1.2, 0.12, fm, -17, -0.31, z); bx(gOut, 0.06, 1.2, 0.12, fm, 17, -0.31, z); }
  for (let x = -17; x <= 17; x += 1) bx(gOut, 0.12, 1.2, 0.06, fm, x, -0.31, -15);
  bx(gOut, 34, 0.06, 0.04, fm, 0, 0.45, -15); bx(gOut, 0.04, 0.06, 31, fm, -17, 0.45, 0.5); bx(gOut, 0.04, 0.06, 31, fm, 17, 0.45, 0.5);
  // pool
  const pg = grp(gOut, 3, -0.31, -10.5);
  bx(pg, 9, 0.12, 5.4, 0xe0d8c8, 0, 0, 0);
  bx(pg, 7, 0.14, 3.6, 0x1c9ad6, 0, 0.0, 0, { roughness: 0.05, metalness: 0.2, emissive: 0x0a5a8a, emissiveIntensity: 0.35 });
  for (let i = 0; i < 2; i++) { bx(pg, 0.2, 0.7, 0.9, 0xf5f5f5, -3.7 + i * 0.0, 0, 0); }
  // loungers
  for (let i = 0; i < 2; i++) { const l = grp(pg, -2.2 + i * 1.3, 0.12, 2.35); bx(l, 0.7, 0.12, 1.8, 0xffffff, 0, 0.25, 0); bx(l, 0.7, 0.5, 0.1, 0xffffff, 0, 0.4, 0.8).rotation.x = 0.5; }
  const um = grp(pg, 3.3, 0.12, 2.3); cy(um, 0.03, 2.2, 0x777777, 0, 0, 0, undefined, 8);
  mesh(new THREE.ConeGeometry(1.2, 0.5, 12), M(0xe74c3c), um, 0, 2.4, 0);
  // garden
  tree(gOut, -13, -8, 1.3); tree(gOut, -13, 6, 1.1, 0x3b8a3d); tree(gOut, 13, -4, 1.4); tree(gOut, 13.5, 8, 1.2, 0x2c6e2f); tree(gOut, -11, -12, 1);
  for (let i = 0; i < 9; i++) { mesh(new THREE.IcosahedronGeometry(0.4, 1), M(0x2e7d32), gOut, 0.2 + i * 0.9, 0.0, 5.2 + 0.4 * (i % 2), true); }
  for (let i = 0; i < 12; i++) mesh(new THREE.IcosahedronGeometry(0.14, 0), M([0xff5e8a, 0xffd23f, 0xffffff][i % 3]), gOut, -8.5 + i * 0.5, 0.35, 5.9 + 0.3 * (i % 2), false);
  // garden shed, bbq
  const sh = grp(gOut, -12.5, -0.31, -3);
  bx(sh, 2.6, 2.1, 2.0, 0xb6865a, 0, 0, 0); mesh(new THREE.ConeGeometry(2.1, 0.9, 4), M(0x5a3a28), sh, 0, 2.55, 0).rotation.y = Math.PI / 4;
  bx(sh, 0.9, 1.6, 0.05, 0x6b4a2b, 0.4, 0, 1.03);
  const bb = grp(gOut, 9.5, -0.31, -9); bx(bb, 0.9, 0.8, 0.5, 0x222222, 0, 0, 0, { metalness: 0.5 }); bx(bb, 0.9, 0.15, 0.55, 0x555555, 0, 0.8, 0);
  // mailbox
  bx(gOut, 0.08, 1.0, 0.08, 0x333333, 7.5, -0.31, 15.2); bx(gOut, 0.4, 0.3, 0.3, 0x2c5aa0, 7.5, 0.69, 15.2);
  // AC outdoor units & dish & meter
  bx(gOut, 0.9, 0.7, 0.4, 0xdddddd, 8.4, 0, -1.5); cy(gOut, 0.3, 0.05, 0x888888, 8.4, 0.72, -1.5);
  bx(gOut, 0.9, 0.7, 0.4, 0xdddddd, 8.4, 3.2, -1.5);
  bx(gOut, 0.3, 0.45, 0.15, 0x777777, 8.2, 1.2, 3.8);
  car(gOut, -5.5, -0.25, 9.5, Math.PI / 2 * 3, 0x2f6fd0);
}

/* ---------- sky, sun, lighting ---------- */
const hemi = new THREE.HemisphereLight(0xbfdcff, 0x5b7a45, 0.9); scene.add(hemi);
const amb = new THREE.AmbientLight(0xffffff, 0.45); scene.add(amb);
const sun = new THREE.DirectionalLight(0xfff2d9, 2.6);
sun.position.set(25, 35, 20); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 120 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
scene.add(sun);
const stars = (() => {
  const pts = []; for (let i = 0; i < 700; i++) { const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2 + 0.1, r = 180; pts.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }));
  scene.add(p); return p;
})();
const moon = mesh(new THREE.SphereGeometry(4, 16, 12), new THREE.MeshBasicMaterial({ color: 0xf4f1de, fog: false, transparent: true, opacity: 0 }), scene, -80, 90, -100, false);

let night = false, lightsOn = false, dayT = 0; // dayT 0=day, 1=night (animated)
const skyDay = new THREE.Color(0x9fd0ff), skyNight = new THREE.Color(0x070b1c);
const fogDay = new THREE.Color(0xbfdcff), fogNight = new THREE.Color(0x0a1028);
scene.background = skyDay.clone();
function applyLighting() {
  const t = dayT;
  scene.background.copy(skyDay).lerp(skyNight, t);
  scene.fog.color.copy(fogDay).lerp(fogNight, t);
  sun.intensity = 2.6 * (1 - t) + 0.35 * t;
  sun.color.set(0xfff2d9).lerp(new THREE.Color(0x8fa6ff), t);
  hemi.intensity = 0.9 * (1 - t) + 0.22 * t; amb.intensity = 0.45 * (1 - t) + 0.12 * t;
  renderer.toneMappingExposure = 1.0 + 0.15 * t;
  stars.material.opacity = t; moon.material.opacity = t;
  const L = lightsOn ? 1 : 0;
  lamps.forEach(l => l.intensity = l.userData.i * L);
  emissives.forEach(e => e.material.emissiveIntensity = 2.5 * L);
  glassMat.emissiveIntensity = lightsOn ? 0.55 * t + 0.1 : 0;
}
applyLighting();

/* ---------- rooms ---------- */
const rooms = [
  { n: 'Living room', f: 'G', c: [0, 0, 2.5], d: '3 seater sofa, TV, fireplace, bookshelf', },
  { n: 'Kitchen', f: 'G', c: [0, 0, -2.5], d: 'Island, hob + hood, fridge, sink, cabinets' },
  { n: 'Dining room', f: 'G', c: [5.5, 0, -2.4], d: 'Six seat table, garden slider door' },
  { n: 'Entry hall + stairs', f: 'G', c: [5.0, 0, 2.5], d: 'Front door, shoe storage, mirror, staircase' },
  { n: 'Guest bathroom', f: 'G', c: [3.9, 0, 1.1], d: 'Toilet, vanity, shower' },
  { n: 'Garage + laundry', f: 'G', c: [-5.5, 0, 0], d: 'Car, EV charger, washer, dryer, water heater, workbench' },
  { n: 'Master bedroom', f: 'U', c: [-4.2, 3.2, 2.8], d: 'King bed, wardrobe, TV, balcony access' },
  { n: 'Ensuite bathroom', f: 'U', c: [-6.5, 3.2, 1.2], d: 'Bathtub, shower, toilet, vanity' },
  { n: 'Bedroom 2', f: 'U', c: [1.3, 3.2, 2.6], d: 'Bed, wardrobe, desk' },
  { n: 'Bedroom 3', f: 'U', c: [-5.2, 3.2, -3.3], d: 'Bed, wardrobe, desk' },
  { n: 'Study', f: 'U', c: [0, 3.2, -3.3], d: 'Desk, monitor, bookshelf' },
  { n: 'Home gym', f: 'U', c: [5.2, 3.2, -3.3], d: 'Bench, dumbbells, mirror, yoga mat' },
  { n: 'Family bathroom', f: 'U', c: [5.0, 3.2, 2.5], d: 'Bathtub, toilet, vanity' },
  { n: 'Balcony', f: 'U', c: [-4.3, 3.2, 6.0], d: 'Seating and plants, over the front garden' },
  { n: 'Pool + garden', f: 'O', c: [3, 0, -10.5], d: 'Swimming pool, loungers, trees, BBQ, shed' },
  { n: 'Roof + solar', f: 'R', c: [0, 6.2, 2.5], d: '10 solar panels, chimney, pitched roof' },
  { n: 'Driveway', f: 'O', c: [-5.5, 0, 10], d: 'Two cars, mailbox, street' }
];
const features = ['2 floors, 3 bedrooms, 3 bathrooms', 'Open plan living and kitchen', 'Study and home gym', 'Garage with EV charger', 'Laundry', 'Fireplace', 'Balcony', 'Swimming pool and garden', 'Rooftop solar panels', 'Outdoor AC units', 'Click a door to open it'];
const roomList = document.getElementById('roomList');
let lastFloor = '';
const nameF = { G: 'Ground floor', U: 'First floor', O: 'Outside', R: 'Outside' };
rooms.forEach(r => {
  const key = nameF[r.f];
  if (key !== lastFloor) { const h = document.createElement('div'); h.className = 'floor'; h.textContent = key; roomList.appendChild(h); lastFloor = key; }
  const b = document.createElement('button'); b.textContent = r.n; b.onclick = () => { stopTour(); goRoom(r); }; roomList.appendChild(b);
});
document.getElementById('features').innerHTML = features.map(f => `<li>${f}</li>`).join('');
const label = document.getElementById('label');
let labelTimer;
function showLabel(t) { label.innerHTML = t; label.classList.add('show'); clearTimeout(labelTimer); labelTimer = setTimeout(() => label.classList.remove('show'), 4500); }

/* ---------- cutaway ---------- */
const cutSel = document.getElementById('cut');
function setCut(v) {
  cutSel.value = v;
  gRoof.visible = v === 'full';
  gUpper.visible = v !== 'ground';
  // ceiling slab sits in gUpper; when roof removed the ceiling hides interiors from above, so hide it by name
  ceilingVisible(v === 'full');
}
function ceilingVisible(v) { gUpper.children.forEach(c => { if (c.userData.ceiling) c.visible = v; }); }
gUpper.children.forEach(c => { if (c.geometry && c.geometry.parameters && c.geometry.parameters.width === 16.2) c.userData.ceiling = true; });
cutSel.onchange = () => { setCut(cutSel.value); };

/* ---------- camera fly ---------- */
let fly = null;
function flyTo(pos, target, dur = 1.6, after) {
  fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: new THREE.Vector3(...pos), t1: new THREE.Vector3(...target), s: performance.now(), d: dur * 1000, after };
}
function goRoom(r) {
  if (mode === 'walk') exitWalk();
  controls.autoRotate = false;
  setCut(r.f === 'G' ? 'ground' : r.f === 'U' ? 'roof' : 'full');
  const [x, y, z] = r.c;
  if (r.f === 'O') flyTo([x + 9, 8, z + 14], [x, 0.5, z]);
  else if (r.f === 'R') flyTo([x + 8, 14, z + 16], [x, 6.5, z]);
  else flyTo([x + 1, y + 8.5, z + 10], [x, y + 0.3, z]);
  showLabel(`<b>${r.n}</b><br><small>${r.d}</small>`);
}

/* ---------- tour ---------- */
let tourIdx = -1, tourTimer = null;
const btnTour = document.getElementById('btnTour');
function stopTour() { clearTimeout(tourTimer); tourIdx = -1; btnTour.classList.remove('on'); }
function tourStep() {
  if (tourIdx < 0) return;
  goRoom(rooms[tourIdx % rooms.length]); tourIdx++;
  tourTimer = setTimeout(tourStep, 4200);
}
btnTour.onclick = () => { if (tourIdx >= 0) { stopTour(); return; } if (mode === 'walk') exitWalk(); btnTour.classList.add('on'); tourIdx = 0; tourStep(); };

/* ---------- toggles ---------- */
const bDay = document.getElementById('btnDay'), bNight = document.getElementById('btnNight'), bLights = document.getElementById('btnLights');
let targetT = 0;
function setNight(n) { night = n; targetT = n ? 1 : 0; bDay.classList.toggle('on', !n); bNight.classList.toggle('on', n); lightsOn = n; bLights.classList.toggle('on', lightsOn); applyLighting(); }
bDay.onclick = () => setNight(false); bNight.onclick = () => setNight(true);
bLights.onclick = () => { lightsOn = !lightsOn; bLights.classList.toggle('on', lightsOn); applyLighting(); };

/* ---------- doors: click ---------- */
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
let downAt = null;
canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY, performance.now()]; if (e.pointerType) { controls.autoRotate = false; } });
canvas.addEventListener('pointerup', e => {
  if (!downAt || mode === 'walk') return;
  if (Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5 || performance.now() - downAt[2] > 400) return;
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hits = ray.intersectObjects([gGround, gUpper], true);
  for (const h of hits) { if (h.object.userData.door) { const d = h.object.userData.door; d.open = !d.open; showLabel(d.type === 'garage' ? (d.open ? 'Garage door open' : 'Garage door closed') : (d.open ? 'Door open' : 'Door closed')); break; } if (h.object.visible && !h.object.material.transparent) break; }
});
function updateDoors(dt, auto) {
  for (const d of doors) {
    if (auto) { const dist = d.world.distanceTo(camera.position); const near = Math.abs(d.world.y + 1.6 - camera.position.y) < 2.2 && Math.hypot(d.world.x - camera.position.x, d.world.z - camera.position.z) < 1.8; d.open = near; }
    const target = d.open ? 1 : 0;
    d.ang += (target - d.ang) * Math.min(1, dt * 5);
    if (d.type === 'door') d.pivot.rotation.y = d.ang * d.dir * 1.55;
    else d.pivot.position.y = d.ang * (d.top - 0.1);
  }
}

/* ---------- walk mode ---------- */
let mode = 'orbit';
const btnWalk = document.getElementById('btnWalk');
const walk = { x: 4.6, z: 8, y: 0, yaw: 0, pitch: 0, lv: 0 };
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'Escape' && mode === 'walk') exitWalk(); });
addEventListener('keyup', e => keys[e.code] = false);
let look = null;
canvas.addEventListener('pointerdown', e => { if (mode === 'walk') look = { x: e.clientX, y: e.clientY }; });
addEventListener('pointerup', () => look = null);
addEventListener('pointermove', e => { if (mode === 'walk' && look) { walk.yaw -= (e.clientX - look.x) * 0.005; walk.pitch = Math.max(-1.2, Math.min(1.2, walk.pitch - (e.clientY - look.y) * 0.004)); look = { x: e.clientX, y: e.clientY }; } });
const pad = document.createElement('div');
pad.style.cssText = 'position:fixed;right:14px;bottom:50px;display:none;grid-template-columns:repeat(3,48px);gap:4px;z-index:5';
[['', ''], ['▲', 'KeyW'], ['', ''], ['◀', 'KeyA'], ['▼', 'KeyS'], ['▶', 'KeyD']].forEach(([t, k]) => { const b = document.createElement('button'); b.textContent = t; b.style.visibility = t ? 'visible' : 'hidden'; b.style.height = '44px'; const on = e => { e.preventDefault(); keys[k] = true; }, off = () => keys[k] = false; b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); pad.appendChild(b); });
document.body.appendChild(pad);
function enterWalk() {
  stopTour(); mode = 'walk'; controls.enabled = false; controls.autoRotate = false; setCut('full');
  Object.assign(walk, { x: 4.6, z: 9, y: 0, yaw: 0, pitch: 0, lv: 0 });
  btnWalk.classList.add('on'); btnWalk.textContent = 'Exit walk'; lightsOn = true; bLights.classList.add('on'); applyLighting(); pad.style.display = 'grid';
  document.getElementById('hint').textContent = 'WASD or arrow keys to move (or the on-screen pad), drag to look. Doors open as you approach. Esc to exit.';
  showLabel('<b>Walk mode</b><br><small>Go in through the front door, then take the stairs up</small>');
}
function exitWalk() {
  mode = 'orbit'; controls.enabled = true; btnWalk.classList.remove('on'); btnWalk.textContent = 'Walk inside'; pad.style.display = 'none';
  document.getElementById('hint').textContent = 'Drag to orbit, scroll to zoom, right-drag to pan. Click a room to fly there. Click a door to open it.';
  camera.position.set(24, 15, 30); controls.target.set(0, 2.5, 0); camera.up.set(0, 1, 0);
}
btnWalk.onclick = () => mode === 'walk' ? exitWalk() : enterWalk();
function walkStep(dt) {
  const sp = 3.0 * dt, rot = 1.8 * dt;
  if (keys.ArrowLeft) walk.yaw += rot; if (keys.ArrowRight) walk.yaw -= rot;
  let fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  let str = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  if (keys.KeyD && pad.style.display === 'grid' && false) str = 0;
  const fx = -Math.sin(walk.yaw), fz = -Math.cos(walk.yaw);
  let nx = walk.x + (fx * fwd + -fz * str) * sp, nz = walk.z + (fz * fwd + fx * str) * sp;
  const R = 0.28, lv = walk.y > 1.7 ? 1 : 0;
  for (let it = 0; it < 2; it++) for (const c of colliders) {
    if (c.lv !== lv) continue;
    const cx = Math.max(c.x0, Math.min(nx, c.x1)), cz = Math.max(c.z0, Math.min(nz, c.z1));
    const dx = nx - cx, dz = nz - cz, d2 = dx * dx + dz * dz;
    if (d2 < R * R) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2); nx = cx + dx / d * R; nz = cz + dz / d * R; }
      else { const l = Math.min(nx - c.x0, c.x1 - nx), m = Math.min(nz - c.z0, c.z1 - nz); if (l < m) nx = nx - c.x0 < c.x1 - nx ? c.x0 - R : c.x1 + R; else nz = nz - c.z0 < c.z1 - nz ? c.z0 - R : c.z1 + R; }
    }
  }
  nx = Math.max(-16.5, Math.min(16.5, nx)); nz = Math.max(-14.5, Math.min(17, nz));
  walk.x = nx; walk.z = nz;
  // height
  let gy = walk.y > 1.7 || (walk.y > 0.05 && walk.y < 3.15) ? walk.y : (walk.y > 1.7 ? 3.2 : 0);
  const onStairs = nx > 6.45 && nx < 7.95 && nz > 0.1 && nz < 4.9;
  if (onStairs) gy = Math.min(3.2, Math.max(0, (4.9 - nz) * (0.2 / 0.3)));
  else gy = walk.y > 1.6 ? 3.2 : 0;
  walk.y += (gy - walk.y) * Math.min(1, dt * 14);
  // porch step
  camera.position.set(walk.x, walk.y + 1.6, walk.z);
  camera.rotation.order = 'YXZ'; camera.rotation.set(walk.pitch, walk.yaw, 0);
  const rm = rooms.filter(r => r.f === (walk.y > 1.7 ? 'U' : 'G')).sort((a, b) => Math.hypot(a.c[0] - walk.x, a.c[2] - walk.z) - Math.hypot(b.c[0] - walk.x, b.c[2] - walk.z))[0];
  if (rm && Math.hypot(rm.c[0] - walk.x, rm.c[2] - walk.z) < 3 && walk.x < 8 && walk.x > -8 && walk.z < 5 && walk.z > -5 && rm.n !== walk.last) { walk.last = rm.n; showLabel(`<b>${rm.n}</b><br><small>${rm.d}</small>`); }
}

/* ---------- loop ---------- */
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (Math.abs(dayT - targetT) > 0.002) { dayT += (targetT - dayT) * Math.min(1, dt * 3); applyLighting(); }
  if (fly) {
    const k = Math.min(1, (now - fly.s) / fly.d), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.t0, fly.t1, e);
    if (k >= 1) fly = null;
  }
  if (mode === 'walk') { walkStep(dt); updateDoors(dt, true); }
  else { controls.update(); updateDoors(dt, false); }
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
setCut('full');
setNight(false);
requestAnimationFrame(loop);
const ld = document.getElementById('loading'); ld.style.opacity = 0; setTimeout(() => ld.remove(), 600);
const qp = new URLSearchParams(location.search);
if (qp.get('night')) setNight(true);
if (qp.get('room') != null) { const r = rooms[+qp.get('room')]; goRoom(r); fly.d = 1; }
if (qp.get('walk')) { enterWalk(); walk.x = +qp.get('x'); walk.z = +qp.get('z'); walk.y = +(qp.get('y') || 0); walk.yaw = +(qp.get('yaw') || Math.PI); }
window.__home = { setNight, setCut, goRoom, rooms, enterWalk, walk, camera, controls, setLights: v => { lightsOn = v; applyLighting(); } };
