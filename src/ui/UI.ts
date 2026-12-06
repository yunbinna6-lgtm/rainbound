// The game's screens: title (over the live, rainy city), HUD, pause, settings with the controls, toasts.
// Plain DOM: nothing here needs a framework, and nothing here touches the 3D scene.
import { QUALITY_NAMES, QUALITY_LABELS, PRESETS, type QualityName } from '../core/Quality';
import { CYCLE } from '../weather/Weather';
import type { Settings } from '../core/Settings';

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, html = '') => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (html) el.innerHTML = html;
  return el;
};

const ICONS: Record<string, string> = {
  clear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M7 18h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6-1.3A4.3 4.3 0 0 0 7 18z"/></svg>',
  rain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M7 14h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6-1.3A4.3 4.3 0 0 0 7 14z"/><path d="M9 17l-1 3M13 17l-1 3M17 17l-1 3"/></svg>',
  storm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M7 13h10.5a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6-1.3A4.3 4.3 0 0 0 7 13z"/><path d="M8 16l-1.2 3.5M11 16l-1.2 3.5M14 16l-1.2 3.5M17 16l-1.2 3.5M8.5 21.5l-.4 1"/></svg>',
};

export const CONTROLS: [string, string][] = [
  ['W A S D', '지상 이동 · 비행'],
  ['마우스', '시점 · 방향 조절'],
  ['Space', '상승 (지상: 점프)'],
  ['Ctrl', '하강'],
  ['Shift', '가속 · 달리기'],
  ['우클릭 / Alt (누른 채)', '자유 시점 (비행 방향 유지)'],
  ['F', '이륙 · 착지'],
  ['E', '앉기 · 휴식'],
  ['Q', '누워서 하늘 보기'],
  ['C', '카메라 모드'],
  ['스크롤', '카메라 거리'],
  ['R', '날씨 변경'],
  ['H', 'HUD 숨기기'],
  ['Esc', '일시정지'],
];

export interface UIHandlers {
  onPlay(): void;
  onResume(): void;
  onSettingsChange(s: Settings): void;
  onWeatherPhase(name: string): void;
}

export class UI {
  readonly root: HTMLElement;
  private title!: HTMLElement;
  private hud!: HTMLElement;
  private pause!: HTMLElement;
  private settingsEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private debugEl!: HTMLElement;
  private hintEl!: HTMLElement;
  private els: Record<string, HTMLElement> = {};
  private hudHidden = false;
  private rest = false;
  private hintTimer = 0;
  private toastTimer = 0;
  private settingsFrom: 'title' | 'pause' = 'title';

  constructor(parent: HTMLElement, private settings: Settings, private handlers: UIHandlers) {
    this.root = parent;
    this.buildTitle();
    this.buildHud();
    this.buildPause();
    this.buildSettings();
    this.toastEl = h('div', { id: 'toast' });
    this.debugEl = h('div', { id: 'debug', class: 'hidden' });
    parent.append(this.toastEl, this.debugEl);
  }

  // ---------------------------------------------------------------- title
  private buildTitle() {
    const t = this.title = h('div', { id: 'title' });
    t.innerHTML = `
      <div class="jp">雨が降ると、僕は空を飛ぶ。</div>
      <h1>RAINBOUND</h1>
      <div class="en">When it rains, I fly.</div>
      <div class="actions">
        <button class="btn primary" id="play" disabled>PLAY</button>
        <button class="btn" id="title-settings">설정</button>
      </div>
      <div id="loading"><div class="bar"><div class="fill"></div></div><div class="step">loading</div></div>`;
    const credit = h('div', { id: 'credit-line' });
    this.els.credit = credit;
    this.root.append(t, credit);
    t.querySelector('#play')!.addEventListener('click', () => this.handlers.onPlay());
    t.querySelector('#title-settings')!.addEventListener('click', () => this.openSettings('title'));
  }
  progress(fraction: number, step: string) {
    (this.title.querySelector('#loading .fill') as HTMLElement).style.width = `${Math.round(fraction * 100)}%`;
    (this.title.querySelector('#loading .step') as HTMLElement).textContent = step;
  }
  ready() {
    const play = this.title.querySelector('#play') as HTMLButtonElement;
    play.disabled = false;
    play.focus();
    this.title.querySelector('#loading')!.classList.add('hidden');
  }
  hideTitle() {
    this.title.classList.add('fade');
    this.els.credit.style.opacity = '0.6';
    setTimeout(() => this.title.classList.add('hidden'), 1700);
  }
  setCredits(text: string) { this.els.credit.textContent = text; }

