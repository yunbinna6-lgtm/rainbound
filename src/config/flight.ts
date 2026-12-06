// Every number that shapes how flying feels, in one place. Units: metres, seconds, m/s unless noted.
// Change a value here and reload: nothing else needs to be touched.

const kmh = (v: number) => v / 3.6;

/** Flight ability at a given rain strength. The game interpolates between these four rows. */
export interface PowerLevel {
  /** precipitation intensity (0..1) at which this row applies */
  rain: number;
  /** top horizontal speed with Shift held (m/s) */
  maxSpeed: number;
  /** cruising speed without Shift (m/s) */
  cruiseSpeed: number;
  /** horizontal acceleration (m/s²) */
  accel: number;
  /** climb rate with Space (m/s) */
  climb: number;
  /** highest altitude above sea level the body is willing to rise to (m) */
  ceiling: number;
}

export const FLIGHT = {
  /** Clear → light rain → heavy rain → storm (requirement §9). Altitudes are above sea level; Shinjuku's ground is ~35 m. */
  levels: [
    { rain: 0.0, maxSpeed: kmh(25), cruiseSpeed: kmh(16), accel: 4.0, climb: 3.5, ceiling: 140 },
    { rain: 0.35, maxSpeed: kmh(40), cruiseSpeed: kmh(26), accel: 5.5, climb: 5.5, ceiling: 300 },
    { rain: 0.65, maxSpeed: kmh(60), cruiseSpeed: kmh(40), accel: 7.0, climb: 8.0, ceiling: 620 },
    { rain: 0.9, maxSpeed: kmh(80), cruiseSpeed: kmh(54), accel: 8.5, climb: 11.0, ceiling: 1500 },
  ] as PowerLevel[],

  /** how fast the flight power follows the rain (per second, exponential); low = never sudden */
  powerFollowRate: 0.12,
  /** above the cloud base the power stored from the rain below is kept (requirement §9) */
  keepPowerAboveClouds: true,

  /** descent rate with Ctrl (m/s) */
  descend: 7.0,
  /** how quickly velocity eases towards the wanted velocity when there is input (1/s) */
  responsiveness: 1.6,
  /** how quickly the body drifts to a stop without input (1/s): a glide, not a brake */
  idleDamping: 0.55,
  /** vertical damping (1/s) */
  verticalDamping: 1.8,
  /** turn rate limit of the velocity direction (rad/s) — gives the inertia of a body, not a cursor */
  maxTurnRate: 1.9,
  /** below this speed the body rights itself into a hover (m/s) */
  hoverSpeed: 1.2,
  /** a soft ceiling: within this many metres under the ceiling the climb fades out; above it the body sinks gently */
  ceilingSoftness: 40,
  /** gentle sink rate when above the ceiling (m/s), e.g. after the rain has eased */
  ceilingSink: 1.4,
  /** ground effect: below this height above the ground, descent eases to make low flight comfortable (m) */
  groundCushion: 2.5,

  /** collision capsule */
  radius: 0.34,
  height: 1.76,
  /** steps the walker climbs without a jump (m) */
  stepUp: 0.45,

  /** walking */
  walkSpeed: 1.45,
  runSpeed: 4.6,
  groundAccel: 14,
  gravity: 18,
  jumpSpeed: 5.2,
  /** the crouch before a take-off (s) */
  takeoffPrep: 0.4,
  /** pressing F on the ground: take off with this upward speed */
  takeoffSpeed: 4.2,
  /** flying into the ground slower than this lands softly (m/s) */
  landSpeed: 5.5,

  /** speed curve (s): how long the speed takes to gather, to ease off with input, to glide out without it, to brake */
  speedUpTime: 0.9,
  speedDownTime: 0.8,
  glideTime: 1.8,
  brakeTime: 0.55,
  /** turning: angular velocity of the direction of travel at rest and at top speed (rad/s), gain and smoothing */
  turnRateSlow: 3.2,
  turnRateFast: 1.25,
  turnGain: 2.4,
  turnResponse: 4.5,
  /** how strongly looking up or down steers forward flight */
  pitchSteer: 0.6,

  /** visual body attitude */
  /** share of the coordinated-turn bank angle the body takes (1 = a bird's) */
  bankAmount: 0.85,
  maxBank: 0.8,
  bankRate: 3.5,
  /** body pitch per m/s² of acceleration along the path (rad), and its limits */
  accelLean: 0.06,
  maxAccelLean: 0.15,
  maxDecelLift: 0.45,
  /** how much of the flight path angle the body follows (1 = lies exactly along it) */
  climbFollow: 0.75,
  /** pitch of the body when cruising: 0 = upright, PI/2 = horizontal */
  cruisePitch: 1.33,
  hoverPitch: 0.12,
  /** extra forward lean while boosting (rad) */
  boostPitch: 0.12,
  attitudeRate: 3.2,

  /** physics substep (s) */
  fixedStep: 1 / 120,
  /** the playable area: beyond its edge minus this margin the body is turned back softly (m) */
  boundaryMargin: 160,
};

export const CAMERA = {
  /** default distance (m); the actual one follows speed, see below */
  distance: 5,
  minDistance: 2.2,
  maxDistance: 16,
  /** look-at height above the feet on the ground (m) */
  targetHeight: 1.25,
  /** camera height above the look-at point on the ground (m) */
  lift: 0.9,
  /** flight: distance hovering and at top speed; height above the body's centre */
  hoverDistance: 4.4,
  fastDistance: 6.0,
  hoverHeight: 1.1,
  fastHeight: 1.8,
  groundDistance: 4.2,
  restDistance: 3.9,
  /** m of extra distance per m/s² of acceleration (stretch when gathering speed, close in when braking) */
  accelStretch: 0.12,
  /** seconds ahead along the motion the camera looks */
  lookAhead: 0.22,
  /** spring time of following the body: hovering (floaty) and at speed (tight) */
  followTimeSlow: 0.32,
  followTimeFast: 0.1,
  /** in flight the view sits a little to one side (m at top speed): the lying body reads in profile, the way ahead stays open */
  flightSide: 0.75,
  /** m the view swings to the outside of a turn per rad/s of turn */
  turnSwing: 1.1,
  /** the look point sits this far above the body's centre: the body is a little below the middle of the frame */
  composeUp: 0.55,
  /** vertical field of view: at rest and at top speed (degrees) */
  baseFov: 60,
  maxFov: 75,
  /** follow mode: how fast the yaw swings behind the flight when the mouse rests (1/s), after how long (s) */
  autoYawRate: 1.6,
  autoYawDelay: 0.9,
  /** the pitch the follow mode settles to (rad, > 0 looks down) */
  cruisePitch: 0.27,
  /** pitch limits (rad, positive looks down) */
  minPitch: -1.1,
  maxPitch: 1.35,
  mouseSensitivity: 0.0022,
  /** collision margin from walls (m) */
  wallMargin: 0.35,
  /** when the free boom is shorter than this (m), the view tries to rise over the obstacle by these extra pitches (rad) */
  avoidBelow: 2.6,
  avoidSteps: [0.25, 0.5, 0.8, 1.1],
  /** speed of the distance changes (1/s) */
  zoomRate: 2.2,
};

export type FlightConfig = typeof FLIGHT;
