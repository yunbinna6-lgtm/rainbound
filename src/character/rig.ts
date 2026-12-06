// Names of a humanoid skeleton's bones, by role. Poses and the camera refer to roles, never to bone names,
// so another model only needs its own RigMap.

export interface RigMap {
  bones: Record<string, string>;            // role -> bone name
  aim: Record<string, string>;              // role -> the role of the child it points at (for aimed poses)
  roleOf: Record<string, string>;           // bone name -> role (derived)
}

function rig(bones: Record<string, string>): RigMap {
  const aim: Record<string, string> = {};
  for (const s of ['l', 'r']) {
    aim[`upperArm_${s}`] = `lowerArm_${s}`;
    aim[`lowerArm_${s}`] = `hand_${s}`;
    aim[`upperLeg_${s}`] = `lowerLeg_${s}`;
    aim[`lowerLeg_${s}`] = `foot_${s}`;
    aim[`foot_${s}`] = `toes_${s}`;
  }
  return { bones, aim, roleOf: Object.fromEntries(Object.entries(bones).map(([r, b]) => [b, r])) };
}

/** MakeHuman / MPFB "game_engine" rig (Unreal-style names), as in public/models/hero.glb */
export const RIG_GAME_ENGINE = rig({
  hips: 'pelvis', spine: 'spine_01', chest: 'spine_02', upperChest: 'spine_03', neck: 'neck_01', head: 'head',
  shoulder_l: 'clavicle_l', upperArm_l: 'upperarm_l', lowerArm_l: 'lowerarm_l', hand_l: 'hand_l',
  shoulder_r: 'clavicle_r', upperArm_r: 'upperarm_r', lowerArm_r: 'lowerarm_r', hand_r: 'hand_r',
  upperLeg_l: 'thigh_l', lowerLeg_l: 'calf_l', foot_l: 'foot_l', toes_l: 'ball_l',
  upperLeg_r: 'thigh_r', lowerLeg_r: 'calf_r', foot_r: 'foot_r', toes_r: 'ball_r',
});

/** Mixamo naming, for a model brought from there */
export const RIG_MIXAMO = rig({
  hips: 'mixamorigHips', spine: 'mixamorigSpine', chest: 'mixamorigSpine1', upperChest: 'mixamorigSpine2', neck: 'mixamorigNeck', head: 'mixamorigHead',
  shoulder_l: 'mixamorigLeftShoulder', upperArm_l: 'mixamorigLeftArm', lowerArm_l: 'mixamorigLeftForeArm', hand_l: 'mixamorigLeftHand',
  shoulder_r: 'mixamorigRightShoulder', upperArm_r: 'mixamorigRightArm', lowerArm_r: 'mixamorigRightForeArm', hand_r: 'mixamorigRightHand',
  upperLeg_l: 'mixamorigLeftUpLeg', lowerLeg_l: 'mixamorigLeftLeg', foot_l: 'mixamorigLeftFoot', toes_l: 'mixamorigLeftToeBase',
  upperLeg_r: 'mixamorigRightUpLeg', lowerLeg_r: 'mixamorigRightLeg', foot_r: 'mixamorigRightFoot', toes_r: 'mixamorigRightToeBase',
});