  // ---------------------------------------------------------------- hud
  private buildHud() {
    const d = this.hud = h('div', { id: 'hud', class: 'off' });
    d.innerHTML = `
      <div class="panel">
        <div class="weather"><span class="icon"></span><span class="label"></span></div>
        <div class="row">
          <div class="stat"><span class="v alt">0<small>m</small></span><span class="k">고도 ALT</span></div>
          <div class="stat"><span class="v spd">0<small>km/h</small></span><span class="k">속도 SPD</span></div>
        </div>
        <div class="stat power"><span class="k">비행 능력 FLIGHT</span><div class="track"><div class="fill"></div></div></div>
      </div>
      <div class="clock"><div class="t"></div><div class="place">SHINJUKU · TOKYO</div></div>
      <div class="hint gone"></div>`;
    this.hintEl = d.querySelector('.hint') as HTMLElement;
    for (const k of ['label', 'icon', 'alt', 'spd', 'fill', 't']) this.els[k] = d.querySelector('.' + k) as HTMLElement;
    this.root.append(d);
  }

  showHud(on: boolean) { this.hud.classList.toggle('off', !on || this.hudHidden || this.rest); }
  toggleHud() { this.hudHidden = !this.hudHidden; this.showHud(true); return !this.hudHidden; }
  /** sitting or lying: the HUD goes away by itself (the view is the point) */
  setRestMode(on: boolean) { if (on !== this.rest) { this.rest = on; this.showHud(true); } }

  updateHud(v: { weather: string; rain: number; cover: number; alt: number; speed: number; power: number; clock: string }) {
    this.els.label.textContent = v.weather;
    const icon = v.rain > 0.8 ? 'storm' : v.rain > 0.05 ? 'rain' : v.cover > 0.45 ? 'cloud' : 'clear';
    if (this.els.icon.dataset.icon !== icon) { this.els.icon.innerHTML = ICONS[icon]; this.els.icon.dataset.icon = icon; }
    this.els.alt.innerHTML = `${Math.round(v.alt)}<small>m</small>`;
    this.els.spd.innerHTML = `${Math.round(v.speed * 3.6)}<small>km/h</small>`;
    this.els.fill.style.width = `${Math.round(Math.min(1, v.power) * 100)}%`;
    this.els.t.textContent = v.clock;
  }

