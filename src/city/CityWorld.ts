// The city: Procedural Tokyo's renderer (src/city/plateau, MIT, PLATEAU + OpenStreetMap data) behind one small
// interface the game talks to. Swapping the city for another (a different area, another renderer) means
// writing another class with the same surface — see City in ./City.ts.
import * as THREE from 'three';
import { EffectPass } from 'postprocessing';
import { makeProjection } from './plateau/shared/geo.js';
import { createMaterials, shared, setVariant } from './plateau/world/materials.js';
import { loadTextures } from './plateau/world/textures.js';
import { Streamer } from './plateau/world/streamer.js';
import { Props } from './plateau/world/props.js';
import { Signs } from './plateau/world/signs.js';
import { buildRailways } from './plateau/world/rails.js';
import { buildFlyovers } from './plateau/world/flyovers.js';
import { Traffic } from './plateau/world/traffic.js';
import { buildStructures } from './plateau/world/structures.js';
import { loadOrtho } from './plateau/world/ortho.js';
import { Environment, installSkyLight } from './plateau/world/environment.js';
import { Atmosphere } from './plateau/world/atmosphere.js';
import { createBirds } from './plateau/world/birds.js';
import { WaterMirror } from './plateau/world/mirror.js';
import { asGround } from './plateau/world/contact.js';
import { LampLight, installLampLight } from './plateau/world/lamplight.js';
import { Collision, type TileColliders } from '../world/Collision';
import type { City, CityQuality, CityWeather, Bounds } from './City';
import { createFuji, placeFuji } from './fuji';
import { Pedestrians } from './Pedestrians';

let installed = false;

export interface CityOptions {
  area: string;
  base?: string;
  onProgress?: (fraction: number, step: string) => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export class CityWorld implements City {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  collision!: Collision;
  bounds!: Bounds;
  name = '';
  attribution: string[] = [];

  private streamer: any;
  private props: any;
  private signs: any;
  private env: any;
  private atmosphere: any;
  private traffic: any;
  private railways: any;
  private birds: any;
  private lampLight: any;
  private waterMirror: any;
  private manifest: any;
  private proj: any;
  private fuji!: THREE.Object3D;
  pedestrians!: Pedestrians;
  private focus = new THREE.Vector3();
  private windowClock = 0;
  private weather: CityWeather = { cover: 0.3, base: 330, top: 1250, fog: 0, wet: 0, rain: 0, storm: 0 };

  constructor(readonly renderer: THREE.WebGLRenderer, private opts: CityOptions) {
    if (!installed) { installLampLight(); installSkyLight(); installed = true; }
    this.scene.matrixWorldAutoUpdate = false;
    this.camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.25, 80000);
  }

