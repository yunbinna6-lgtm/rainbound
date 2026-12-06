// People on the pavements: a few hundred walkers near the player, most of them under umbrellas when it rains
// (clear vinyl, black, navy — the umbrellas of a Tokyo street, seen from above). They walk the city's road graph
// along the pavements, turn at the corners, and are moved round to where the player is when they fall behind.
// Two instanced meshes (people, umbrellas): a handful of draw calls for the whole crowd.
import * as THREE from 'three';
import { lampUniforms } from './plateau/world/lamplight.js';

interface Edge { pts: number[]; half: number; a: number; b: number }
interface Walker { edge: number; t: number; dir: 1 | -1; side: 1 | -1; speed: number; phase: number; umbrella: number; tone: number; offset: number; pos: THREE.Vector3; heading: number }

const MAX = 420;
const RADIUS = 260;
const UMBRELLA_COLOURS = [
  [0.85, 0.88, 0.9, 0.45],   // clear vinyl (the konbini umbrella)
  [0.85, 0.88, 0.9, 0.45],
  [0.85, 0.88, 0.9, 0.45],
  [0.06, 0.06, 0.07, 1],     // black
  [0.06, 0.06, 0.07, 1],
  [0.08, 0.1, 0.18, 1],      // navy
  [0.32, 0.06, 0.07, 1],     // deep red
  [0.25, 0.27, 0.25, 1],     // grey-green
  [0.55, 0.5, 0.42, 1],      // beige
];
const CLOTHES = [[0.05, 0.05, 0.06], [0.12, 0.13, 0.16], [0.28, 0.27, 0.25], [0.5, 0.48, 0.44], [0.16, 0.2, 0.28], [0.35, 0.3, 0.24], [0.62, 0.6, 0.56]];

function personGeometry() {
  // a simple standing figure: legs, coat, shoulders, head — lathed for soft silhouettes, about 1.68 m
  const coat = new THREE.LatheGeometry([
    [0.0, 0.0], [0.11, 0.0], [0.12, 0.45], [0.15, 0.8], [0.19, 1.05], [0.2, 1.32], [0.17, 1.42], [0.07, 1.46], [0.0, 1.46],
  ].map(([r, y]) => new THREE.Vector2(r, y)), 10);
  coat.scale(1, 1, 0.62);
  const head = new THREE.SphereGeometry(0.105, 10, 8).translate(0, 1.57, 0);
  const g = mergeGeometries([coat, head]);
  // vertex colour: 1 for clothes, 0 for skin/hair (the head)
  const pos = g.attributes.position, part = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) part[i] = pos.getY(i) < 1.47 ? 1 : 0;
  g.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  return g;
}
function umbrellaGeometry() {
  // a dome of eight panels with a handle, open at 1.85 m
  const canopy = new THREE.LatheGeometry([[0.0, 0.3], [0.2, 0.27], [0.4, 0.19], [0.52, 0.11], [0.56, 0.05]].map(([r, y]) => new THREE.Vector2(r, y)), 8);
  canopy.translate(0, 1.62, 0);
  const shaft = new THREE.CylinderGeometry(0.008, 0.008, 0.75, 4).translate(0, 1.55, 0);
  return mergeGeometries([canopy, shaft]);
}
function mergeGeometries(list: THREE.BufferGeometry[]) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    g.computeVertexNormals();
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

export class Pedestrians {
  readonly group = new THREE.Group();
  private edges: Edge[] = [];
  private byNode = new Map<number, number[]>();
  private walkers: Walker[] = [];
  private people: THREE.InstancedMesh;
  private umbrellas: THREE.InstancedMesh;
  private time = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3(1, 1, 1);
  private walkUniform = { value: 0 };
  /** how many people (0..1 of MAX), set by quality */
  density = 1;

