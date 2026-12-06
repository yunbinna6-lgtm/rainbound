// The game: owns the city, the player, the camera, the weather, the sound and the screens, and runs the frame.
import * as THREE from 'three';
import { CityWorld } from '../city/CityWorld';
import { Character } from '../character/Character';
import { Player, type PlayerInput } from '../player/Player';
import { FlightCamera } from '../camera/FlightCamera';
import { Weather, labelFor } from '../weather/Weather';
import { RainEffect } from '../weather/RainEffect';
import { AudioEngine } from '../audio/AudioEngine';
import { Input } from '../core/Input';
import { UI } from '../ui/UI';
import { PRESETS, AutoQuality, guessQuality, type QualityName } from '../core/Quality';
import { loadSettings, saveSettings, type Settings } from '../core/Settings';
import { CAMERA, FLIGHT } from '../config/flight';
import { findRooftop, SPAWN } from './spawn';

type Mode = 'loading' | 'title' | 'play';
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly city: CityWorld;
  readonly character = new Character();
  player!: Player;
  cam!: FlightCamera;
  readonly weather = new Weather();
  readonly audio = new AudioEngine();
  readonly input: Input;
  readonly ui: UI;
  readonly settings: Settings;
  private rain!: RainEffect;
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
    this.rain = new RainEffect(city.camera);
    city.addOverlayEffect(this.rain);
    this.ui.setCredits('PLATEAU (MLIT) · GSI · © OpenStreetMap contributors · Procedural Tokyo');
    // the weather starts in a steady rain at dusk
    this.weather.set(this.settings.weatherPhase);
    this.weather.auto = this.settings.weatherAuto;
    const s = this.weather.state;
    Object.assign(s, { rain: 0.66, cover: 0.92, wet: 0.85, storm: 0.4 });
    this.weather.power = 0.62;
    this.ui.progress(0.82, 'character');
    await this.character.load('models/hero.glb');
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
    if (s.quality !== this.auto.current || !s.autoQuality) { this.auto.current = s.quality; this.applyQuality(s.quality); }
    this.weather.auto = s.weatherAuto;
    this.audio.setVolumes(s.music, s.ambience);
    saveSettings(s);
  }
  private appliedQuality: QualityName | null = null;
  private applyQuality(q: QualityName) {
    if (q === this.appliedQuality) return;
    this.appliedQuality = q;
    this.city.setQuality(PRESETS[q]);
  }

  // ---------------------------------------------------------------- frame
  private frame() {
    const now = performance.now(), dt = Math.min((now - this.last) / 1000, 0.1);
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
    this.rainLight.set(0.5, 0.55, 0.62).multiplyScalar(0.05 + 0.4 * day * (1 - 0.5 * w.storm)).add(new THREE.Vector3(0.09, 0.08, 0.07).multiplyScalar(this.city.night));
    const windX = Math.sin(w.windDir) * w.wind * 6, windZ = Math.cos(w.windDir) * w.wind * 6;
    this.wind.set(windX, 0, windZ);
    this.rain.set(dt, r * PRESETS[this.appliedQuality ?? 'medium'].rain, this.rainLight, windX, windZ, this.player?.velocity ?? new THREE.Vector3());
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
      const pin: PlayerInput = {
        forward: input.axis('back', 'forward'), right: input.axis('left', 'right'),
        up: input.held('up'), down: input.held('down'), boost: input.held('boost'),
        takeoff: input.hit('takeoff'), sit: input.hit('sit'), lie: input.hit('lie'),
        yaw: cam.yaw, pitch: cam.pitch,
      };
      p.update(dt, pin, w.ability());
      this.reactToEvents();
      cam.freeLook = p.state === 'lie';
      const idle = performance.now() - input.lastMouse;
      const targetHeight = lerp(CAMERA.targetHeight, 0.55, this.lieBlend) - 0.4 * this.restBlend * (1 - this.lieBlend);
      cam.update(dt, p.position, p.velocity, p.heading, p.flying, p.maxSpeed, input.mouseDX * sens, input.mouseDY * sens * (this.settings.invertY ? -1 : 1), input.wheel, idle, targetHeight);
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
    if (above && !this.aboveClouds) { this.aboveClouds = true; this.ui.toast('雲の上', '구름 위 · ABOVE THE CLOUDS', 5); this.audio.cue('clouds'); }
    if (!above && eye.y < ws.top - 80) this.aboveClouds = false;
    if (inCloud > 0.6 && !this.inCloudShown) { this.inCloudShown = true; this.ui.hint('구름 속 · 계속 상승하면 구름 위로 나갑니다', 4); }
    if (eye.y < ws.base - 50) this.inCloudShown = false;

    // sound
    const near = p.state === 'ground' || p.resting ? 1 : clamp(1 - p.altitudeAboveGround / 6, 0, 1);
    this.audio.update(dt, {
      rain: rainHere, speed: p.speed, maxSpeed: p.maxSpeed, altitude: Math.max(0, eye.y - this.city.ground(eye.x, eye.z)),
      inCloud, aboveClouds: smooth(eye.y, ws.top - 40, ws.top + 120) * smooth(ws.cover, 0.4, 0.7), storm: ws.storm, resting: p.resting, night: this.city.night, nearSurface: near,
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
      if (e === 'land') this.audio.cue('land');
      if (e === 'bump') this.audio.cue('bump');
      if ((e.endsWith('>sit') || e.endsWith('>lie')) && !this.hints.rested) { this.hints.rested = true; this.ui.hint('감상 모드 · 아무 이동 키나 <kbd>F</kbd>로 일어납니다', 5); }
    }
    if (p.boosting && !this.hints.boosted) this.hints.boosted = true;
  }

  /** The character model follows the body: position, facing, lean, bank, and the pose for the state. */
  private posePlayer(dt: number) {
    const ch = this.character, p = this.player;
    if (!p) return;
    ch.root.position.copy(p.position);
    ch.root.rotation.set(0, p.heading, 0);
    const resting = p.resting ? 1 : 0, lying = p.state === 'lie' ? 1 : 0;
    this.restBlend = lerp(this.restBlend, resting, 1 - Math.exp(-dt * 3.5));
    this.lieBlend = lerp(this.lieBlend, lying, 1 - Math.exp(-dt * 3));
    const pitch = lerp(p.pitch, -Math.PI / 2, this.lieBlend);
    ch.pivot.rotation.set(pitch, p.bank * Math.sin(pitch), p.bank * Math.cos(pitch), 'XYZ');
    // sitting lowers the hips to the floor; lying lays the back on it
    ch.pivot.position.y = ch.hips + (0.13 - ch.hips) * this.restBlend * (1 - this.lieBlend) + (0.12 - ch.hips) * this.lieBlend;
    const hv = p.horizontalSpeed;
    if (p.flying) {
      const s = clamp((hv - FLIGHT.hoverSpeed) / Math.max(1, this.weather.ability().cruiseSpeed - FLIGHT.hoverSpeed), 0, 1);
      const boost = p.boosting ? clamp((hv - this.weather.ability().cruiseSpeed) / 4, 0, 1) : 0;
      ch.setPoses({ hover: 1 - s, fly: s * (1 - boost), glide: s * boost });
      ch.setClips({ idle: 1 });
    } else if (p.state === 'sit') { ch.setPoses({ sit: 1 }); }
    else if (p.state === 'lie') { ch.setPoses({ lie: 1 }); }
    else if (p.state === 'air') { ch.setPoses({}); ch.setClips({ fall: 1 }); }
    else {
      ch.setPoses({});
      const walk = clamp(hv / 1.4, 0, 1), run = clamp((hv - 1.6) / 2.4, 0, 1);
      ch.setClips({ idle: 1 - walk, walk: walk * (1 - run), run: run });
      ch.setClipSpeed('walk', clamp(hv / 1.35, 0.6, 1.6));
      ch.setClipSpeed('run', clamp(hv / 3.9, 0.7, 1.4));
    }
    // the air against the body: its own motion and the wind
    const rel = new THREE.Vector3().copy(this.wind).sub(p.velocity);
    ch.update(dt, rel, this.weather.state.wet * (this.city.camera.position.y < this.weather.state.base ? 1 : 0.6));
  }
}
