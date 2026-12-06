// Rain in the world (2.0): thousands of falling drops in a box that travels with the camera, each drawn as a thin
// streak along its motion *relative to the camera* — so they slant with the wind and stream past when flying,
// lengthen at speed, and are as wide as a drop up close and never thinner than a pixel far off (fading by the
// share of the pixel they cover). Splashes bloom where drops hit the ground and the roofs near the player.
//
// Drawn after the sky and clouds (they replace the background) into the composer's buffer, depth-tested against
// the scene's depth texture: drops pass behind walls, in front of the sky. Additive, no depth writes.
import * as THREE from 'three';
import { Pass } from 'postprocessing';

const BOX = new THREE.Vector3(56, 40, 56);
const SPLASHES = 260;

const vert = /* glsl */ `
attribute vec3 aOffset;
attribute vec2 aRand;
uniform vec3 uCam;
uniform vec3 uBox;
uniform float uTime;
uniform vec3 uFall;
uniform vec3 uRel;
uniform float uStreakT;
uniform float uIntensity;
uniform float uPx;
varying vec2 vUv;
varying float vAlpha;
varying float vViewZ;
void main() {
  if (aRand.y > uIntensity) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float sp = 0.85 + 0.3 * aRand.x;
  vec3 p = aOffset * uBox + uFall * uTime * sp;
  p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;
  vec3 rel = uRel * sp;
  vec3 axis = normalize(rel + vec3(0.0, -1e-3, 0.0));
  vec3 toCam = uCam - p;
  float dist = length(toCam);
  vec3 side = normalize(cross(axis, toCam / max(dist, 1e-3)));
  float len = clamp(length(rel) * uStreakT, 0.12, 4.5);
  float real = 0.0022 + 0.0016 * aRand.x;          // a drop's width (m)
  float pix = dist * uPx * 1.1;                     // a pixel's width at that distance
  float width = max(real, pix);
  vec3 wp = p + side * position.x * width + axis * position.y * len;
  vec4 view = viewMatrix * vec4(wp, 1.0);
  vViewZ = view.z;
  gl_Position = projectionMatrix * view;
  vUv = vec2(position.x * 2.0, position.y + 0.5);
  // thinner than a pixel: fainter; near the box's edge: fade in and out; right at the lens: none
  vAlpha = (real / width) * smoothstep(uBox.x * 0.5, uBox.x * 0.32, dist) * smoothstep(0.35, 1.4, dist);
}`;

const frag = /* glsl */ `
#include <packing>
uniform sampler2D uDepth;
uniform vec2 uRes;
uniform float uNear, uFar;
uniform vec3 uLight;
uniform float uBright;
varying vec2 vUv;
varying float vAlpha;
varying float vViewZ;
void main() {
  float d = texture2D(uDepth, gl_FragCoord.xy / uRes).x;
  if (d < 1.0) {
    float sceneZ = perspectiveDepthToViewZ(d, uNear, uFar);
    if (vViewZ < sceneZ) discard;                  // behind what is drawn there
  }
  float across = 1.0 - abs(vUv.x);
  float along = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159) * mix(0.6, 1.0, vUv.y); // tapered, brighter at the head
  // a streak is a drop smeared over the exposure: what the eye sees is its glint, brighter than its share of the pixel
  float a = across * across * along * min(1.0, vAlpha * 7.0) * uBright;
  gl_FragColor = vec4(uLight * a, 1.0);
}`;

const splashVert = /* glsl */ `
attribute vec4 aSplash;   // x, y, z, birth time
uniform float uTime;
uniform vec3 uCam;
varying vec2 vUv;
varying float vAge;
varying float vViewZ;
void main() {
  float age = (uTime - aSplash.w) / 0.28;
  vAge = age;
  if (age < 0.0 || age > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 c = aSplash.xyz;
  vec3 toCam = normalize(uCam - c);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
  float r = 0.05 + 0.13 * age;
  vec3 wp = c + right * position.x * r + vec3(0.0, 1.0, 0.0) * (position.y + 0.5) * r * 0.9;
  vec4 view = viewMatrix * vec4(wp, 1.0);
  vViewZ = view.z;
  gl_Position = projectionMatrix * view;
  vUv = position.xy * 2.0;
}`;
const splashFrag = /* glsl */ `
#include <packing>
uniform sampler2D uDepth;
uniform vec2 uRes;
uniform float uNear, uFar;
uniform vec3 uLight;
varying vec2 vUv;
varying float vAge;
varying float vViewZ;
void main() {
  float d = texture2D(uDepth, gl_FragCoord.xy / uRes).x;
  if (d < 1.0 && vViewZ < perspectiveDepthToViewZ(d, uNear, uFar) - 0.15) discard;
  // a crown: a thin bright arc that spreads and fades
  vec2 q = vec2(vUv.x, vUv.y + 1.0);
  float ring = 1.0 - smoothstep(0.0, 0.25, abs(length(q) - 0.85));
  float a = ring * step(-1.0, vUv.y) * (1.0 - vAge) * (1.0 - vAge) * 0.55;
  gl_FragColor = vec4(uLight * a, 1.0);
}`;

