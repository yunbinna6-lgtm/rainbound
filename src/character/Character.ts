// The player character: a skinned humanoid (public/models/hero.glb) driven by two layers —
//   1. clips for life on the ground (idle, walk, run, jump, fall, land), from the model file;
//   2. procedural poses for everything the game invents (flight, hover, sitting, lying on the back), written as
//      directions of the limbs in the body's own frame, so they read the same on any humanoid rig.
// The body's attitude in the air (lean, bank) is applied to a pivot at the hips, not to the bones.
//
// Another character model only needs a GLB with a humanoid skeleton and a RigMap naming its bones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RIG_GAME_ENGINE, type RigMap } from './rig';
import { POSES, NO_PARAMS, type PoseName, type PoseDef, type PoseParams } from './poses';
import { lampUniforms } from '../city/plateau/world/lamplight.js';

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

interface BoneInfo {
  bone: THREE.Bone;
  name: string;
  parent: BoneInfo | null;
  restLocal: THREE.Quaternion;
  restWorld: THREE.Quaternion; // in model space
  restDir: THREE.Vector3;      // model space direction to the main child (for aiming)
  pose: THREE.Quaternion;       // scratch: the procedural pose's local rotation
  poseWorld: THREE.Quaternion;
}

export type ClipName = 'idle' | 'idle_breathe' | 'walk' | 'run' | 'jump' | 'fall' | 'land';

export class Character {
  /** placed at the feet, yawed to the facing direction */
  readonly root = new THREE.Group();
  /** at the hips: lean and bank turn about this point */
  readonly pivot = new THREE.Group();
  private mixer!: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private bones: BoneInfo[] = [];
  private byRole = new Map<string, BoneInfo>();
  private poseWeights: Record<PoseName, number> = { fly: 0, hover: 0, sit: 0, lie: 0, glide: 0, crouch: 0, flare: 0 };
  /** the flight as the pose reads it, eased (see setPoseParams) */
  private params: PoseParams = { ...NO_PARAMS };
  private paramTarget: PoseParams = { ...NO_PARAMS };
  private poseTarget: Partial<Record<PoseName, number>> = {};
  private clipWeights: Record<string, number> = {};
  private time = 0;
  private hipHeight = 0.95;
  height = 1.75;
  /** materials that flutter in the wind (hair, hoodie) */
  private flutter = { wind: { value: new THREE.Vector3() }, time: { value: 0 }, wet: { value: 0 } };
  private clothMaterials: THREE.MeshStandardMaterial[] = [];

  constructor(private rig: RigMap = RIG_GAME_ENGINE) {
    this.root.add(this.pivot);
  }

