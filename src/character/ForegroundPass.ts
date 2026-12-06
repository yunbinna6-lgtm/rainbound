// The player's body drawn once more, after the sky and the volumetric clouds.
//
// The cloud pass reconstructs the clouds at a lower resolution and accumulates them over frames (temporal
// upscaling); a body moving across the cloud sea in front of the camera smears into that history and looks
// half transparent. Here the body is rendered alone into its own target (same lights, same shadows, its own
// depth) and laid back over the finished sky, wherever nothing of the city stands in front of it (its depth is
// tested against the scene's). The body in the main pass still casts shadows, takes ambient occlusion, and
// shows in reflections; this pass only makes the picture of it crisp.
import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/** The layer the body's meshes (and the scene's lights) are on for this pass. */
export const FOREGROUND_LAYER = 5;

const composite = /* glsl */ `
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tScene;
uniform float uNear, uFar;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tColor, vUv);
  if (c.a < 0.004) discard;
  float zc = perspectiveDepthToViewZ(texture2D(tDepth, vUv).x, uNear, uFar);
  float ds = texture2D(tScene, vUv).x;
  // something of the city closer than the body (view z is negative: larger is nearer)
  if (ds < 1.0 && perspectiveDepthToViewZ(ds, uNear, uFar) > zc + 0.06) discard;
  gl_FragColor = vec4(c.rgb, c.a);
}`;

export class ForegroundPass extends Pass {
  private target: THREE.WebGLRenderTarget;
  private quad: FullScreenQuad;
  private material: THREE.ShaderMaterial;
  private eye = new THREE.PerspectiveCamera();
  private black = new THREE.Color(0, 0, 0);
  private clearColor = new THREE.Color();

  constructor(private sceneRef: THREE.Scene, private cam: THREE.PerspectiveCamera) {
    super('ForegroundPass');
    this.needsSwap = false;
    this.needsDepthTexture = true;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true });
    this.target.depthTexture = new THREE.DepthTexture(4, 4);
    this.material = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: this.target.texture }, tDepth: { value: this.target.depthTexture }, tScene: { value: null }, uNear: { value: 0.25 }, uFar: { value: 80000 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: composite,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.NormalBlending,
    });
    this.quad = new FullScreenQuad(this.material);
    this.eye.layers.set(FOREGROUND_LAYER);
  }

  override setDepthTexture(depthTexture: THREE.Texture) { this.material.uniforms.tScene.value = depthTexture; }
  override setSize(width: number, height: number) { this.target.setSize(width, height); }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget) {
    const cam = this.cam, eye = this.eye;
    eye.position.copy(cam.position); eye.quaternion.copy(cam.quaternion);
    eye.projectionMatrix.copy(cam.projectionMatrix); eye.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    eye.near = cam.near; eye.far = cam.far;
    eye.matrixWorld.copy(cam.matrixWorld); eye.matrixWorldInverse.copy(cam.matrixWorldInverse);
    eye.matrixAutoUpdate = false; eye.matrixWorldAutoUpdate = false;
    this.material.uniforms.uNear.value = cam.near; this.material.uniforms.uFar.value = cam.far;

    const shadows = renderer.shadowMap.autoUpdate, autoClear = renderer.autoClear, background = this.sceneRef.background;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    renderer.shadowMap.autoUpdate = false; // (the shadow maps of this frame are already drawn)
    this.sceneRef.background = null;
    renderer.setClearColor(this.black, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear(true, true, false);
    renderer.render(this.sceneRef, eye);
    renderer.setClearColor(this.clearColor, alpha);
    this.sceneRef.background = background;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : inputBuffer);
    this.quad.render(renderer);
    renderer.autoClear = autoClear;
  }
}
