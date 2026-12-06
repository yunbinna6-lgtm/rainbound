// Procedural poses, in the body's own frame: +Y up the spine, +Z the way the chest faces, +X the body's left.
// `aim` points a limb segment (towards its child joint); `rotate` turns a bone by Euler angles (x: nod forward,
// y: turn left, z: tilt) on top of what it inherits. Values may be functions of time for breathing and sway.
// The lean of the whole body (flight attitude, lying down) is not here: the Character's pivot does that.

export type Vec = [number, number, number];
export type Animated = Vec | ((t: number) => Vec);
export interface PoseDef { aim?: Record<string, Animated>; rotate?: Record<string, Animated> }
export type PoseName = 'fly' | 'glide' | 'hover' | 'sit' | 'lie';

const breathe = (t: number, a = 0.025) => Math.sin(t * 1.6) * a;

export const POSES: Record<PoseName, PoseDef> = {
  // Cruising: head forward and up (the body lies almost flat), arms along the body with the elbows softly bent and
  // the hands by the waist, legs trailing a little apart. Not a superhero's fist: a swimmer resting on the air.
  fly: {
    rotate: {
      chest: (t) => [-0.05 + breathe(t, 0.015), 0, 0],
      upperChest: [-0.05, 0, 0],
      neck: [-0.48, 0, 0],
      head: (t) => [-0.5 + Math.sin(t * 0.4) * 0.03, Math.sin(t * 0.23) * 0.05, 0],
    },
    aim: {
      upperArm_l: (t) => [0.2, -1, -0.1 + Math.sin(t * 0.9) * 0.03], upperArm_r: (t) => [-0.2, -1, -0.1 + Math.sin(t * 0.9 + 1) * 0.03],
      lowerArm_l: [0.12, -1, 0.42], lowerArm_r: [-0.12, -1, 0.42],
      upperLeg_l: (t) => [0.075, -1, -0.04 + Math.sin(t * 1.1) * 0.035], upperLeg_r: (t) => [-0.075, -1, -0.04 + Math.sin(t * 1.1 + 2.4) * 0.035],
      lowerLeg_l: (t) => [0.05, -1, -0.2 + Math.sin(t * 1.1 + 0.6) * 0.06], lowerLeg_r: (t) => [-0.05, -1, -0.2 + Math.sin(t * 1.1 + 3.0) * 0.06],
      foot_l: [0.02, -1, 0.22], foot_r: [-0.02, -1, 0.22],
    },
  },
  // Faster: arms closer, legs together and straighter, the head a touch lower.
  glide: {
    rotate: {
      chest: [-0.04, 0, 0], upperChest: [-0.04, 0, 0],
      neck: [-0.5, 0, 0], head: [-0.48, 0, 0],
    },
    aim: {
      upperArm_l: [0.12, -1, -0.14], upperArm_r: [-0.12, -1, -0.14],
      lowerArm_l: [0.04, -1, 0.3], lowerArm_r: [-0.04, -1, 0.3],
      upperLeg_l: [0.04, -1, -0.03], upperLeg_r: [-0.04, -1, -0.03],
      lowerLeg_l: [0.02, -1, -0.1], lowerLeg_r: [-0.02, -1, -0.1],
      foot_l: [0.0, -1, 0.15], foot_r: [0.0, -1, 0.15],
    },
  },
  // Standing on the air: loose arms a little away from the body, one knee more bent than the other, a slow drift.
  hover: {
    rotate: {
      chest: (t) => [0.02 + breathe(t), 0, 0],
      neck: [0.04, 0, 0],
      head: (t) => [-0.02 + Math.sin(t * 0.31) * 0.04, Math.sin(t * 0.17) * 0.12, 0],
    },
    aim: {
      upperArm_l: (t) => [0.36, -1, 0.06 + Math.sin(t * 0.8) * 0.05], upperArm_r: (t) => [-0.36, -1, 0.06 + Math.sin(t * 0.8 + 1.7) * 0.05],
      lowerArm_l: (t) => [0.3, -0.85, 0.5 + Math.sin(t * 0.8) * 0.05], lowerArm_r: (t) => [-0.3, -0.85, 0.5 + Math.sin(t * 0.8 + 1.7) * 0.05],
      upperLeg_l: (t) => [0.07, -1, 0.14 + Math.sin(t * 0.7) * 0.04], upperLeg_r: (t) => [-0.06, -1, 0.02 + Math.sin(t * 0.7 + 2) * 0.04],
      lowerLeg_l: [0.04, -1, -0.3], lowerLeg_r: [-0.03, -1, -0.14],
      foot_l: [0.02, -1, 0.4], foot_r: [-0.02, -1, 0.35],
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
