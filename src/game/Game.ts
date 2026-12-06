// The game: owns the city, the player, the camera, the weather, the sound and the screens, and runs the frame.
import * as THREE from 'three';
import { CityWorld } from '../city/CityWorld';
import { Character } from '../character/Character';
import { MIXAMO, MAKEHUMAN, MAKEHUMAN_BASIC } from '../character/profiles';
import { Player, type PlayerInput } from '../player/Player';
import { FlightCamera } from '../camera/FlightCamera';
import { Weather, labelFor } from '../weather/Weather';
import { RainPass } from '../weather/RainPass';
import { ForegroundPass, FOREGROUND_LAYER } from '../character/ForegroundPass';
import { AudioEngine } from '../audio/AudioEngine';
import { Input } from '../core/Input';
import { UI } from '../ui/UI';
import { PRESETS, AutoQuality, guessQuality, type QualityName } from '../core/Quality';
import { loadSettings, saveSettings, type Settings } from '../core/Settings';
import { FLIGHT } from '../config/flight';
import { findRooftop, SPAWN } from './spawn';

type Mode = 'loading' | 'title' | 'play';
const _still = new THREE.Vector3();
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly city: CityWorld;
  character = new Character(MIXAMO);
  player!: Player;
  cam!: FlightCamera;
  readonly weather = new Weather();
  readonly audio = new AudioEngine();
  readonly input: Input;
  readonly ui: UI;
  readonly settings: Settings;
  private rain!: RainPass;
  private auto: AutoQuality;
  private mode: Mode = 'loading';
  private last = performance.now();
  spawn = { x: 0, y: 0, z: 0, heading: 0 };
  private titleT = 0;
  private hadLock = false;
  private paused = false;
  private lastPhase = '';
  private aboveClouds = false;
  private inCloudShown = false;
  private restBlend = 0;
  private lieBlend = 0;
  private showDebug = false;
  private fps = 60;
  private hints = { flown: false, boosted: false, rested: false };
  private wind = new THREE.Vector3();
  private rainLight = new THREE.Vector3();
  /** free look: the steering held while the view roams */
  private steer = { held: false, yaw: 0, pitch: 0 };
  /** seconds since the last touchdown (the knees give a little) */
  private landT = 9;
  /** the moment of breaking through the cloud tops (1 → 0) */
  private swell = 0;
  private walls = { l: 0, r: 0, t: 0 };
  private hoverBlend = 0;

  constructor(container: HTMLElement) {
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.info.autoReset = false;
    container.appendChild(renderer.domElement);
    renderer.domElement.tabIndex = 0;
    const q = new URLSearchParams(location.search).get('quality') as QualityName | null;
    this.settings = loadSettings(q ?? guessQuality(renderer));
    if (q) { this.settings.quality = q; this.settings.autoQuality = false; }
    this.auto = new AutoQuality(this.settings.quality, this.settings.autoQuality);
    this.input = new Input(renderer.domElement);
    this.city = new CityWorld(renderer, { area: 'shinjuku', onProgress: (f, s) => this.ui.progress(f * 0.8, s) });
    this.ui = new UI(container, this.settings, {
      onPlay: () => this.play(),
      onResume: () => this.resume(),
      onSettingsChange: (s) => this.applySettings(s),
      onWeatherPhase: (name) => { this.weather.set(name); this.weather.auto = this.settings.weatherAuto; },
    });
    addEventListener('resize', () => this.city.resize());
    document.addEventListener('pointerlockchange', () => this.onLockChange());
    renderer.domElement.addEventListener('click', () => { if (this.mode === 'play' && !this.paused && !this.input.locked) this.input.requestLock(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.suspend(); else if (this.mode === 'play' && !this.paused) this.audio.resume(); });
  }

  async init() {
    const city = this.city;
    await city.load();
    this.applyQuality(this.settings.quality);
    // the body drawn again after the clouds (no smearing into their temporal history), then the rain over all
    city.addOverlayPass(new ForegroundPass(city.scene, city.camera));
    city.scene.traverse((o) => { if ((o as THREE.Light).isLight) o.layers.enable(FOREGROUND_LAYER); });
    this.rain = new RainPass(city.camera, 16000);
    city.addOverlayPass(this.rain);
    this.ui.setCredits('PLATEAU (MLIT) · GSI · © OpenStreetMap contributors · Procedural Tokyo');
    // the weather starts in a steady rain at dusk
    this.weather.set(this.settings.weatherPhase);
    this.weather.auto = this.settings.weatherAuto;
    const s = this.weather.state;
    Object.assign(s, { rain: 0.66, cover: 0.92, wet: 0.85, storm: 0.4 });
    this.weather.power = 0.62;
    this.ui.progress(0.82, 'character');
    // the player's character (Mixamo Ch20 with its animations); if that file is missing, the CC0 model with the
    // same animations retargeted; failing that, the CC0 model with its own clips
    for (const prof of [MIXAMO, MAKEHUMAN, MAKEHUMAN_BASIC]) {
      try {
        const ch = new Character(prof);
        await ch.load();
        if (prof.animations) await ch.useAnimations(prof.animations.url, prof.animations.rig);
        this.character = ch;
        break;
      } catch (e) { console.warn(`character ${prof.name} not loaded:`, e); }
    }
    city.scene.add(this.character.root);
    // stream the city round the spawn point and find a rooftop there
    this.ui.progress(0.85, 'city tiles');
    const focus = new THREE.Vector3(SPAWN.x, 40, SPAWN.z);
    city.camera.position.set(SPAWN.x + 60, 120, SPAWN.z + 60);
    city.setTime(this.settings.hour);
    for (let i = 0; i < 600; i++) {
      city.update(1 / 30, focus);
      const r = city.tilesReadyAround(SPAWN.x, SPAWN.z, 450);
      this.ui.progress(0.85 + 0.13 * (r.ready / Math.max(1, r.total)), `city tiles ${r.ready} / ${r.total}`);
      if (r.ready >= r.total && i > 10) break;
      await new Promise((res) => setTimeout(res, 50));
    }
    const roof = findRooftop(city.collision, SPAWN);
    this.spawn = roof;
    this.player = new Player(city.collision, city.bounds);
    this.player.spawn(roof.x, roof.y, roof.z, roof.heading);
    this.cam = new FlightCamera(city.camera, city.collision);
    this.cam.snapBehind(roof.heading);
    this.mode = 'title';
    this.ui.progress(1, 'ready');
    this.ui.ready();
    this.last = performance.now();
    const loop = () => { this.frame(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- flow
  play() {
    if (this.mode !== 'title') return;
    this.audio.start();
    this.audio.setVolumes(this.settings.music, this.settings.ambience);
    this.mode = 'play';
    this.ui.hideTitle();
    this.ui.showHud(true);
    this.input.requestLock();
    this.renderer.domElement.focus();
    this.ui.hint('<kbd>W A S D</kbd> 걷기 · <kbd>F</kbd> 이륙 · <kbd>E</kbd> 앉기 · <kbd>Q</kbd> 눕기 · <kbd>Esc</kbd> 메뉴', 9);
    this.ui.toast('新宿 · 雨', 'SHINJUKU, IN THE RAIN', 5);
  }
  pause() {
    if (this.mode !== 'play' || this.paused) return;
    this.paused = true;
    this.input.clear();
    this.input.enabled = false;
    this.ui.showPause(true);
    this.audio.suspend();
  }
  resume() {
    this.paused = false;
    this.input.enabled = true;
    this.ui.showPause(false);
    this.audio.resume();
    this.input.requestLock();
    this.renderer.domElement.focus();
  }
  private onLockChange() {
    if (this.input.locked) { this.hadLock = true; return; }
    if (this.mode === 'play' && this.hadLock && !this.paused) this.pause();
  }

  private applySettings(s: Settings) {
    this.auto.enabled = s.autoQuality;
    this.auto.current = s.quality;
    this.applyQuality(s.quality, true);
    this.weather.auto = s.weatherAuto;
    this.audio.setVolumes(s.music, s.ambience);
    saveSettings(s);
  }
  private appliedQuality: QualityName | null = null;
  private applyQuality(q: QualityName, force = false) {
    if (q === this.appliedQuality && !force) return;
    this.appliedQuality = q;
    // the preset, with whatever the player has set by hand on top
    const g = this.settings.gfx, p = PRESETS[q];
    const merged = { ...p, pixelRatio: g.renderScale ?? p.pixelRatio, shadows: g.shadows ?? p.shadows, ao: g.ao ?? p.ao, reflections: g.reflections ?? p.reflections,
      waterMirror: g.waterMirror ?? p.waterMirror, clouds: g.clouds ?? p.clouds, cars: Math.round(g.cars ?? p.cars), people: g.people ?? p.people };
    this.city.setQuality(merged);
    this.city.bloomBase = g.bloom ?? 1.6;
  }

  // ---------------------------------------------------------------- frame
  /** Manual stepping (capture, tests): the animation loop stops drawing, stepFrame() draws a frame of a fixed length. */
  manual = false;
  stepFrame(dt: number) { this.frame(dt); }
  private frame(fixed?: number) {
    const now = performance.now();
    if (fixed == null && this.manual) { this.last = now; return; }
    // a frame cap (the cinematic mode allows 30 fps for more quality)
    const cap = this.settings.fpsCap;
    if (fixed == null && cap > 0 && now - this.last < 1000 / cap - 2) return;
    const dt = fixed ?? Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.renderer.info.reset();
    this.fps = lerp(this.fps, 1 / Math.max(dt, 1e-3), 0.05);
    if (this.mode === 'title') this.titleFrame(dt);
    else if (this.mode === 'play') this.playFrame(dt);
    this.input.endFrame();
  }

  private advanceTime(dt: number) {
    const s = this.settings;
    s.hour = (s.hour + dt * s.timeSpeed / 60 + 24) % 24;
    this.city.setTime(s.hour);
  }

  private applyWeather(dt: number, eye: THREE.Vector3) {
    const w = this.weather.state;
    this.city.setWeather({ cover: w.cover, base: w.base, top: w.top, fog: w.fog, wet: w.wet, rain: w.rain, storm: w.storm });
    // rain seen by the camera: none above the cloud tops, thinning out inside the deck
    const shelter = 1 - smooth(eye.y, w.base + 40, w.base + 260);
    const r = w.rain * shelter;
    // the drops catch the light of the sky (dim under the deck) and, at night, the city's glow
    const day = 1 - this.city.dark;
    this.rainLight.set(0.55, 0.6, 0.68).multiplyScalar(0.12 + 0.55 * day * (1 - 0.4 * w.storm)).add(new THREE.Vector3(0.16, 0.14, 0.12).multiplyScalar(this.city.night));
    const windX = Math.sin(w.windDir) * w.wind * 6, windZ = Math.cos(w.windDir) * w.wind * 6;
    this.wind.set(windX, 0, windZ);
    this.rain.count = Math.round(16000 * PRESETS[this.appliedQuality ?? 'medium'].rain);
    const at = this.player?.position ?? eye;
    this.rain.set(dt, r, this.rainLight, this.wind, this.player?.flying || this.player?.state === 'air' ? this.player.velocity : _still, at, (x, z) => this.city.collision.floorAt(x, z, at.y + 3));
    return r;
  }

  private titleFrame(dt: number) {
    this.titleT += dt;
    this.advanceTime(dt * 0.2);
    this.weather.update(dt, 0);
    const sp = this.spawn, cam = this.city.camera;
    // a slow drift beside the rooftop, looking out over Shinjuku in the rain
    const a = this.titleT * 0.02;
    cam.position.set(sp.x + Math.sin(sp.heading + 2.6 + a) * 22, sp.y + 9 + Math.sin(this.titleT * 0.1) * 0.6, sp.z + Math.cos(sp.heading + 2.6 + a) * 22);
    const look = new THREE.Vector3(sp.x + Math.sin(sp.heading) * 400, sp.y + 30, sp.z + Math.cos(sp.heading) * 400);
    cam.lookAt(look);
    cam.updateMatrixWorld();
    this.posePlayer(dt);
    this.applyWeather(dt, cam.position);
    this.city.update(dt, new THREE.Vector3(sp.x, sp.y, sp.z));
    this.city.render(dt);
  }

  private playFrame(dt: number) {
    const input = this.input, p = this.player, cam = this.cam, w = this.weather;
    if (!this.paused) {
      this.advanceTime(dt);
      w.update(dt, p.position.y);
      // keys that are not movement
      if (input.hit('camera')) { const m = cam.cycleMode(); this.ui.hint(`카메라 · ${{ follow: '기본', wide: '와이드', close: '근접' }[m]}`, 2); }
      if (input.hit('weather')) {
        w.next();
        this.settings.weatherPhase = w.target.name;
        this.ui.toast(w.target.label, '날씨가 바뀝니다 · THE WEATHER TURNS', 3);
      }
      if (input.hit('hud')) this.ui.toggleHud();
      if (input.hit('pause') && !this.input.locked) this.pause();
      const sens = this.settings.sensitivity;
      // free look (hold the right mouse button or Alt): the view roams, the flight keeps the course it had;
      // on release the view eases back and the steering is handed back to it
      const looking = input.held('look') && p.flying;
      if (looking && !this.steer.held) { this.steer.held = true; this.steer.yaw = cam.yaw; this.steer.pitch = cam.pitch; }
      if (!looking && this.steer.held) {
        const d = Math.atan2(Math.sin(this.steer.yaw - cam.yaw), Math.cos(this.steer.yaw - cam.yaw));
        const k = 1 - Math.exp(-dt * 6);
        cam.yaw += d * k; cam.pitch += (this.steer.pitch - cam.pitch) * k;
        if (Math.abs(d) < 0.03 && Math.abs(this.steer.pitch - cam.pitch) < 0.03) this.steer.held = false;
      }
      const pin: PlayerInput = {
        forward: input.axis('back', 'forward'), right: input.axis('left', 'right'),
        up: input.held('up'), down: input.held('down'), boost: input.held('boost'),
        takeoff: input.hit('takeoff'), sit: input.hit('sit'), lie: input.hit('lie'),
        yaw: this.steer.held ? this.steer.yaw : cam.yaw, pitch: this.steer.held ? this.steer.pitch : cam.pitch,
        freeLook: this.steer.held,
      };
      p.update(dt, pin, w.ability());
      this.reactToEvents();
      const invert = this.settings.invertY ? -1 : 1;
      cam.update(dt, {
        body: p.position, velocity: p.velocity, flying: p.flying || p.state === 'air',
        resting: p.state === 'sit' || p.state === 'lie' ? p.state : null, maxSpeed: p.maxSpeed,
        yawRate: p.yawRate, accel: p.accelLong, hips: this.character.hips,
        mouseDX: input.mouseDX * sens, mouseDY: input.mouseDY * sens * invert, wheel: input.wheel,
        idleMs: performance.now() - input.lastMouse, freeLook: this.steer.held,
      });
    }
    this.posePlayer(dt);
    const eye = this.city.camera.position;
    const rainHere = this.applyWeather(dt, eye);
    this.city.update(dt, p.position);
    this.city.render(dt);
    const q = this.auto.update(dt);
    if (q) { this.settings.quality = q; this.applyQuality(q); }

    // clouds: entering, and breaking through
    const ws = w.state;
    const inCloud = smooth(eye.y, ws.base, ws.base + 80) * (1 - smooth(eye.y, ws.top - 60, ws.top + 40)) * smooth(ws.cover, 0.4, 0.75);
    const above = eye.y > ws.top + 20 && ws.cover > 0.4;
    if (above && !this.aboveClouds) { this.aboveClouds = true; this.swell = 1; this.ui.toast('雲の上', '구름 위 · ABOVE THE CLOUDS', 6); this.audio.cue('clouds'); }
    // breaking through: the light swells and settles over a few seconds
    this.swell = Math.max(0, this.swell - dt / 7);
    const sw = this.swell * this.swell * (3 - 2 * this.swell);
    this.city.lightBoost = 1 + 0.22 * sw;
    this.city.bloomScale = this.city.bloomBase * (1 + 1.1 * sw);
    this.city.hazeScale = 1 - 0.7 * THREE.MathUtils.smoothstep(eye.y, ws.top - 50, ws.top + 150);
    if (!above && eye.y < ws.top - 80) this.aboveClouds = false;
    if (inCloud > 0.6 && !this.inCloudShown) { this.inCloudShown = true; this.ui.hint('구름 속 · 계속 상승하면 구름 위로 나갑니다', 4); }
    if (eye.y < ws.base - 50) this.inCloudShown = false;

    // sound: how close the walls are to either side (a few rays, a few times a second)
    this.walls.t -= dt;
    if (this.walls.t < 0 && p.flying) {
      this.walls.t = 0.12;
      const c = this.city.collision, hd = p.heading, y = p.position.y + 0.9;
      const probe = (sx: number) => { const dx = Math.cos(hd) * sx, dz = -Math.sin(hd) * sx; return 1 - c.raycast(p.position.x, y, p.position.z, dx, 0, dz, 14, 0.2) / 14; };
      this.walls.l = probe(1); this.walls.r = probe(-1);
    } else if (!p.flying) { this.walls.l = this.walls.r = 0; }
    const near = p.state === 'ground' || p.resting ? 1 : clamp(1 - p.altitudeAboveGround / 6, 0, 1);
    this.audio.update(dt, {
      rain: rainHere, speed: p.speed, maxSpeed: p.maxSpeed, altitude: Math.max(0, eye.y - this.city.ground(eye.x, eye.z)),
      inCloud, aboveClouds: smooth(eye.y, ws.top - 40, ws.top + 120) * smooth(ws.cover, 0.4, 0.7), storm: ws.storm, resting: p.resting, night: this.city.night, nearSurface: near,
      turn: THREE.MathUtils.clamp(p.yawRate / 1.2, -1, 1), wallLeft: this.walls.l, wallRight: this.walls.r,
    });

    // weather toasts
    const label = labelFor(ws.rain, ws.cover);
    if (label !== this.lastPhase) {
      if (this.lastPhase) this.ui.toast(label, this.phaseNote(ws.rain), 4);
      this.lastPhase = label;
    }
    // HUD
    this.ui.setRestMode(p.resting && p.stateTime > 1.5);
    const hh = Math.floor(this.settings.hour), mm = Math.floor((this.settings.hour % 1) * 60);
    this.ui.updateHud({ weather: label, rain: ws.rain, cover: ws.cover, alt: p.position.y, speed: p.speed, power: w.power / 0.95, clock: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}` });
    if (this.showDebug) {
      const st = this.city.stats(), ri = this.renderer.info.render;
      this.ui.debug(`${this.fps.toFixed(0)} fps · ${this.appliedQuality}\n${ri.calls} draws · ${(ri.triangles / 1e6).toFixed(2)}M tris\nstate ${p.state} · power ${w.power.toFixed(2)} · ceiling ${w.ability().ceiling.toFixed(0)} m\nrain ${ws.rain.toFixed(2)} · wet ${ws.wet.toFixed(2)} · cloud ${ws.base.toFixed(0)}–${ws.top.toFixed(0)} m\ntiles ${st.tiles}/${st.total} · ${p.position.x.toFixed(0)}, ${p.position.y.toFixed(0)}, ${p.position.z.toFixed(0)}`);
    }
  }

  toggleDebug() { this.showDebug = !this.showDebug; if (!this.showDebug) this.ui.debug(null); }

  private phaseNote(rain: number) {
    if (rain > 0.82) return '폭우 · 구름 위까지 날 수 있습니다';
    if (rain > 0.55) return '강한 비 · 구름 속으로 오를 수 있습니다';
    if (rain > 0.22) return '약한 비 · 몸이 가벼워집니다';
    return '비가 약해지면 낮게 날게 됩니다';
  }

  private reactToEvents() {
    const p = this.player;
    for (const e of p.events) {
      if (e === 'takeoff' || e === 'catch') {
        this.audio.cue('takeoff');
        if (!this.hints.flown) { this.hints.flown = true; this.ui.hint('<kbd>Space</kbd> 상승 · <kbd>Ctrl</kbd> 하강 · <kbd>Shift</kbd> 가속 · 마우스로 방향', 8); }
      }
      if (e === 'land') { this.audio.cue('land'); this.landT = 0; const c = this.character.profile.clips; if (c.land) this.character.playOnce(c.land, this.character.profile.landAt ?? 0); }
      if (e === 'takeoff-prep') { const c = this.character.profile.clips; if (c.jump) this.character.playOnce(c.jump, 0.05); }
      if (e === 'bump') this.audio.cue('bump');
      if ((e.endsWith('>sit') || e.endsWith('>lie')) && !this.hints.rested) { this.hints.rested = true; this.ui.hint('감상 모드 · 아무 이동 키나 <kbd>F</kbd>로 일어납니다', 5); }
    }
    if (p.boosting && !this.hints.boosted) this.hints.boosted = true;
  }

  /** The character model follows the body: position, facing, lean, bank, and the pose for the state. */
  private posePlayer(dt: number) {
    const ch = this.character, p = this.player, prof = ch.profile, C = prof.clips;
    if (!p) return;
    ch.root.position.copy(p.position);
    ch.root.rotation.set(0, p.heading, 0);
    const resting = p.resting ? 1 : 0, lying = p.state === 'lie' ? 1 : 0;
    this.restBlend = lerp(this.restBlend, resting, 1 - Math.exp(-dt * 2.6));
    this.lieBlend = lerp(this.lieBlend, lying, 1 - Math.exp(-dt * 2.2));
    this.landT += dt;
    const hv = p.horizontalSpeed, ab = this.weather.ability();
    const s = p.flying ? THREE.MathUtils.clamp((hv - FLIGHT.hoverSpeed) / Math.max(1, ab.cruiseSpeed - FLIGHT.hoverSpeed), 0, 1) : 0;
    this.hoverBlend = lerp(this.hoverBlend, p.flying && ch.hasClip(C.hover) ? 1 - s : 0, 1 - Math.exp(-dt * 3));
    // attitude: the lying body is turned down onto its back unless its clip lies down by itself
    const pitch = prof.lieFromClip ? p.pitch * (1 - this.lieBlend) : lerp(p.pitch, -Math.PI / 2, this.lieBlend);
    ch.pivot.rotation.set(pitch, p.bank * Math.sin(pitch), p.bank * Math.cos(pitch), 'XYZ');
    // crouching (before a take-off, at a touchdown) lowers the hips — unless a clip does it; sitting and lying
    // bring the body to the floor, a hover clip that lifts the hips is brought back down
    const clipCrouch = ch.hasClip(C.jump);
    const prep = p.state === 'takeoff' && !clipCrouch ? THREE.MathUtils.smoothstep(p.stateTime, 0, FLIGHT.takeoffPrep * 0.7) : 0;
    const dip = ch.hasClip(C.land) ? 0 : Math.max(0, 1 - this.landT / 0.55) * THREE.MathUtils.clamp(p.landingSpeed / 4, 0.35, 1);
    const crouch = Math.max(prep, Math.sin(Math.min(1, this.landT / 0.55) * Math.PI) * dip);
    const o = prof.offsets;
    const sitDrop = prof.sitUpperFromClip ? o.sit : 0.13 - ch.hips, lieDrop = prof.lieFromClip ? o.lie : 0.12 - ch.hips;
    ch.pivot.position.y = ch.hips - 0.32 * crouch + sitDrop * this.restBlend * (1 - this.lieBlend) + lieDrop * this.lieBlend + o.hover * this.hoverBlend;
    if (p.flying) {
      const boost = THREE.MathUtils.clamp((hv - ab.cruiseSpeed) / Math.max(1, ab.maxSpeed - ab.cruiseSpeed), 0, 1);
      const flare = p.state === 'landing' ? 1 - THREE.MathUtils.smoothstep(p.altitudeAboveGround, 1.2, 6) : 0;
      // slow: the floating clip (mocap) or the procedural hover; faster: the flight poses
      const hoverPose = ch.hasClip(C.hover) ? 0 : (1 - s);
      ch.setPoses({ hover: hoverPose * (1 - flare), fly: s * (1 - boost) * (1 - flare), glide: s * boost * (1 - flare), flare });
      ch.setClips(ch.hasClip(C.hover) ? { [C.hover!]: 1 } : { [C.idle]: 1 });
      ch.setPoseParams({
        turn: THREE.MathUtils.clamp(p.yawRate / 1.2, -1, 1),
        climb: THREE.MathUtils.clamp(p.climbAngle / 0.8, -1, 1),
        brake: THREE.MathUtils.clamp(-p.accelLong / 6, 0, 1),
        push: THREE.MathUtils.clamp(p.accelLong / 5, 0, 1),
        speed: THREE.MathUtils.clamp(p.speed / Math.max(1, ab.maxSpeed), 0, 1),
        rise: THREE.MathUtils.clamp(p.velocity.y / 4, -1, 1) * (1 - s),
      });
      ch.poseRate = 3.5;
    } else if (p.state === 'takeoff') {
      if (clipCrouch) { ch.setPoses({}); ch.setClips({ [C.jump!]: 1 }); ch.poseRate = 8; }
      else { ch.setPoses({ crouch: 1 }); ch.poseRate = 10; }
    } else if (p.state === 'sit') {
      if (prof.sitUpperFromClip && ch.hasClip(C.sitting)) { ch.setPoses({ sitLegs: 1 }); ch.setClips({ [C.sitting!]: 1 }); }
      else ch.setPoses({ sit: 1 });
      ch.poseRate = 2.2;
    } else if (p.state === 'lie') {
      if (prof.lieFromClip && ch.hasClip(C.lie)) { ch.setPoses({}); ch.setClips({ [C.lie!]: 1 }); }
      else ch.setPoses({ lie: 1 });
      ch.poseRate = 1.8;
    } else if (p.state === 'air') { ch.setPoses({}); ch.setClips({ [C.fall]: 1 }); ch.poseRate = 4; }
    else {
      ch.setPoses(crouch > 0.02 ? { crouch } : {});
      ch.poseRate = 7;
      // just landed: the landing clip, then the walk cycle takes over
      const landing = ch.hasClip(C.land) && this.landT < 0.7 ? 1 - THREE.MathUtils.smoothstep(this.landT, 0.4, 0.7) : 0;
      const walk = THREE.MathUtils.clamp(hv / 1.4, 0, 1), run = THREE.MathUtils.clamp((hv - 1.8) / 2.2, 0, 1);
      const sprint = C.sprint ? THREE.MathUtils.clamp((hv - 4.2) / 1.2, 0, 1) : 0;
      const idleW = (1 - walk) * (1 - landing);
      const w: Record<string, number> = { [C.idle]: idleW * 0.6, [C.walk]: walk * (1 - run) * (1 - landing), [C.run]: run * (1 - sprint) * (1 - landing) };
      if (C.idleAlt && ch.hasClip(C.idleAlt)) w[C.idleAlt] = idleW * 0.4; else w[C.idle] = idleW;
      if (C.sprint) w[C.sprint] = sprint * (1 - landing);
      if (landing > 0) w[C.land!] = landing;
      ch.setClips(w);
      ch.setClipSpeed(C.walk, THREE.MathUtils.clamp(hv / prof.clipSpeed.walk, 0.6, 1.5));
      ch.setClipSpeed(C.run, THREE.MathUtils.clamp(hv / prof.clipSpeed.run, 0.7, 1.4));
      if (C.sprint) ch.setClipSpeed(C.sprint, THREE.MathUtils.clamp(hv / (prof.clipSpeed.sprint ?? 5.5), 0.7, 1.3));
    }
    // the air against the body: its own motion and the wind
    const rel = new THREE.Vector3().copy(this.wind).sub(p.velocity);
    ch.update(dt, rel, this.weather.state.wet * (this.city.camera.position.y < this.weather.state.base ? 1 : 0.6));
  }
}
