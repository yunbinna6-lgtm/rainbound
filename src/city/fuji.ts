// Mount Fuji on the horizon, ~95 km west-south-west of Shinjuku. Drawn at half the distance and half the size
// (the same angle in the view), kept in place round the camera like a distant backdrop, and dropped by the
// curve of the Earth. Procedural: a concave cone with ridges, gullies and a snow cap.
import * as THREE from 'three';

const SUMMIT = { lon: 138.7274, lat: 35.3606, height: 3776 };
const SCALE = 0.5;
const R_EARTH = 6371000;

export function createFuji(proj: { project(lon: number, lat: number): [number, number] }) {
  const [x, z] = proj.project(SUMMIT.lon, SUMMIT.lat);
  const dist = Math.hypot(x, z);
  // profile: the classic concave slope, a crater rim at the top
  const pts: THREE.Vector2[] = [];
  const base = 24000, H = SUMMIT.height + 300; // from a little below sea level, the land around it
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;                    // 0 summit .. 1 foot
    const r = 400 + (base - 400) * t ** 1.9;
    const y = H * (1 - t) ** 1.25;
    pts.push(new THREE.Vector2(r, y));
  }
  pts.unshift(new THREE.Vector2(330, H - 120), new THREE.Vector2(0, H - 220)); // the crater
  pts.reverse();
  const geo = new THREE.LatheGeometry(pts, 160);
  // ridges and gullies, and the snow cap with its fingers down the gullies (early summer: high snow only)
  const pos = geo.attributes.position as THREE.BufferAttribute, colors = new Float32Array(pos.count * 3);
  const rock = new THREE.Color(0.18, 0.17, 0.19), forest = new THREE.Color(0.08, 0.11, 0.08), snow = new THREE.Color(0.92, 0.94, 0.98), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i), a = Math.atan2(pz, px);
    const gully = Math.sin(a * 23) * 0.5 + Math.sin(a * 57 + 1.3) * 0.3 + Math.sin(a * 131) * 0.2;
    const r = Math.hypot(px, pz);
    const k = 1 + gully * 0.025 * Math.min(1, py / 1500);
    pos.setX(i, px * k); pos.setZ(i, pz * k);
    const h = py - 300;
    const snowLine = 3150 - gully * 260;
    if (h > snowLine) c.copy(snow);
    else if (h > 2300) c.copy(rock).lerp(snow, Math.max(0, (h - snowLine + 250) / 250) * 0.6);
    else c.copy(forest).lerp(rock, Math.min(1, Math.max(0, (h - 1200) / 1100)));
    if (r > 15000) c.lerp(new THREE.Color(0.1, 0.12, 0.11), 0.5);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
  mesh.name = 'fuji';
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.userData = { x, z, dist, drop: (dist * dist) / (2 * R_EARTH) + 300, ground: true };
  mesh.matrixAutoUpdate = true;
  return mesh;
}

/** Keeps Fuji at its true bearing and angle from the camera. */
export function placeFuji(mesh: THREE.Object3D, eye: THREE.Vector3) {
  const { x, z, drop } = mesh.userData as { x: number; z: number; drop: number };
  // the real foot, relative to the eye, scaled about the eye
  mesh.position.set(eye.x + (x - eye.x) * SCALE, eye.y + (-drop - eye.y) * SCALE, eye.z + (z - eye.z) * SCALE);
  mesh.scale.setScalar(SCALE);
  mesh.updateMatrix();
  mesh.updateMatrixWorld();
}
