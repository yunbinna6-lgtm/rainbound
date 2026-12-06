// The player character: a skinned humanoid (public/models/hero.glb) driven by two layers —
//   1. clips for life on the ground (idle, walk, run, jump, fall, land), from the model file;
//   2. procedural poses for everything the game invents (flight, hover, sitting, lying on the back), written as
//      directions of the limbs in the body's own frame, so they read the same on any humanoid rig.
// The body's attitude in the air (lean, bank) is applied to a pivot at the hips, not to the bones.
//
// Another character model only needs a GLB with a humanoid skeleton and a RigMap naming its bones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CharacterProfile } from './profiles';
import type { RigMap } from './rig';
import { MAKEHUMAN } from './profiles';
import { POSES, NO_PARAMS, type PoseName, type PoseDef, type PoseParams } from './poses';
import { lampUniforms } from '../city/plateau/world/lamplight.js';
import { FOREGROUND_LAYER } from './ForegroundPass';

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m4 = new THREE.Matrix4();

interface BoneInfo {
  bone: THREE.Bone;
  name: string;
  parent: BoneInfo | null;
  restLocal: THREE.Quaternion;
  restWorld: THREE.Quaternion; // in model space
  restDir: THREE.Vector3;      // model space direction to the main child (for aiming)
  pose: THREE.Quaternion;       // scratch: the procedural pose's local rotation
  poseWorld: THREE.Quaternion;
  /** scratch: world rotation while retargeting */
  curWorld: THREE.Quaternion;
}


export class Character {
  /** placed at the feet, yawed to the facing direction */
  readonly root = new THREE.Group();
  /** at the hips: lean and bank turn about this point */
  readonly pivot = new THREE.Group();
  private mixer!: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private bones: BoneInfo[] = [];
  private modelRoot!: THREE.Object3D;
  private byRole = new Map<string, BoneInfo>();
  private poseWeights: Record<PoseName, number> = { fly: 0, hover: 0, sit: 0, sitLegs: 0, lie: 0, glide: 0, crouch: 0, flare: 0 };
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

  constructor(readonly profile: CharacterProfile = MAKEHUMAN) {
    this.root.add(this.pivot);
  }

  private get rig() { return this.profile.rig; }

