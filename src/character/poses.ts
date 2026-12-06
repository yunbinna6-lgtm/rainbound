// Procedural poses, in the body's own frame: +Y up the spine, +Z the way the chest faces, +X the body's left.
// `aim` points a limb segment (towards its child joint); `rotate` turns a bone by Euler angles (x: nod forward,
// y: turn left, z: tilt) on top of what it inherits. Values may be functions of time and of the flight's state
// (PoseParams), so the pose answers the motion: turns, climbs, dives, braking, the balance of a hover.
// The lean of the whole body (attitude) is done by the Character's pivot, the rest by the limbs.

export type Vec = [number, number, number];
/** The flight as the body feels it; each value eased by the Character so the pose never jumps. */
export interface PoseParams {
  /** turn rate, -1 (hard right) .. 1 (hard left) */
  turn: number;
  /** flight path: -1 diving .. 1 climbing */
  climb: number;
  /** braking 0..1 */
  brake: number;
  /** gathering speed 0..1 */
  push: number;
  /** speed 0..1 of the top speed */
  speed: number;
  /** vertical speed in a hover: -1 sinking .. 1 rising */
  rise: number;
}
export const NO_PARAMS: PoseParams = { turn: 0, climb: 0, brake: 0, push: 0, speed: 0, rise: 0 };
export type Animated = Vec | ((t: number, q: PoseParams) => Vec);
/** keepClip: bones the pose does not name keep what the clip gives them (a partial pose, e.g. legs only) */
export interface PoseDef { aim?: Record<string, Animated>; rotate?: Record<string, Animated>; keepClip?: boolean }
export type PoseName = 'fly' | 'glide' | 'hover' | 'sit' | 'sitLegs' | 'lie' | 'crouch' | 'flare';

const breathe = (t: number, a = 0.025) => Math.sin(t * 1.6) * a;
// a slow, irregular sway (sum of sines): balance corrections that never repeat exactly
const sway = (t: number, seed: number) => Math.sin(t * 0.71 + seed) * 0.6 + Math.sin(t * 1.37 + seed * 2.1) * 0.3 + Math.sin(t * 2.9 + seed * 3.7) * 0.1;