  async load(url: string, envMap: THREE.Texture | null = null) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const model = gltf.scene;
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false; // (skinned bounds are the bind pose's: a flying body leaves them)
      const mat = m.material as THREE.MeshStandardMaterial;
      if (envMap) mat.envMap = envMap;
      const name = (m.name + ' ' + mat.name).toLowerCase();
      if (/skin|body/.test(name)) { mat.roughness = 0.5; }
      if (/hair|hoodie|jeans|cloth/.test(name)) this.prepareCloth(mat, /hair/.test(name) ? 'hair' : /hoodie/.test(name) ? 'hoodie' : 'other');
    });
    // rest pose, in the model's own space
    model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const all = new Map<string, BoneInfo>();
    model.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      const bone = o as THREE.Bone;
      const m = new THREE.Matrix4().multiplyMatrices(inv, bone.matrixWorld);
      const restWorld = new THREE.Quaternion().setFromRotationMatrix(m);
      const info: BoneInfo = { bone, name: bone.name, parent: null, restLocal: bone.quaternion.clone(), restWorld, restDir: new THREE.Vector3(0, 1, 0), pose: new THREE.Quaternion(), poseWorld: new THREE.Quaternion() };
      all.set(bone.name, info);
      this.bones.push(info);
    });
    for (const b of this.bones) {
      const p = b.bone.parent as THREE.Bone;
      b.parent = p?.isBone ? all.get(p.name) ?? null : null;
    }
    // the parent of the topmost bone may be a plain node (the armature): its rotation counts as model space
    const posOf = (b: BoneInfo) => _v.setFromMatrixPosition(new THREE.Matrix4().multiplyMatrices(inv, b.bone.matrixWorld)).clone();
    for (const [role, name] of Object.entries(this.rig.bones)) {
      const b = all.get(name);
      if (b) this.byRole.set(role, b);
    }
    for (const [role, childRole] of Object.entries(this.rig.aim)) {
      const b = this.byRole.get(role), c = this.byRole.get(childRole);
      if (b && c) b.restDir.copy(posOf(c)).sub(posOf(b)).normalize();
    }
    const hips = this.byRole.get('hips');
    if (hips) this.hipHeight = posOf(hips).y;
    const box = new THREE.Box3().setFromObject(model);
    this.height = box.max.y - box.min.y;

    this.pivot.position.y = this.hipHeight;
    model.position.y = -this.hipHeight;
    this.pivot.add(model);

    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      // translation of the hips only (the bob of the walk); other bones keep their rest offsets
      clip.tracks = clip.tracks.filter((t) => !t.name.endsWith('.position') || t.name.startsWith(this.rig.bones.hips + '.'));
      const a = this.mixer.clipAction(clip);
      a.enabled = true; a.setEffectiveWeight(0); a.play();
      this.actions.set(clip.name, a);
      this.clipWeights[clip.name] = 0;
    }
    for (const n of ['jump', 'land']) { const a = this.actions.get(n); if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } }
    this.clipWeights.idle = 1;
  }

  /** Hair and cloth: a few centimetres of movement in the airflow, and darker, glossier when wet. */
  private prepareCloth(mat: THREE.MeshStandardMaterial, kind: 'hair' | 'hoodie' | 'other') {
    this.clothMaterials.push(mat);
    const f = this.flutter;
    const baseRough = mat.roughness;
    mat.onBeforeCompile = (shader) => {
      lampUniforms(shader); // (the city's street-lamp light map: every lit material must be given it)
      shader.uniforms.uWind = f.wind; shader.uniforms.uFlutterTime = f.time; shader.uniforms.uWet = f.wet;
      // how much a vertex may move, from where it sits on the rest-pose body (metres, model space)
      const weight = kind === 'hair'
        ? 'smoothstep(1.62, 1.74, position.y) * 0.025 + smoothstep(0.05, 0.12, -position.z + 0.02) * 0.01'
        : kind === 'hoodie'
          ? '(smoothstep(1.05, 0.9, position.y) * 0.03 + smoothstep(1.4, 1.5, position.y) * smoothstep(0.0, -0.1, position.z) * 0.035 + smoothstep(0.3, 0.5, abs(position.x)) * 0.015)'
          : '0.0';
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uWind;\nuniform float uFlutterTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float w = ${weight};
          float n = sin(uFlutterTime * 13.0 + position.y * 23.0 + position.x * 17.0) * 0.5 + sin(uFlutterTime * 7.3 + position.z * 31.0) * 0.5;
          float s = clamp(length(uWind) / 20.0, 0.0, 1.0);
          transformed += (normalize(uWind + vec3(1e-4)) * (0.6 + 0.4 * n) + vec3(0.0, n, 0.0) * 0.3) * w * s * 1.4;
        }`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uWet;')
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${kind === 'hair' ? '0.3' : '0.55'}, uWet);`)
        .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, ${kind === 'hair' ? '0.75' : '0.68'}, uWet);`);
    };
    mat.customProgramCacheKey = () => 'rb-cloth-' + kind + baseRough;
  }

  /** Blend towards a set of clip weights (they are normalised). */
  setClips(weights: Partial<Record<ClipName, number>>) {
    for (const k of Object.keys(this.clipWeights)) this.clipWeights[k] = 0;
    Object.assign(this.clipWeights, weights);
  }
  playOnce(name: ClipName) { const a = this.actions.get(name); if (a) { a.reset(); a.play(); } }
  setClipSpeed(name: ClipName, speed: number) { const a = this.actions.get(name); if (a) a.timeScale = speed; }

  /** Weights of the procedural poses (0..1 each; the rest of the weight goes to the clips). */
  setPoses(w: Partial<Record<PoseName, number>>) { this.poseTarget = w; }
  /** The flight's state for the poses; eased here, so a sudden input never snaps a limb. */
  setPoseParams(q: Partial<PoseParams>) { Object.assign(this.paramTarget, q); }
  /** How fast each pose weight follows its target (1/s). */
  poseRate = 4.5;

  /**
   * wind: relative air velocity in world space (m/s); wet: 0..1.
   */
  update(dt: number, wind: THREE.Vector3, wet: number) {
    if (!this.mixer) return;
    this.time += dt;
    // clip weights: eased, so the mixer never jumps
    const ease = 1 - Math.exp(-dt * 8);
    let sum = 0;
    for (const v of Object.values(this.clipWeights)) sum += v;
    for (const [name, a] of this.actions) {
      const target = sum > 0 ? (this.clipWeights[name] ?? 0) / sum : 0;
      a.setEffectiveWeight(THREE.MathUtils.lerp(a.getEffectiveWeight(), target, ease));
    }
    this.mixer.update(dt);
    // pose weights
    const pe = 1 - Math.exp(-dt * this.poseRate);
    const pk = 1 - Math.exp(-dt * 3);
    for (const k of Object.keys(this.params) as (keyof PoseParams)[]) this.params[k] = THREE.MathUtils.lerp(this.params[k], this.paramTarget[k], pk);
    let poseSum = 0;
    for (const k of Object.keys(this.poseWeights) as PoseName[]) {
      this.poseWeights[k] = THREE.MathUtils.lerp(this.poseWeights[k], this.poseTarget[k] ?? 0, pe);
      poseSum += this.poseWeights[k];
    }
    if (poseSum > 0.001) this.applyPoses(poseSum);
    // flutter in body space
    _q.copy(this.pivot.getWorldQuaternion(_q2)).invert();
    this.flutter.wind.value.copy(wind).applyQuaternion(_q);
    this.flutter.time.value = this.time;
    this.flutter.wet.value = THREE.MathUtils.lerp(this.flutter.wet.value, wet, 1 - Math.exp(-dt * 0.3));
  }

  /** Builds each pose's local rotations and mixes them over what the clips left. */
  private applyPoses(total: number) {
    const t = this.time;
    // accumulate a weighted blend of the poses for each bone (sequential slerp is enough for a few poses)
    const order = Object.keys(this.poseWeights) as PoseName[];
    const blended = new Map<BoneInfo, { q: THREE.Quaternion; w: number }>();
    for (const name of order) {
      const w = this.poseWeights[name];
      if (w < 0.002) continue;
      this.solvePose(POSES[name], t);
      for (const b of this.bones) {
        const e = blended.get(b);
        if (!e) blended.set(b, { q: b.pose.clone(), w });
        else { e.w += w; e.q.slerp(b.pose, w / e.w); }
      }
    }
    const amount = Math.min(1, total);
    for (const [b, e] of blended) b.bone.quaternion.slerp(e.q, amount);
  }

  /** Writes the pose's local rotation into each bone's `pose`. */
  private solvePose(def: PoseDef, t: number) {
    for (const b of this.bones) { // (parents come before children: the order of traversal)
      const parentWorld = b.parent ? b.parent.poseWorld : null;
      // inherited: the rest local rotation under the posed parent
      if (parentWorld) _q.multiplyQuaternions(parentWorld, b.restLocal); else _q.copy(b.restWorld);
      const role = this.rig.roleOf[b.name];
      const aim = role ? def.aim?.[role] : undefined;
      const rot = role ? def.rotate?.[role] : undefined;
      if (aim) {
        const dir = _v2.set(...(typeof aim === 'function' ? aim(t, this.params) : aim)).normalize();
        // the bone turned in model space so that its rest direction points along `dir`
        _q2.setFromUnitVectors(b.restDir, dir);
        b.poseWorld.multiplyQuaternions(_q2, b.restWorld);
      } else if (rot) {
        const [x, y, z] = typeof rot === 'function' ? rot(t, this.params) : rot;
        _q2.setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
        b.poseWorld.multiplyQuaternions(_q2, _q);
      } else b.poseWorld.copy(_q);
      if (parentWorld) b.pose.copy(parentWorld).invert().multiply(b.poseWorld); else b.pose.copy(b.restLocal).multiply(_q.copy(b.restWorld).invert()).multiply(b.poseWorld);
    }
  }

  /** Where the eyes are, in world space (for the camera's framing). */
  headPosition(out = new THREE.Vector3()) {
    const h = this.byRole.get('head');
    return h ? h.bone.getWorldPosition(out) : this.root.getWorldPosition(out).add(new THREE.Vector3(0, 1.6, 0));
  }
  get hips() { return this.hipHeight; }
  get wetness() { return this.flutter.wet.value; }
}
