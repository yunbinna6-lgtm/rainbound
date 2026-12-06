// A character is a model file plus how the game should drive it: its rig, which clip plays for which state, and
// where its clips carry the hips (so the body meets the floor). Adding a model = adding a profile here.
import { RIG_GAME_ENGINE, mixamoRig, type RigMap } from './rig';

export interface CharacterProfile {
  name: string;
  url: string;
  rig: RigMap;
  clips: {
    idle: string; idleAlt?: string; walk: string; run: string; sprint?: string;
    fall: string; jump?: string; land?: string; hover?: string; sitting?: string; lie?: string;
  };
  /** the speed (m/s) at which the walk and run clips play at 1x */
  clipSpeed: { walk: number; run: number; sprint?: number };
  /** where the landing clip's touchdown is (s) */
  landAt?: number;
  /** metres added to the hips' height while a clip plays that lifts or lowers them */
  offsets: { hover: number; sit: number; lie: number };
  /** the lying clip lies the body down itself (no turning of the whole body) */
  lieFromClip: boolean;
  /** sitting: the clip drives the upper body, the procedural pose the legs (knees up on the roof) */
  sitUpperFromClip: boolean;
  /** the model faces +z (glTF convention): add this yaw if it does not */
  yaw?: number;
  /** clips from another file and skeleton, retargeted onto this model */
  animations?: { url: string; rig: RigMap };
}

/** The CC0 MakeHuman young man (hoodie, jeans), moved by the user's Mixamo animations (retargeted). */
export const MAKEHUMAN: CharacterProfile = {
  name: 'makehuman',
  url: 'models/hero.glb',
  rig: RIG_GAME_ENGINE,
  animations: { url: 'models/anim-mixamo.glb', rig: mixamoRig('mixamorig6') },
  clips: {
    idle: 'idle', idleAlt: 'idle_breathe', walk: 'walk', run: 'run', sprint: 'sprint',
    fall: 'fall', jump: 'jump', land: 'land', hover: 'float', sitting: 'sitting', lie: 'lie',
  },
  clipSpeed: { walk: 1.67 * 0.95, run: 4.1 * 0.95, sprint: 5.5 * 0.95 },
  landAt: 0.42,
  offsets: { hover: -0.28, sit: 0.41, lie: -0.88 },
  lieFromClip: true,
  sitUpperFromClip: true,
};

/** The same model with only its own (procedural) clips, if the animation file is missing. */
export const MAKEHUMAN_BASIC: CharacterProfile = {
  name: 'makehuman-basic',
  url: 'models/hero.glb',
  rig: RIG_GAME_ENGINE,
  clips: { idle: 'idle', idleAlt: 'idle_breathe', walk: 'walk', run: 'run', fall: 'fall', jump: 'jump', land: 'land' },
  clipSpeed: { walk: 1.35, run: 3.9 },
  offsets: { hover: 0, sit: 0, lie: 0 },
  lieFromClip: false,
  sitUpperFromClip: false,
};

/** Mixamo character and animations, built by tools/build-mixamo.mjs from the user's own Mixamo downloads. */
export const MIXAMO: CharacterProfile = {
  name: 'mixamo',
  url: 'models/hero-mixamo.glb',
  rig: mixamoRig('mixamorig6'),
  clips: {
    idle: 'idle', idleAlt: 'idle_breathe', walk: 'walk', run: 'run', sprint: 'sprint',
    fall: 'fall', jump: 'jump', land: 'land', hover: 'float', sitting: 'sitting', lie: 'lie',
  },
  clipSpeed: { walk: 1.67, run: 4.1, sprint: 5.5 },
  landAt: 0.42,
  offsets: { hover: -0.3, sit: 0.43, lie: -0.93 },
  lieFromClip: true,
  sitUpperFromClip: true,
};

export const PROFILES = { mixamo: MIXAMO, makehuman: MAKEHUMAN, basic: MAKEHUMAN_BASIC };