  async load(url = this.profile.url, envMap: THREE.Texture | null = null) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const model = gltf.scene;
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.layers.enable(FOREGROUND_LAYER);
      m.receiveShadow = true;
      m.frustumCulled = false; // (skinned bounds are the bind pose's: a flying body leaves them)
      const mat = m.material as THREE.MeshStandardMaterial;
      if (envMap) mat.envMap = envMap;
      const name = (m.name + ' ' + mat.name).toLowerCase();
      if (/skin|body/.test(name)) { mat.roughness = 0.5; }
      if (/ch20/.test(name)) this.prepareCloth(mat, 'suit');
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
      const info: BoneInfo = { bone, name: bone.name, parent: null, restLocal: bone.quaternion.clone(), restWorld, restDir: new THREE.Vector3(0, 1, 0), pose: new THREE.Quaternion(), poseWorld: new THREE.Quaternion(), curWorld: new THREE.Quaternion() };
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
    this.modelRoot = model;
    model.updateMatrixWorld(true);

    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      // translation of the hips only (the bob of the walk); other bones keep their rest offsets
      clip.tracks = clip.tracks.filter((t) => !t.name.endsWith('.position') || t.name.startsWith(this.rig.bones.hips + '.'));
      const a = this.mixer.clipAction(clip);
      a.enabled = true; a.setEffectiveWeight(0); a.play();
      this.actions.set(clip.name, a);
      this.clipWeights[clip.name] = 0;
    }
    for (const n of ['jump', 'land', 'sit_down', 'stand_up']) { const a = this.actions.get(n); if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } }
    this.clipWeights.idle = 1;
  }

  // ---------------------------------------------------------------- retargeting
  // Animations made for another skeleton (Mixamo's) drive this one. The source skeleton is animated, unseen; each
  // frame its bones' rotations are carried over by role. Rest poses differ (Mixamo stands in a T, MakeHuman in
  // an A), so each limb's rest is first turned to lie the way the source's does, then the source's motion is
  // applied: tgt = src · srcRest⁻¹ · align · tgtRest. The hips' motion is scaled by the ratio of hip heights.
  private retarget: {
    src: THREE.Object3D; srcInv: THREE.Matrix4;
    byRole: Map<string, { bone: THREE.Object3D; restWorld: THREE.Quaternion }>;
    align: Map<string, THREE.Quaternion>;
    hipsSrc: THREE.Object3D; hipsSrcRest: THREE.Vector3; hipsTgtRest: THREE.Vector3; scale: number; hipsParentInv: THREE.Matrix4;
  } | null = null;

  /** Use the clips of another file (and skeleton), e.g. models/anim-mixamo.glb with a Mixamo rig map. */
  async useAnimations(url: string, srcRig: RigMap) {
    const gltf = await new GLTFLoader().loadAsync(url);
    this.modelRoot.updateMatrixWorld(true);
    const src = gltf.scene;
    src.updateMatrixWorld(true);
    const srcInv = new THREE.Matrix4().copy(src.matrixWorld).invert(), m = new THREE.Matrix4();
    const byRole = new Map<string, { bone: THREE.Object3D; restWorld: THREE.Quaternion }>(), posOf = new Map<string, THREE.Vector3>();
    for (const [role, name] of Object.entries(srcRig.bones)) {
      const bone = src.getObjectByName(name);
      if (!bone) continue;
      m.multiplyMatrices(srcInv, bone.matrixWorld);
      byRole.set(role, { bone, restWorld: new THREE.Quaternion().setFromRotationMatrix(m) });
      posOf.set(role, new THREE.Vector3().setFromMatrixPosition(m));
    }
    // align each target limb's rest with the source's rest direction
    const align = new Map<string, THREE.Quaternion>();
    for (const [role, child] of Object.entries(this.rig.aim)) {
      const t = this.byRole.get(role), a = posOf.get(role), b = posOf.get(child);
      if (!t || !a || !b) continue;
      const srcDir = b.clone().sub(a).normalize();
      align.set(role, new THREE.Quaternion().setFromUnitVectors(t.restDir, srcDir));
    }
    const hipsSrc = byRole.get('hips')!.bone, hipsT = this.byRole.get('hips')!;
    const tgtInv = new THREE.Matrix4().copy(this.modelRoot.matrixWorld).invert();
    const hipsTgtRest = new THREE.Vector3().setFromMatrixPosition(m.multiplyMatrices(tgtInv, hipsT.bone.matrixWorld));
    const hipsParentInv = new THREE.Matrix4().multiplyMatrices(tgtInv, hipsT.bone.parent!.matrixWorld).invert();
    const hipsSrcRest = posOf.get('hips')!;
    this.retarget = { src, srcInv, byRole, align, hipsSrc, hipsSrcRest, hipsTgtRest, scale: hipsTgtRest.y / Math.max(hipsSrcRest.y, 1e-3), hipsParentInv };
    // the clips now play on the source skeleton
    this.mixer = new THREE.AnimationMixer(src);
    this.actions.clear();
    for (const k of Object.keys(this.clipWeights)) delete this.clipWeights[k];
    for (const clip of gltf.animations) {
      clip.tracks = clip.tracks.filter((t) => !t.name.endsWith('.position') || t.name.startsWith(srcRig.bones.hips + '.'));
      const a = this.mixer.clipAction(clip);
      a.enabled = true; a.setEffectiveWeight(0); a.play();
      this.actions.set(clip.name, a);
      this.clipWeights[clip.name] = 0;
    }
    for (const n of ['jump', 'land', 'sit_down', 'stand_up']) { const a = this.actions.get(n); if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } }
    this.clipWeights.idle = 1;
  }

  private applyRetarget() {
    const r = this.retarget!, m = _m4;
    r.src.updateMatrixWorld(true);
    for (const b of this.bones) {
      const parentWorld = b.parent ? b.parent.curWorld : _q3.copy(b.restWorld).multiply(_q2.copy(b.restLocal).invert());
      const role = this.rig.roleOf[b.name], s = role ? r.byRole.get(role) : undefined;
      if (s) {
        m.multiplyMatrices(r.srcInv, s.bone.matrixWorld);
        _q.setFromRotationMatrix(m).multiply(_q2.copy(s.restWorld).invert());
        const al = r.align.get(role!);
        b.curWorld.copy(_q);
        if (al) b.curWorld.multiply(al);
        b.curWorld.multiply(b.restWorld);
        b.bone.quaternion.copy(parentWorld).invert().multiply(b.curWorld);
      } else b.curWorld.multiplyQuaternions(parentWorld, b.bone.quaternion);
    }
    // the hips' travel, scaled to this body
    _v.setFromMatrixPosition(m.multiplyMatrices(r.srcInv, r.hipsSrc.matrixWorld)).sub(r.hipsSrcRest).multiplyScalar(r.scale).add(r.hipsTgtRest);
    this.byRole.get('hips')!.bone.position.copy(_v.applyMatrix4(r.hipsParentInv));
  }

  /** Hair and cloth: a few centimetres of movement in the airflow, and darker, glossier when wet. */
  private prepareCloth(mat: THREE.MeshStandardMaterial, kind: 'hair' | 'hoodie' | 'other' | 'suit') {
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
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${kind === 'hair' ? '0.3' : kind === 'suit' ? '0.22' : '0.55'}, uWet * ${kind === 'suit' ? '0.7' : '1.0'});`)
        .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= mix(1.0, ${kind === 'hair' ? '0.75' : kind === 'suit' ? '0.88' : '0.68'}, uWet);`);
    };
    mat.customProgramCacheKey = () => 'rb-cloth-' + kind + baseRough;
  }

  /** Blend towards a set of clip weights (they are normalised). */
  setClips(weights: Partial<Record<string, number>>) {
    for (const k of Object.keys(this.clipWeights)) this.clipWeights[k] = 0;
    Object.assign(this.clipWeights, weights);
  }
  playOnce(name: string, from = 0) { const a = this.actions.get(name); if (a) { a.reset(); a.time = from; a.play(); } }
  hasClip(name?: string) { return !!name && this.actions.has(name); }
  setClipSpeed(name: string, speed: number) { const a = this.actions.get(name); if (a) a.timeScale = speed; }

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
    if (this.retarget) this.applyRetarget();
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
      const local = def.keepClip ? b.bone.quaternion : b.restLocal;
      if (parentWorld) _q.multiplyQuaternions(parentWorld, local);
      else if (def.keepClip) _q.copy(b.restWorld).multiply(_q2.copy(b.restLocal).invert()).multiply(local);
      else _q.copy(b.restWorld);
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