  constructor(roads: { nodes: number[][]; edges: { a: number; b: number; highway: string; lanes: number; pts: number[]; tunnel?: number; bridge?: number; layer?: number; flyover?: number }[] }) {
    const LANE = 3.25;
    for (const e of roads.edges) {
      if (e.tunnel || e.flyover || (e.layer ?? 0) > 0 || /motorway|trunk_link|motorway_link/.test(e.highway)) continue;
      const half = Math.max(1, e.lanes || 1) * LANE * 0.5 + 2.1;
      const i = this.edges.push({ pts: e.pts, half, a: e.a, b: e.b }) - 1;
      for (const n of [e.a, e.b]) { let l = this.byNode.get(n); if (!l) this.byNode.set(n, (l = [])); l.push(i); }
    }
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    const wu = this.walkUniform;
    bodyMat.onBeforeCompile = (shader) => {
      lampUniforms(shader);
      shader.uniforms.uWalk = wu;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPart;\nattribute float aPhase;\nuniform float uWalk;\nvarying float vPart;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vPart = aPart;
          // a walk: the lower body swings, the whole figure bobs a little
          float ph = uWalk * 6.0 + aPhase * 6.2832;
          float legs = 1.0 - smoothstep(0.35, 0.8, position.y);
          transformed.z += sin(ph) * 0.09 * legs * sign(position.x + 1e-4);
          transformed.y += abs(sin(ph)) * 0.025;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vPart;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(vec3(0.13, 0.09, 0.07), diffuseColor.rgb, vPart);');
    };
    bodyMat.customProgramCacheKey = () => 'rb-people';
    const geo = personGeometry();
    const phase = new Float32Array(MAX);
    for (let i = 0; i < MAX; i++) phase[i] = Math.random();
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    this.people = new THREE.InstancedMesh(geo, bodyMat, MAX);
    const umbMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    umbMat.onBeforeCompile = (shader) => lampUniforms(shader);
    this.umbrellas = new THREE.InstancedMesh(umbrellaGeometry(), umbMat, MAX);
    this.umbrellas.renderOrder = 3;
    for (const m of [this.people, this.umbrellas]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
    this.people.castShadow = true;
    this.umbrellas.castShadow = false;
    this.group.add(this.people, this.umbrellas);
    this.group.name = 'pedestrians';
  }

  private placeOn(w: Walker, edge: number, t: number) {
    w.edge = edge; w.t = t;
  }

  /** where a walker stands, and which way it faces */
  private locate(w: Walker) {
    const pts = this.edges[w.edge].pts, n = pts.length / 3 - 1;
    const f = THREE.MathUtils.clamp(w.t, 0, 0.9999) * n, i = Math.floor(f), k = f - i;
    const ax = pts[i * 3], ay = pts[i * 3 + 1], az = pts[i * 3 + 2], bx = pts[i * 3 + 3], by = pts[i * 3 + 4], bz = pts[i * 3 + 5];
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
    const px = -dz / l, pz = dx / l, off = (this.edges[w.edge].half + w.offset) * w.side;
    w.pos.set(ax + dx * k + px * off, ay + (by - ay) * k + 0.15, az + dz * k + pz * off);
    w.heading = Math.atan2(dx * w.dir, dz * w.dir);
  }

  private edgeLength(e: number) {
    const p = this.edges[e].pts;
    let L = 0;
    for (let i = 0; i + 5 < p.length; i += 3) L += Math.hypot(p[i + 3] - p[i], p[i + 5] - p[i + 2]);
    return Math.max(L, 1);
  }

  private spawn(w: Walker | null, focus: THREE.Vector3): Walker {
    // a random edge with a point within the radius
    for (let tries = 0; tries < 40; tries++) {
      const e = Math.floor(Math.random() * this.edges.length), p = this.edges[e].pts, j = Math.floor(Math.random() * (p.length / 3)) * 3;
      if (Math.hypot(p[j] - focus.x, p[j + 2] - focus.z) > RADIUS) continue;
      const out = w ?? ({ pos: new THREE.Vector3() } as Walker);
      out.dir = Math.random() < 0.5 ? 1 : -1; out.side = Math.random() < 0.5 ? 1 : -1;
      out.speed = 1.05 + Math.random() * 0.45; out.phase = Math.random();
      out.umbrella = Math.floor(Math.random() * UMBRELLA_COLOURS.length); out.tone = Math.floor(Math.random() * CLOTHES.length);
      out.offset = (Math.random() - 0.5) * 1.6;
      this.placeOn(out, e, j / Math.max(3, p.length - 3));
      return out;
    }
    const out = w ?? ({ pos: new THREE.Vector3() } as Walker);
    Object.assign(out, { edge: 0, t: 0, dir: 1, side: 1, speed: 1.2, phase: 0, umbrella: 0, tone: 0, offset: 0 });
    return out;
  }

  /** rain 0..1 opens the umbrellas; night 0..1 thins the crowd */
  update(dt: number, focus: THREE.Vector3, rain: number, night: number) {
    if (!this.edges.length) return;
    this.time += dt;
    this.walkUniform.value = this.time;
    const want = Math.round(MAX * this.density * (1 - 0.45 * night));
    while (this.walkers.length < want) this.walkers.push(this.spawn(null, focus));
    if (this.walkers.length > want) this.walkers.length = want;
    const col = new THREE.Color(), open = rain > 0.08;
    for (let i = 0; i < this.walkers.length; i++) {
      const w = this.walkers[i];
      w.t += (w.dir * w.speed * dt) / this.edgeLength(w.edge);
      if (w.t > 1 || w.t < 0) {
        // at the corner: onto another street that meets here, or back the other way
        const node = w.t > 1 ? this.edges[w.edge].b : this.edges[w.edge].a;
        const next = (this.byNode.get(node) ?? []).filter((e) => e !== w.edge);
        if (next.length && Math.random() < 0.85) {
          const e = next[Math.floor(Math.random() * next.length)];
          w.dir = this.edges[e].a === node ? 1 : -1;
          this.placeOn(w, e, w.dir === 1 ? 0 : 1);
        } else { w.dir = (w.dir * -1) as 1 | -1; w.t = THREE.MathUtils.clamp(w.t, 0, 1); }
      }
      this.locate(w);
      if (Math.hypot(w.pos.x - focus.x, w.pos.z - focus.z) > RADIUS + 60) { this.spawn(w, focus); this.locate(w); }
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, w.heading);
      this.m.compose(w.pos, this.q, this.s);
      this.people.setMatrixAt(i, this.m);
      const c = CLOTHES[w.tone];
      this.people.setColorAt(i, col.setRGB(c[0], c[1], c[2]));
      // an umbrella held a little forward and tilted into the walk; folded away when it does not rain
      const has = open && (w.umbrella + i) % 11 !== 0;
      this.m.compose(w.pos, this.q, has ? this.s : _zero);
      this.umbrellas.setMatrixAt(i, this.m);
      const u = UMBRELLA_COLOURS[w.umbrella];
      this.umbrellas.setColorAt(i, col.setRGB(u[0], u[1], u[2]));
    }
    this.people.count = this.umbrellas.count = this.walkers.length;
    this.people.instanceMatrix.needsUpdate = this.umbrellas.instanceMatrix.needsUpdate = true;
    if (this.people.instanceColor) this.people.instanceColor.needsUpdate = true;
    if (this.umbrellas.instanceColor) this.umbrellas.instanceColor.needsUpdate = true;
    (this.umbrellas.material as THREE.MeshStandardMaterial).opacity = 0.82;
  }
}
const _zero = new THREE.Vector3(0.0001, 0.0001, 0.0001);
