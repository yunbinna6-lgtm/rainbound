// Player settings, kept in this browser (localStorage). Storage can be missing or full: everything still works.
import type { QualityName } from './Quality';

export interface Settings {
  quality: QualityName;
  autoQuality: boolean;
  music: number;
  ambience: number;
  sensitivity: number;
  invertY: boolean;
  weatherAuto: boolean;
  weatherPhase: string;
  /** hour of day in Tokyo, 0..24 */
  hour: number;
  /** game minutes per real second (0 = time stands still) */
  timeSpeed: number;
}

const KEY = 'rainbound:settings:1';

export function defaultSettings(quality: QualityName): Settings {
  return { quality, autoQuality: true, music: 0.55, ambience: 0.85, sensitivity: 1, invertY: false, weatherAuto: true, weatherPhase: 'heavy', hour: 17.2, timeSpeed: 0.25 };
}

export function loadSettings(quality: QualityName): Settings {
  const base = defaultSettings(quality);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      // the hour and the weather always start fresh: a new evening in the rain
      const { hour: _h, weatherPhase: _w, ...rest } = saved as Partial<Settings>;
      void _h; void _w;
      return { ...base, ...rest };
    }
  } catch { /* no storage */ }
  return base;
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* no storage */ }
}
