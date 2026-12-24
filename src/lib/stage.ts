/** Shared, mutable state. It changes every frame, so it stays out of React. */
export type Stage = {
  /** 0 at 1 January, 1 when the last day is built. */
  t: number;
  playing: boolean;
  shake: number;
  /** True once the viewer has taken the outside camera. */
  held: boolean;
  capture: (() => string) | null;
  mode: "outside" | "walk" | "ride";
  /** 0 outside the glass, 1 inside. */
  blend: number;
  /** Where the engine is on its loop, in radians. */
  train: number;
  /** Seconds since the fireworks began, or null. */
  party: number | null;
  keys: Set<string>;
  stick: { x: number; y: number };
  jump: boolean;
  useLift: boolean;
  deploy: boolean;
  launch: boolean;
  parachute: boolean;
  /** Resting on a bench. */
  seated: boolean;
  flight: { x: number; z: number };
  /** Close enough to the train to climb on. */
  canRide: boolean;
  look: { yaw: number; pitch: number; dragging: boolean };
  player: { x: number; y: number; z: number; vy: number; face: number; speed: number; stride: number; tumble: number };
};

/** On the road that leads to the clock tower, facing it. */
export const SPAWN = { x: 0.51, z: 2.95 };

export const newStage = (): Stage => ({
  t: 0,
  playing: false,
  shake: 0,
  held: false,
  capture: null,
  mode: "outside",
  blend: 0,
  // The engine starts at the front of the globe, with its cars behind it.
  train: 1.72,
  party: null,
  keys: new Set(),
  stick: { x: 0, y: 0 },
  jump: false,
  useLift: false,
  deploy: false,
  launch: false,
  parachute: false,
  seated: false,
  flight: { x: 0, z: 0 },
  canRide: false,
  look: { yaw: 0, pitch: 0.3, dragging: false },
  player: { x: SPAWN.x, y: 0, z: SPAWN.z, vy: 0, face: Math.PI, speed: 0, stride: 0, tumble: 0 },
});
