import { describe, it, expect } from 'vitest';
import { Weather, powerAt, CYCLE, labelFor } from '../src/weather/Weather';
import { FLIGHT } from '../src/config/flight';

const kmh = (v: number) => v * 3.6;

describe('flight power', () => {
  it('matches the balance table at each level', () => {
    expect(kmh(powerAt(0).maxSpeed)).toBeCloseTo(25);
    expect(kmh(powerAt(0.35).maxSpeed)).toBeCloseTo(40);
    expect(kmh(powerAt(0.65).maxSpeed)).toBeCloseTo(60);
    expect(kmh(powerAt(0.9).maxSpeed)).toBeCloseTo(80);
    expect(kmh(powerAt(1).maxSpeed)).toBeCloseTo(80);
  });
  it('grows steadily with the rain', () => {
    let last = powerAt(0);
    for (let r = 0.02; r <= 1; r += 0.02) {
      const p = powerAt(r);
      expect(p.maxSpeed).toBeGreaterThanOrEqual(last.maxSpeed);
      expect(p.ceiling).toBeGreaterThanOrEqual(last.ceiling);
      expect(p.climb).toBeGreaterThanOrEqual(last.climb);
      last = p;
    }
  });
  it('lets a storm rise above the cloud tops, and heavy rain into the clouds', () => {
    const w = new Weather();
    w.set('storm');
    for (let i = 0; i < 4000; i++) w.update(0.1, 0);
    expect(powerAt(0.9).ceiling).toBeGreaterThan(w.state.top + 100);
    expect(powerAt(0.65).ceiling).toBeGreaterThan(300);
    expect(powerAt(0).ceiling).toBeLessThan(w.state.base);
  });
});

describe('weather', () => {
  it('never changes power or rain suddenly', () => {
    const w = new Weather();
    let rain = w.state.rain, power = w.power;
    for (let step = 0; step < 6000; step++) {
      if (step % 900 === 0) w.next(); // even when changed by hand
      w.update(0.1, 50);
      expect(Math.abs(w.state.rain - rain)).toBeLessThan(0.02);
      expect(Math.abs(w.power - power)).toBeLessThan(0.01);
      rain = w.state.rain; power = w.power;
    }
  });
  it('keeps the stored power above the clouds when the rain eases', () => {
    const w = new Weather();
    w.auto = false;
    w.set('storm');
    for (let i = 0; i < 3000; i++) w.update(0.1, 0);
    const stored = w.power;
    w.set('clear');
    for (let i = 0; i < 3000; i++) w.update(0.1, w.state.top + 200);
    expect(w.power).toBeGreaterThanOrEqual(stored - 1e-6); // (kept — it may still rise towards the rain)
    // back below the clouds it fades with the rain
    for (let i = 0; i < 3000; i++) w.update(0.1, 50);
    expect(w.power).toBeLessThan(stored * 0.3);
  });
  it('cycles through every phase', () => {
    const names = CYCLE.map((c) => c.name);
    expect(names).toEqual(['clear', 'cloudy', 'light', 'heavy', 'storm', 'clearing']);
    expect(labelFor(0.95, 0.9)).toBe('폭우');
    expect(labelFor(0, 0.1)).toBe('맑음');
  });
  it('keeps the config sane', () => {
    for (const l of FLIGHT.levels) expect(l.cruiseSpeed).toBeLessThan(l.maxSpeed);
  });
});
