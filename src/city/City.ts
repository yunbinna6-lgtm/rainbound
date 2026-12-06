// What the game needs from a city. CityWorld (Procedural Tokyo / PLATEAU) is one implementation; another
// city — a different PLATEAU area, a hand-built scene, a future WebGPU renderer — only has to provide this.
import type * as THREE from 'three';
import type { Collision } from '../world/Collision';

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

export interface CityQuality {
  pixelRatio: number;
  shadows: number;          // shadow map size, 0 = off
  clouds: 'low' | 'medium' | 'high' | 'ultra';
  ao: boolean;
  reflections: boolean;     // windows, wet streets
  waterMirror: boolean;     // rivers and ponds mirror the city (draws the city twice)
  viewRadius: number;       // m of tiles kept around the player
  cars: number;
  people?: number;          // pavement crowd, 0..1
  antialias: 'off' | 'smaa' | 'msaa' | 'both';
}

export interface CityWeather {
  cover: number;   // cloud coverage 0..1
  base: number;    // cloud base altitude (m)
  top: number;     // cloud top altitude (m)
  fog: number;     // 0..1
  wet: number;     // how wet the streets are 0..1
  rain: number;    // how hard it is raining now 0..1 (drops in puddles)
  storm: number;   // 0..1, darkens and thickens the deck
}

export interface City {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly collision: Collision;
  readonly bounds: Bounds;
  load(): Promise<void>;
  ground(x: number, z: number): number;
  setQuality(q: CityQuality): void;
  setWeather(w: CityWeather): void;
  setTime(hour: number): void;
  update(dt: number, focus: THREE.Vector3): void;
  render(dt: number): void;
  resize(): void;
  readonly night: number;
  readonly dark: number;
}
