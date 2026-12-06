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
  /** pressing F on the ground: take off with this upward speed */
  takeoffSpeed: 4.2,
  /** flying into the ground slower than this lands softly (m/s) */
  landSpeed: 5.5,

  /** visual body attitude */
  bankPerTurn: 0.55, // radians of bank per rad/s of turn rate
  maxBank: 0.75,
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
  distance: 6.2,
  minDistance: 2.6,
  maxDistance: 16,
  /** height of the look-at point above the body's origin (m) */
  targetHeight: 1.25,
  /** camera sits this much above the line of the look-at point (m) */
  lift: 0.9,
  baseFov: 58,
  /** extra field of view at top speed (degrees) */
  speedFov: 9,
  /** position follow stiffness (1/s): lower = more lag */
  followRate: 7.5,
  /** how fast the yaw swings round behind the direction of flight when the mouse rests (1/s) */
  autoYawRate: 0.9,
  /** seconds after the last mouse move before the camera recentres */
  autoYawDelay: 2.2,
  /** pitch limits (rad, positive looks down) */
  minPitch: -1.1,
  maxPitch: 1.35,
  mouseSensitivity: 0.0022,
  /** collision margin from walls (m) */
  wallMargin: 0.35,
  /** speed of the zoom (1/s) */
  zoomRate: 6,
};

export type FlightConfig = typeof FLIGHT;