export const POSES: Record<PoseName, PoseDef> = {
  // Cruising: head forward and up (the body lies almost flat), arms along the body with the elbows softly bent and
  // the hands by the waist, legs trailing a little apart. Not a superhero's fist: a swimmer resting on the air.
  // In a turn the head looks into it and the legs swing out; climbing arches the back; braking swings the legs
  // down under the body and the arms out a little for balance.
  fly: {
    rotate: {
      spine: (_t, q) => [-0.04 - 0.12 * q.climb + 0.18 * q.brake, q.turn * 0.12, -q.turn * 0.06],
      chest: (t, q) => [-0.05 + breathe(t, 0.015) - 0.06 * q.climb, q.turn * 0.1, 0],
      upperChest: (_t, q) => [-0.05 - 0.04 * q.climb, q.turn * 0.06, 0],
      neck: (_t, q) => [-0.48 + 0.15 * q.brake, q.turn * 0.18, 0],
      head: (t, q) => [-0.5 + Math.sin(t * 0.4) * 0.03 + 0.2 * q.brake - 0.08 * q.climb, Math.sin(t * 0.23) * 0.05 + q.turn * 0.3, -q.turn * 0.08],
    },
    aim: {
      upperArm_l: (t, q) => [0.2 + 0.25 * q.brake + 0.1 * Math.max(0, -q.turn), -1, -0.1 + Math.sin(t * 0.9) * 0.03 + 0.25 * q.brake],
      upperArm_r: (t, q) => [-0.2 - 0.25 * q.brake - 0.1 * Math.max(0, q.turn), -1, -0.1 + Math.sin(t * 0.9 + 1) * 0.03 + 0.25 * q.brake],
      lowerArm_l: (_t, q) => [0.12 + 0.2 * q.brake, -1, 0.42 + 0.2 * q.brake], lowerArm_r: (_t, q) => [-0.12 - 0.2 * q.brake, -1, 0.42 + 0.2 * q.brake],
      // legs: trail, swing out of a turn, come forward under the body when braking (a skier's stop)
      upperLeg_l: (t, q) => [0.075 - 0.06 * q.turn, -1, -0.04 + Math.sin(t * 1.1) * 0.035 * (1 - q.speed * 0.5) + 0.7 * q.brake],
      upperLeg_r: (t, q) => [-0.075 - 0.06 * q.turn, -1, -0.04 + Math.sin(t * 1.1 + 2.4) * 0.035 * (1 - q.speed * 0.5) + 0.55 * q.brake],
      lowerLeg_l: (t, q) => [0.05 - 0.04 * q.turn, -1, -0.2 + Math.sin(t * 1.1 + 0.6) * 0.06 - 0.35 * q.brake],
      lowerLeg_r: (t, q) => [-0.05 - 0.04 * q.turn, -1, -0.2 + Math.sin(t * 1.1 + 3.0) * 0.06 - 0.25 * q.brake],
      foot_l: (_t, q) => [0.02, -1, 0.22 + 0.5 * q.brake], foot_r: (_t, q) => [-0.02, -1, 0.22 + 0.5 * q.brake],
    },
  },
  // Fast: arms closer, legs together and straighter, the head a touch lower — streamlined, not stiff.
  glide: {
    rotate: {
      spine: (_t, q) => [-0.03, q.turn * 0.1, -q.turn * 0.05],
      chest: (t, q) => [-0.04 + breathe(t, 0.01), q.turn * 0.08, 0], upperChest: [-0.04, 0, 0],
      neck: (_t, q) => [-0.5, q.turn * 0.15, 0], head: (_t, q) => [-0.48, q.turn * 0.25, -q.turn * 0.06],
    },
    aim: {
      upperArm_l: [0.12, -1, -0.14], upperArm_r: [-0.12, -1, -0.14],
      lowerArm_l: [0.04, -1, 0.3], lowerArm_r: [-0.04, -1, 0.3],
      upperLeg_l: (t, q) => [0.04 - 0.05 * q.turn, -1, -0.03 + Math.sin(t * 1.3) * 0.015], upperLeg_r: (t, q) => [-0.04 - 0.05 * q.turn, -1, -0.03 + Math.sin(t * 1.3 + 2) * 0.015],
      lowerLeg_l: [0.02, -1, -0.1], lowerLeg_r: [-0.02, -1, -0.1],
      foot_l: [0.0, -1, 0.15], foot_r: [0.0, -1, 0.15],
    },
  },
  // Standing on the air: loose arms a little away from the body, one knee more bent than the other; small,
  // never-repeating balance corrections; rising lets the legs hang straighter, sinking lifts the knees.
  hover: {
    rotate: {
      spine: (t) => [0.02 * sway(t, 1), 0.03 * sway(t, 4), 0.025 * sway(t, 7)],
      chest: (t) => [0.02 + breathe(t), 0, 0.015 * sway(t, 2)],
      neck: [0.04, 0, 0],
      head: (t, q) => [-0.02 + Math.sin(t * 0.31) * 0.04 - 0.12 * q.rise, Math.sin(t * 0.17) * 0.12, 0],
    },
    aim: {
      upperArm_l: (t, q) => [0.36 + 0.06 * sway(t, 3), -1, 0.06 + Math.sin(t * 0.8) * 0.05 - 0.1 * q.rise],
      upperArm_r: (t, q) => [-0.36 - 0.06 * sway(t, 5), -1, 0.06 + Math.sin(t * 0.8 + 1.7) * 0.05 - 0.1 * q.rise],
      lowerArm_l: (t) => [0.3, -0.85, 0.5 + Math.sin(t * 0.8) * 0.05], lowerArm_r: (t) => [-0.3, -0.85, 0.5 + Math.sin(t * 0.8 + 1.7) * 0.05],
      upperLeg_l: (t, q) => [0.07, -1, 0.14 + Math.sin(t * 0.7) * 0.05 + 0.25 * Math.max(0, -q.rise)],
      upperLeg_r: (t, q) => [-0.06, -1, 0.02 + Math.sin(t * 0.7 + 2) * 0.05 + 0.15 * Math.max(0, -q.rise)],
      lowerLeg_l: (_t, q) => [0.04, -1, -0.3 - 0.2 * Math.max(0, -q.rise) + 0.15 * Math.max(0, q.rise)],
      lowerLeg_r: (_t, q) => [-0.03, -1, -0.14 - 0.15 * Math.max(0, -q.rise) + 0.1 * Math.max(0, q.rise)],
      foot_l: [0.02, -1, 0.4], foot_r: [-0.02, -1, 0.35],
    },
  },
  // Before a take-off and at a touchdown: knees bent, hips back, arms a little forward — the weight of a body.
  crouch: {
    rotate: { spine: [0.32, 0, 0], chest: [0.12, 0, 0], neck: [-0.2, 0, 0], head: [-0.15, 0, 0] },
    aim: {
      upperLeg_l: [0.14, -0.55, 0.85], upperLeg_r: [-0.14, -0.55, 0.85],
      lowerLeg_l: [0.06, -1, -0.55], lowerLeg_r: [-0.06, -1, -0.55],
      foot_l: [0.03, -0.25, 1], foot_r: [-0.03, -0.25, 1],
      upperArm_l: [0.28, -1, 0.3], upperArm_r: [-0.28, -1, 0.3],
      lowerArm_l: [0.15, -0.6, 0.8], lowerArm_r: [-0.15, -0.6, 0.8],
    },
  },
  // Coming in to land: upright, legs reaching down and a little forward, arms out for balance.
  flare: {
    rotate: { spine: [-0.08, 0, 0], neck: [0.1, 0, 0], head: [0.12, 0, 0] },
    aim: {
      upperArm_l: [0.62, -0.85, 0.15], upperArm_r: [-0.62, -0.85, 0.15],
      lowerArm_l: [0.5, -0.5, 0.5], lowerArm_r: [-0.5, -0.5, 0.5],
      upperLeg_l: [0.08, -1, 0.22], upperLeg_r: [-0.08, -1, 0.12],
      lowerLeg_l: [0.04, -1, -0.12], lowerLeg_r: [-0.04, -1, -0.2],
      foot_l: [0.02, -0.55, 1], foot_r: [-0.02, -0.55, 1],
    },
  },
  // Sitting on the roof, knees up, leaning back on the hands, looking out over the city.
  sit: {
    rotate: {
      spine: [-0.18, 0, 0],
      chest: (t) => [0.04 + breathe(t, 0.02), 0, 0],
      neck: [0.08, 0, 0],
      head: (t) => [-0.04 + Math.sin(t * 0.2) * 0.04, Math.sin(t * 0.11) * 0.25, 0],
    },
    aim: {
      upperLeg_l: [0.2, 0.32, 1], upperLeg_r: [-0.14, 0.26, 1],
      lowerLeg_l: [0.06, -1, 0.3], lowerLeg_r: [-0.04, -1, 0.42],
      foot_l: [0.05, -0.15, 1], foot_r: [-0.05, -0.2, 1],
      upperArm_l: [0.34, -1, -0.62], upperArm_r: [-0.34, -1, -0.62],
      lowerArm_l: [0.16, -1, -0.32], lowerArm_r: [-0.16, -1, -0.32],
    },
  },
  // Sitting on the roof with the knees up, for a model whose sitting clip is made for a chair: the legs only,
  // the clip keeps the upper body (its breathing, its hands, its looking about).
  sitLegs: {
    keepClip: true,
    aim: {
      upperLeg_l: [0.2, 0.32, 1], upperLeg_r: [-0.14, 0.26, 1],
      lowerLeg_l: [0.06, -1, 0.3], lowerLeg_r: [-0.04, -1, 0.42],
      foot_l: [0.05, -0.15, 1], foot_r: [-0.05, -0.2, 1],
    },
  },
  // Lying on the back, hands behind the head, one knee up, watching the sky.
  lie: {
    rotate: {
      chest: (t) => [breathe(t, 0.03), 0, 0],
      neck: [0.12, 0, 0],
      head: (t) => [0.18, Math.sin(t * 0.09) * 0.15, 0],
    },
    aim: {
      upperArm_l: [0.72, 0.62, -0.12], upperArm_r: [-0.72, 0.62, -0.12],
      lowerArm_l: [-0.62, 0.42, -0.28], lowerArm_r: [0.62, 0.42, -0.28],
      upperLeg_l: [0.1, -0.72, 0.66], lowerLeg_l: [0.05, -0.85, -0.52], foot_l: [0.02, -0.35, 1],
      upperLeg_r: [-0.08, -1, 0.02], lowerLeg_r: [-0.05, -1, -0.02], foot_r: [-0.05, -0.1, 1],
    },
  },
};
