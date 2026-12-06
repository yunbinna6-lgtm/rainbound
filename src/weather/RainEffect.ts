// Falling rain, drawn as a post-process over the finished scene (after the sky and the clouds, before bloom and
// tone mapping), so it shows against the sky as well as in front of buildings.
//
// Several cylindrical shells of streaks stand round the camera at fixed distances. A view ray is mapped to the
// shell's azimuth and height, which keeps the streaks fixed in the world when the camera turns; each shell
// scrolls down with the fall speed and slants with the wind and with the player's own motion. A shell is only
// drawn where the scene is farther away than the shell (depth test), so rain passes behind nearby walls.
import * as THREE from 'three';
import { Effect, EffectAttribute, BlendFunction } from 'postprocessing';

const fragment = /* glsl */ `
uniform float uIntensity;     // 0..1 how hard it rains
uniform float uTime;
uniform vec3 uLight;           // the light the drops catch (scene units)
uniform vec2 uSlant;           // streak slant from wind and motion, per shell distance (x: along azimuth)
uniform float uFall;           // fall speed (m/s)
uniform mat4 uInvView;
uniform mat4 uInvProj;
uniform float uCamNear, uCamFar;
uniform vec3 uCamPos;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float linearDepth(float d) {
  // perspective depth buffer -> view distance
  float z = d * 2.0 - 1.0;
  return (2.0 * uCamNear * uCamFar) / (uCamFar + uCamNear - z * (uCamFar - uCamNear));
}

// streaks of one shell at radius r: returns brightness 0..1
float shell(vec3 dir, float r, float seed, float density) {
  // where the view ray meets a vertical cylinder of radius r round the eye
  float h = length(dir.xz);
  if (h < 0.05) return 0.0;
  float t = r / h;
  float y = dir.y * t;                                 // height on the shell relative to the eye (m)
  float az = atan(dir.z, dir.x);
  // columns ~ 1 per (spacing) metres round the shell
  float spacing = 0.06 * r + 0.05;
  float circum = 6.2831853 * r;
  float u = az / 6.2831853 * circum / spacing;
  float yy = y + uCamPos.y;                            // world height: shells fixed to the world vertically
  // slant: streaks lean with the wind and motion
  u += yy * uSlant.x / spacing;
  float col = floor(u);
  float fu = fract(u) - 0.5;
  float rnd = hash(vec2(col, seed));
  if (rnd > density) return 0.0;
  float speed = uFall * (0.85 + 0.3 * rnd);
  float len = 0.45 + 0.35 * r * 0.06 + speed * 0.025;  // streak length (m)
  float period = 3.0 + 4.0 * rnd;                      // one drop per period metres in a column
  float v = (yy + uTime * speed + rnd * 37.0) / period;
  float fv = fract(v) * period;                        // metres from the head of this drop
  float streak = smoothstep(len, 0.0, fv) * smoothstep(0.0, 0.05, fv);
  float width = 0.008 + 0.0025 * r;                     // apparent width (m)
  float across = abs(fu) * spacing;
  streak *= smoothstep(width, 0.0, across);
  // nearer shells: fewer, bigger drops; fade with distance and at grazing angles
  return streak * (0.55 + 0.45 * rnd);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  outputColor = inputColor;
  if (uIntensity < 0.003) return;
  vec4 clip = vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec4 view = uInvProj * clip; view /= view.w;
  vec3 dir = normalize((uInvView * vec4(view.xyz, 0.0)).xyz);
  float sceneDist = depth >= 1.0 ? 1e9 : linearDepth(depth) / max(dot(normalize(view.xyz), vec3(0.0, 0.0, -1.0)), 0.2);

  float rain = 0.0;
  const int N = 5;
  float radii[5] = float[5](1.6, 3.2, 6.0, 11.0, 20.0);
  for (int i = 0; i < N; i++) {
    float r = radii[i];
    float h = length(dir.xz);
    float along = r / max(h, 0.05);                    // distance along the ray to the shell
    if (along > sceneDist) continue;                   // the shell is behind what is drawn there
    float density = clamp(uIntensity * (0.35 + 0.15 * float(i)), 0.0, 0.95);
    float s = shell(dir, r, float(i) * 13.1, density);
    // the far shells are fainter (less light per pixel, more haze), the nearest a touch out of focus
    rain += s * mix(0.85, 0.35, float(i) / float(N - 1));
  }
  // drops refract what is behind them, and catch the light of the sky and the city
  vec3 glow = uLight + inputColor.rgb * 0.35;
  outputColor.rgb = inputColor.rgb + glow * rain * (0.45 + 0.55 * uIntensity);
}
`;

export class RainEffect extends Effect {
  constructor(private camera: THREE.PerspectiveCamera) {
    super('RainEffect', fragment, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ['uIntensity', new THREE.Uniform(0)],
        ['uTime', new THREE.Uniform(0)],
        ['uLight', new THREE.Uniform(new THREE.Vector3(0.3, 0.3, 0.32))],
        ['uSlant', new THREE.Uniform(new THREE.Vector2(0, 0))],
        ['uFall', new THREE.Uniform(8)],
        ['uInvView', new THREE.Uniform(new THREE.Matrix4())],
        ['uInvProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamNear', new THREE.Uniform(0.25)],
        ['uCamFar', new THREE.Uniform(80000)],
        ['uCamPos', new THREE.Uniform(new THREE.Vector3())],
      ]),
    });
  }

  private u(name: string) { return this.uniforms.get(name)!; }

  /**
   * intensity: 0..1; light: what the drops catch (scene units); wind/velocity: world xz (m/s) of the wind and of
   * the player, which tilt the streaks.
   */
  set(dt: number, intensity: number, light: THREE.Vector3, windX: number, windZ: number, vel: THREE.Vector3) {
    const cam = this.camera;
    this.u('uIntensity').value = intensity;
    this.u('uTime').value += dt;
    this.u('uFall').value = 7.5 + 2.5 * intensity;
    (this.u('uLight').value as THREE.Vector3).copy(light);
    // relative air motion seen from the camera, as a slant of the streaks per metre of fall
    const fall = this.u('uFall').value as number;
    const rx = windX - vel.x, rz = windZ - vel.z;
    // project onto the camera's right vector (azimuthal slant)
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const side = (rx * right.x + rz * right.z) / fall;
    (this.u('uSlant').value as THREE.Vector2).set(THREE.MathUtils.clamp(side, -1.2, 1.2), 0);
    (this.u('uInvView').value as THREE.Matrix4).copy(cam.matrixWorld);
    (this.u('uInvProj').value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
    this.u('uCamNear').value = cam.near;
    this.u('uCamFar').value = cam.far;
    (this.u('uCamPos').value as THREE.Vector3).copy(cam.position);
  }
}