  hint(html: string, seconds = 6) {
    this.hintEl.innerHTML = html;
    this.hintEl.classList.remove('gone');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hintEl.classList.add('gone'), seconds * 1000);
  }

  toast(text: string, sub = '', seconds = 4) {
    this.toastEl.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), seconds * 1000);
  }

  debug(text: string | null) {
    this.debugEl.classList.toggle('hidden', text == null);
    if (text != null) this.debugEl.textContent = text;
  }

  // ---------------------------------------------------------------- pause
  private buildPause() {
    const p = this.pause = h('div', { class: 'overlay hidden', id: 'pause' });
    p.innerHTML = `<div class="pause-menu">
      <h2>PAUSED</h2>
      <button class="btn primary" id="resume">계속하기</button>
      <button class="btn" id="pause-settings">설정 · 조작법</button>
    </div>`;
    p.querySelector('#resume')!.addEventListener('click', () => this.handlers.onResume());
    p.querySelector('#pause-settings')!.addEventListener('click', () => this.openSettings('pause'));
    this.root.append(p);
  }
  showPause(on: boolean) { this.pause.classList.toggle('hidden', !on); if (!on) this.settingsEl.classList.add('hidden'); }
  get paused() { return !this.pause.classList.contains('hidden') || !this.settingsEl.classList.contains('hidden'); }

  // ---------------------------------------------------------------- settings
  private buildSettings() {
    const s = this.settingsEl = h('div', { class: 'overlay hidden', id: 'settings' });
    const sheet = h('div', { class: 'sheet' });
    sheet.innerHTML = `
      <h2>설정</h2><div class="sub">SETTINGS</div>
      <h3>그래픽 Graphics</h3>
      <div class="grid">
        <label>품질</label><div class="seg" id="q-seg"></div>
        <label>자동 조절</label><div class="seg" id="auto-seg"><button data-v="on">켜기</button><button data-v="off">끄기</button></div>
        <label>목표 프레임</label><div class="seg" id="fps-seg"><button data-v="0">60fps 이상</button><button data-v="30">30fps 시네마틱</button></div>
      </div>
      <h3>세부 그래픽 Details <button class="btn" id="gfx-reset" style="padding:3px 12px;font-size:11px;margin-left:10px">프리셋 값으로</button></h3>
      <div class="grid">
        <label>렌더 해상도</label><input type="range" id="g-scale" min="0.5" max="2" step="0.05" />
        <label>그림자</label><div class="seg" id="g-shadows"><button data-v="0">끄기</button><button data-v="1024">낮음</button><button data-v="2048">보통</button><button data-v="4096">높음</button></div>
        <label>구름</label><div class="seg" id="g-clouds"><button data-v="low">Low</button><button data-v="medium">Medium</button><button data-v="high">High</button><button data-v="ultra">Ultra</button></div>
        <label>앰비언트 오클루전</label><div class="seg" id="g-ao"><button data-v="on">켜기</button><button data-v="off">끄기</button></div>
        <label>반사 (창문·젖은 길)</label><div class="seg" id="g-refl"><button data-v="on">켜기</button><button data-v="off">끄기</button></div>
        <label>수면 반사</label><div class="seg" id="g-mirror"><button data-v="on">켜기</button><button data-v="off">끄기</button></div>
        <label>블룸</label><input type="range" id="g-bloom" min="0" max="3.5" step="0.05" />
        <label>행인</label><input type="range" id="g-people" min="0" max="1" step="0.05" />
        <label>자동차</label><input type="range" id="g-cars" min="0" max="900" step="10" />
      </div>
      <h3>사운드 Sound</h3>
      <div class="grid">
        <label>배경 음악</label><input type="range" id="music" min="0" max="1" step="0.01" />
        <label>환경음</label><input type="range" id="ambience" min="0" max="1" step="0.01" />
      </div>
      <h3>날씨 · 시간 Weather &amp; time</h3>
      <div class="grid">
        <label>날씨 흐름</label><div class="seg" id="wauto-seg"><button data-v="on">자동 변화</button><button data-v="off">고정</button></div>
        <label>지금 날씨</label><div class="seg" id="phase-seg"></div>
        <label>시각</label><input type="range" id="hour" min="0" max="24" step="0.05" />
        <label>시간 흐름</label><div class="seg" id="tspeed-seg"><button data-v="0">멈춤</button><button data-v="0.1">느리게</button><button data-v="0.25">보통</button><button data-v="1">빠르게</button></div>
      </div>
      <h3>조작 Controls</h3>
      <div class="grid">
        <label>마우스 감도</label><input type="range" id="sens" min="0.4" max="2.2" step="0.05" />
        <label>상하 반전</label><div class="seg" id="invert-seg"><button data-v="off">끄기</button><button data-v="on">켜기</button></div>
      </div>
      <div class="keys" style="margin-top:16px">${CONTROLS.map(([k, v]) => `<div><span>${v}</span><span><kbd>${k}</kbd></span></div>`).join('')}</div>
      <h3>Credits</h3>
      <div class="credits">
        City: <a href="https://github.com/jeantimex/tokyo" target="_blank" rel="noopener">Procedural Tokyo</a> (MIT) ·
        3D city model: Project PLATEAU (MLIT) · Elevation &amp; aerial photos: GSI Japan · Roads, rails, places: © OpenStreetMap contributors (ODbL) ·
        Sky &amp; clouds: <a href="https://github.com/takram-design-engineering/three-geospatial" target="_blank" rel="noopener">takram three-geospatial</a> (MIT) ·
        Textures: Poly Haven (CC0) · Character: MakeHuman assets (CC0) via kblood/CharacterCreator · Sound &amp; music: generated in the browser.
      </div>
      <div class="row-buttons"><button class="btn primary" id="settings-done">닫기</button></div>`;
    s.append(sheet);
    this.root.append(s);
    const seg = (id: string, items: [string, string][], get: () => string, set: (v: string) => void) => {
      const el = sheet.querySelector('#' + id) as HTMLElement;
      if (items.length) el.innerHTML = items.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('');
      const paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === get()));
      el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; set(b.dataset.v!); paint(); this.changed(); });
      paint();
      this.repaint.push(paint);
    };
    const st = this.settings;
    seg('q-seg', QUALITY_NAMES.map((q) => [q, QUALITY_LABELS[q]]), () => st.quality, (v) => { st.quality = v as QualityName; st.autoQuality = false; st.gfx = {}; setTimeout(() => this.refreshSettings()); });
    seg('auto-seg', [], () => (st.autoQuality ? 'on' : 'off'), (v) => { st.autoQuality = v === 'on'; });
    seg('wauto-seg', [], () => (st.weatherAuto ? 'on' : 'off'), (v) => { st.weatherAuto = v === 'on'; });
    seg('phase-seg', CYCLE.map((c) => [c.name, c.label]), () => st.weatherPhase, (v) => { st.weatherPhase = v; this.handlers.onWeatherPhase(v); });
    seg('tspeed-seg', [], () => String(st.timeSpeed), (v) => { st.timeSpeed = Number(v); });
    seg('invert-seg', [], () => (st.invertY ? 'on' : 'off'), (v) => { st.invertY = v === 'on'; });
    const range = (id: string, get: () => number, set: (v: number) => void) => {
      const el = sheet.querySelector('#' + id) as HTMLInputElement;
      el.value = String(get());
      el.addEventListener('input', () => { set(Number(el.value)); this.changed(); });
      this.repaint.push(() => { el.value = String(get()); });
    };
    // per-feature graphics: read the override or else the preset's value; a change stops the auto stepping
    const P = () => PRESETS[st.quality];
    const gset = <K extends keyof Settings['gfx']>(k: K, v: Settings['gfx'][K]) => { st.gfx[k] = v; st.autoQuality = false; };
    seg('fps-seg', [], () => String(st.fpsCap), (v) => { st.fpsCap = Number(v); });
    seg('g-shadows', [], () => String(st.gfx.shadows ?? P().shadows), (v) => gset('shadows', Number(v)));
    seg('g-clouds', [], () => st.gfx.clouds ?? P().clouds, (v) => gset('clouds', v as 'low'));
    seg('g-ao', [], () => ((st.gfx.ao ?? P().ao) ? 'on' : 'off'), (v) => gset('ao', v === 'on'));
    seg('g-refl', [], () => ((st.gfx.reflections ?? P().reflections) ? 'on' : 'off'), (v) => gset('reflections', v === 'on'));
    seg('g-mirror', [], () => ((st.gfx.waterMirror ?? P().waterMirror) ? 'on' : 'off'), (v) => gset('waterMirror', v === 'on'));
    range('g-scale', () => st.gfx.renderScale ?? P().pixelRatio, (v) => gset('renderScale', v));
    range('g-bloom', () => st.gfx.bloom ?? 1.6, (v) => gset('bloom', v));
    range('g-people', () => st.gfx.people ?? P().people, (v) => gset('people', v));
    range('g-cars', () => st.gfx.cars ?? P().cars, (v) => gset('cars', v));
    sheet.querySelector('#gfx-reset')!.addEventListener('click', () => { st.gfx = {}; this.refreshSettings(); this.changed(); });
    range('music', () => st.music, (v) => { st.music = v; });
    range('ambience', () => st.ambience, (v) => { st.ambience = v; });
    range('hour', () => st.hour, (v) => { st.hour = v; });
    range('sens', () => st.sensitivity, (v) => { st.sensitivity = v; });
    sheet.querySelector('#settings-done')!.addEventListener('click', () => this.closeSettings());
  }
  private repaint: (() => void)[] = [];
  private changed() { this.handlers.onSettingsChange(this.settings); }
  refreshSettings() { this.repaint.forEach((f) => f()); }
  openSettings(from: 'title' | 'pause') {
    this.settingsFrom = from;
    this.refreshSettings();
    this.settingsEl.classList.remove('hidden');
    if (from === 'pause') this.pause.classList.add('hidden');
  }
  closeSettings() {
    this.settingsEl.classList.add('hidden');
    if (this.settingsFrom === 'pause') this.pause.classList.remove('hidden');
  }
  get settingsOpen() { return !this.settingsEl.classList.contains('hidden'); }
}