export class RainPass extends Pass {
  private drops: THREE.Mesh;
  private splash: THREE.Mesh;
  private rainScene = new THREE.Scene();
  private uniforms: Record<string, THREE.IUniform>;
  private splashAttr: THREE.InstancedBufferAttribute;
  private nextSplash = 0;
  private splashClock = 0;
  private time = 0;
  /** max drops (quality) */
  count: number;

  constructor(private cam: THREE.PerspectiveCamera, maxDrops = 16000) {
    super('RainPass');
    this.needsSwap = false;
    this.needsDepthTexture = true;
    this.count = maxDrops;
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const off = new Float32Array(maxDrops * 3), rnd = new Float32Array(maxDrops * 2);
    for (let i = 0; i < maxDrops; i++) { off[i * 3] = Math.random(); off[i * 3 + 1] = Math.random(); off[i * 3 + 2] = Math.random(); rnd[i * 2] = Math.random(); rnd[i * 2 + 1] = i / maxDrops; }
    quad.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
    quad.setAttribute('aRand', new THREE.InstancedBufferAttribute(rnd, 2));
    quad.instanceCount = maxDrops;
    this.uniforms = {
      uCam: { value: new THREE.Vector3() }, uBox: { value: BOX.clone() }, uTime: { value: 0 }, uFall: { value: new THREE.Vector3(0, -9, 0) },
      uRel: { value: new THREE.Vector3(0, -9, 0) }, uStreakT: { value: 0.022 }, uIntensity: { value: 0 }, uPx: { value: 0.001 },
      uDepth: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 0.25 }, uFar: { value: 80000 },
      uLight: { value: new THREE.Vector3(0.3, 0.3, 0.32) }, uBright: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    this.drops = new THREE.Mesh(quad, mat);
    this.drops.frustumCulled = false;
    // splashes
    const sq = new THREE.InstancedBufferGeometry();
    sq.setAttribute('position', quad.getAttribute('position'));
    sq.setIndex([0, 1, 2, 0, 2, 3]);
    this.splashAttr = new THREE.InstancedBufferAttribute(new Float32Array(SPLASHES * 4).fill(-1e6), 4);
    this.splashAttr.setUsage(THREE.DynamicDrawUsage);
    sq.setAttribute('aSplash', this.splashAttr);
    sq.instanceCount = SPLASHES;
    const smat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: splashVert, fragmentShader: splashFrag, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    this.splash = new THREE.Mesh(sq, smat);
    this.splash.frustumCulled = false;
    this.rainScene.add(this.drops, this.splash);
  }

  override setDepthTexture(depthTexture: THREE.Texture) { this.uniforms.uDepth.value = depthTexture; }
  override setSize(width: number, height: number) { (this.uniforms.uRes.value as THREE.Vector2).set(width, height); }

  /**
   * intensity 0..1; light: what the drops catch (scene units); wind (m/s, world); vel: the camera's own motion
   * (the player's velocity); floorAt: the surface height for splashes near `centre`.
   */
  set(dt: number, intensity: number, light: THREE.Vector3, wind: THREE.Vector3, vel: THREE.Vector3, centre: THREE.Vector3, floorAt: (x: number, z: number) => number) {
    this.time += dt;
    const u = this.uniforms, cam = this.cam;
    u.uTime.value = this.time;
    u.uIntensity.value = Math.min(1, intensity) * (this.count / (this.drops.geometry as THREE.InstancedBufferGeometry).instanceCount);
    const fall = 7 + 3 * intensity;
    (u.uFall.value as THREE.Vector3).set(wind.x, -fall, wind.z);
    (u.uRel.value as THREE.Vector3).set(wind.x - vel.x, -fall - vel.y, wind.z - vel.z);
    (u.uLight.value as THREE.Vector3).copy(light);
    (u.uCam.value as THREE.Vector3).copy(cam.position);
    u.uNear.value = cam.near; u.uFar.value = cam.far;
    const res = u.uRes.value as THREE.Vector2;
    u.uPx.value = (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / Math.max(res.y, 1);
    u.uBright.value = 0.55 + 0.35 * intensity;
    // splashes: a few hundred a second at full rain, round the player within reach of the eye
    this.splashClock += dt * intensity * 420;
    const a = this.splashAttr.array as Float32Array;
    while (this.splashClock > 1) {
      this.splashClock -= 1;
      const r = 2 + Math.sqrt(Math.random()) * 22, t = Math.random() * Math.PI * 2;
      const x = centre.x + Math.cos(t) * r, z = centre.z + Math.sin(t) * r;
      const y = floorAt(x, z);
      if (Math.abs(y - centre.y) > 30) continue;
      const k = this.nextSplash++ % SPLASHES;
      a[k * 4] = x; a[k * 4 + 1] = y + 0.02; a[k * 4 + 2] = z; a[k * 4 + 3] = this.time - Math.random() * 0.05;
    }
    this.splashAttr.needsUpdate = true;
    this.enabled = intensity > 0.003;
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : inputBuffer);
    renderer.render(this.rainScene, this.cam);
    renderer.autoClear = autoClear;
  }
}