  async load() {
    const { area, onProgress = () => {} } = this.opts;
    const base = this.opts.base ?? 'tiles';
    const renderer = this.renderer, scene = this.scene;
    onProgress(0.02, 'textures');
    const materials = createMaterials(await loadTextures(renderer));
    this.props = new Props();
    this.props.root = scene;
    this.signs = new Signs();
    this.streamer = new Streamer(scene, materials, this.props, this.signs, { base: `${base}/${area}`, radius: 900 } as never);
    onProgress(0.1, 'terrain');
    const manifest = this.manifest = await this.streamer.init();
    this.name = manifest.name;
    this.attribution = manifest.attribution ?? [];
    this.bounds = manifest.bounds;
    this.proj = makeProjection(manifest.origin.lon, manifest.origin.lat);
    // collision follows the tiles as they stream in and out
    this.collision = new Collision((x, z) => this.streamer.surface(x, z));
    this.streamer.onColliders = (key: string, data: TileColliders) => this.collision.add(key, data);
    this.streamer.onUnload = (key: string) => this.collision.remove(key);

    // beyond the area: plain ground in the grey of unbuilt land, out to the haze
    {
      const b = manifest.bounds;
      const plain = new THREE.Mesh(new THREE.CircleGeometry(60000, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5d5f5c, roughness: 0.95, metalness: 0 }));
      plain.position.set((b.minX + b.maxX) / 2, manifest.terrain.min - 1, (b.minZ + b.maxZ) / 2);
      plain.receiveShadow = true;
      scene.add(asGround(plain));
    }
    this.fuji = createFuji(this.proj);
    scene.add(this.fuji);
    this.birds = createBirds();
    this.birds.geometry.instanceCount = 120;
    scene.add(this.birds);
    this.lampLight = new LampLight(renderer);
    this.waterMirror = new WaterMirror(renderer);
    this.env = new Environment(scene, renderer);
    this.atmosphere = new Atmosphere(renderer, scene, this.camera, manifest.origin, manifest.bounds);
    this.env.lightFromSky(this.atmosphere.textures, this.atmosphere.worldToECEF, this.atmosphere.environmentSky(), () => this.atmosphere.ready);
    this.atmosphere.antialias = 'smaa';
    this.atmosphere.fog = 0.01;
    this.atmosphere.curve = 'agx';
    // the look (2.0): a filmic grade — gentle S-curve, warm lights and cool shades, a little less colour, a soft
    // vignette — instead of the flat default; bloom kept low (see render())
    this.atmosphere.grade = 0.55;
    const pic = this.atmosphere.picture;
    pic.contrast.value = 1.05; pic.saturation.value = 0.94; pic.vibrance.value = 0.08; pic.highlights.value = -0.05;
    pic.shadows.value = 0.1; pic.temperature.value = -0.04; pic.tint.value = -0.1; pic.vignette.value = 0.12;
    this.atmosphere.overCity = false; // the cloud sea reaches the horizon
    this.atmosphere.cloudsOn = true;
    shared.uGlintOn.value = 2;
    // recessed windows (depth in the facades) and landmarks in detail, as Procedural Tokyo shows them by default
    setVariant({ relief: true, landmarks: true });
    onProgress(0.14, 'aerial photo');
    loadOrtho(`ortho/${area}`, this.proj, manifest.bounds, renderer).then((ok: boolean) => { shared.uOrthoOn.value = ok ? 1 : 0; });
    onProgress(0.16, 'railways and roads');
    const ground = (x: number, z: number) => this.streamer.ground(x, z);
    this.railways = await buildRailways(`${base}/${area}/${manifest.rails}`, ground, this.streamer.cover);
    scene.add(this.railways);
    scene.add(await buildFlyovers(`${base}/${area}/${manifest.roads}`, ground));
    if (manifest.structures) scene.add(await buildStructures(`${base}/${area}/${manifest.structures}`, ground));
    const roads = await (await fetch(`${base}/${area}/${manifest.roads}`)).json();
    this.traffic = new Traffic(roads, this.streamer.surface);
    scene.add(this.traffic.group);
    this.pedestrians = new Pedestrians(roads);
    scene.add(this.pedestrians.group);
    onProgress(0.2, 'city tiles');
  }

  /** Tiles near a point that must be in before play can start. */
  tilesReadyAround(x: number, z: number, radius = 500) {
    const size = this.manifest.tileSize;
    const wanted = this.manifest.tiles.filter((t: any) => Math.hypot((t.x + 0.5) * size - x, (t.z + 0.5) * size - z) <= radius);
    let ready = 0;
    for (const t of wanted) if (this.streamer.tiles.get(`${t.x}_${t.z}`)?.state === 'ready') ready++;
    return { ready, total: wanted.length };
  }

  ground(x: number, z: number): number { return this.streamer.surface(x, z); }

  setQuality(q: CityQuality) {
    const a = this.atmosphere, env = this.env;
    this.renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio, 1), q.pixelRatio));
    a.quality = q.clouds;
    a.ao.configuration.intensity = q.ao ? 2.6 : 0;
    a.ao.enabled = q.ao;
    a.reflect = q.reflections;
    shared.uWetReflect.value = q.reflections ? 1 : 0;
    this.waterMirror.enabled = q.waterMirror;
    env.sun.castShadow = q.shadows > 0;
    if (q.shadows > 0 && env.sun.shadow.mapSize.x !== q.shadows) {
      env.sun.shadow.mapSize.set(q.shadows, q.shadows);
      env.sun.shadow.map?.dispose();
      env.sun.shadow.map = null;
    }
    this.streamer.radius = q.viewRadius;
    this.traffic.count = q.cars;
    this.pedestrians.density = q.people ?? 1;
    a.antialias = q.antialias;
    this.resize();
  }

  /** Weather as the city shows it: clouds, fog, wet streets. */
  setWeather(w: CityWeather) {
    this.weather = w;
    const a = this.atmosphere, layers = a.clouds.cloudLayers;
    a.coverage = w.cover;
    // a low, dense layer (nimbostratus) under a taller, broken one: the player can fly up through both
    layers[0].altitude = w.base; layers[0].height = Math.max(50, (w.top - w.base) * 0.55);
    layers[0].densityScale = 0.12 + 0.28 * w.storm;
    layers[0].shapeAlteringBias = 0.42;
    layers[0].coverageFilterWidth = 0.55 - 0.2 * w.storm;
    // a soft, ragged base rather than a ceiling: the density grows from nothing at the bottom of the layer
    Object.assign(layers[0].densityProfile, { expTerm: 0, exponent: 0, linearTerm: 1.25, constantTerm: 0.02 });
    Object.assign(layers[1].densityProfile, { expTerm: 0, exponent: 0, linearTerm: 0.9, constantTerm: 0.1 });
    layers[1].altitude = w.base + (w.top - w.base) * 0.35; layers[1].height = (w.top - w.base) * 0.65;
    layers[1].densityScale = 0.12 + 0.16 * w.storm;
    a.fog = w.fog;
    shared.uWet.value = w.wet;
    shared.uRain.value = w.rain;
  }

  /** Hour of the day in Tokyo (0..24, fractional) on a given date (default: the rainy season, late June). */
  setTime(hour: number, date = '2026-06-20') {
    const midnight = Date.parse(`${date}T00:00:00+09:00`);
    this.timeDate = new Date(midnight + hour * 3600e3);
  }
  private timeDate = new Date();
  /** bloom strength over the light's own (1.x used 3: too strong) */
  bloomScale = 1.6;
  /** the player's bloom setting (the base of bloomScale) */
  bloomBase = 1.6;
  /** extra exposure (the moment above the clouds) */
  lightBoost = 1;
  /** the clouds' haze (less above the deck: a clear sky) */
  hazeScale = 1;
  /** how much the city lights the clouds from below at night (0..1) */
  cityGlow = 1;

  /** 0 at noon .. 1 in the night: how far the city lights are on. */
  get night(): number { return this.env.night; }
  get dark(): number { return this.env.dark; }
  get sunDirection(): THREE.Vector3 { return this.env.sunDir; }
  get sunColor(): THREE.Color { return this.env.sunColor; }
  get exposure(): number { return this.renderer.toneMappingExposure; }
  /** a little more exposure under a dark deck, so a storm is moody but not murky */
  get exposureComp() { return 1 + 0.18 * this.weather.storm * (this.camera.position.y < this.weather.base ? 1 : 0); }

  /** Moving parts and streaming; focus is what the camera looks at (the player). */
  update(dt: number, focus: THREE.Vector3) {
    this.focus.copy(focus);
    const cam = this.camera;
    this.streamer.update(focus, cam.position);
    this.windowClock = (this.windowClock + dt * 6) % 1e5;
    shared.uWindowLife.value.y = this.windowClock;
    this.props.update(dt);
    if (this.birds.geometry.instanceCount) this.birds.userData.update(dt, focus, cam, this.streamer);
    this.signs.update();
    this.railways.userData.trains.update(dt, this.env.night);
    if (this.traffic.group.parent) this.traffic.update(dt, focus);
    this.pedestrians.update(dt, focus, this.weather.rain, this.env.night);
    this.env.setSky(...Object.values(this.atmosphere.setDate(this.timeDate)));
    this.env.update(dt);
    // under a thick cloud deck the sun gives way to the sky's grey light
    this.env.sunStrength = 1 - 0.75 * this.weather.storm * (cam.position.y < this.weather.base ? 1 : 0);
    // a city's light on the underside of a low deck at night: the orange-grey sky of a rainy Tokyo evening
    this.atmosphere.cityGlow = this.cityGlow * this.weather.cover;
  }

  /** Draws the frame. Call after the game has moved the player and the camera. */
  render(dt: number) {
    const cam = this.camera, a = this.atmosphere, env = this.env;
    env.follow(this.focus, cam);
    placeFuji(this.fuji, cam.position);
    this.scene.updateMatrixWorld();
    this.lampLight.update(this.focus, cam.position, env.night);
    a.bloom.intensity = env.bloom * this.bloomScale;
    env.brightness = this.lightBoost * this.exposureComp;
    a.clouds.hazeDensityScale = 3e-5 * this.hazeScale;
    a.balance.uniforms.get('gain').value.copy(env.balance);
    a.curveEffect.uniforms.get('exposure').value = this.renderer.toneMappingExposure;
    this.waterMirror.update(this.scene, cam, this.streamer.tiles, this.focus, []);
    a.lightFog(env.dark, env.warmth * env.daylight, this.ground(this.focus.x, this.focus.z)); // (the fog lies on the ground, not round the player)
    a.render(dt);
  }

  /** A pass drawn into the finished scene (sky and clouds included), before bloom and tone mapping. */
  addOverlayPass(pass: unknown) {
    const a = this.atmosphere, index = a.composer.passes.indexOf(a.flarePass);
    a.composer.addPass(pass, index >= 0 ? index : undefined);
    a.composer.setSize(innerWidth, innerHeight); // (sizes and the depth texture for the new pass)
    return pass;
  }

  /** A post-process effect drawn over the finished scene (sky and clouds included), before bloom and tone mapping. */
  addOverlayEffect(effect: unknown) {
    const a = this.atmosphere, pass = new EffectPass(this.camera, effect as never);
    const index = a.composer.passes.indexOf(a.flarePass);
    a.composer.addPass(pass, index >= 0 ? index : undefined);
    return pass;
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
    this.atmosphere.setSize(innerWidth, innerHeight);
  }

  stats() {
    const s = this.streamer.stats;
    return { tiles: s.loaded, total: this.manifest.tiles.length, buildings: s.buildings, pending: this.streamer.pending };
  }

  get environmentMap(): THREE.Texture | null { return this.scene.environment; }
  get ready() { return !!this.atmosphere?.ready; }
}
