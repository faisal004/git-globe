"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { Audio } from "@/lib/audio";
import { GROUND_Y, INNER_R, LOT, rng, TRACK_R, type City } from "@/lib/city";
import type { Stage } from "@/lib/stage";
import { seatAt, type Seat } from "@/lib/street";
import { ceilingAt, fallSpeed, floorAt, giftSpots, liftAt, MIN_CHUTE_HEIGHT, nearest, PLAYER_HEIGHT, slide, terraceAt, type Solid, type Terrace } from "@/lib/walk";
import { Character, Model, NEIGHBOURS, type Clip } from "./models";

/** What the hero should be doing right now. */
function heroClip(s: Stage): Clip {
  const { speed, vy } = s.player;
  if (s.mode === "ride" || s.seated) return "Sit";
  if (s.parachute) return "Glide";
  if (Math.abs(vy) > 0.001) return vy > 0.1 ? "Jump" : "Fall";
  if (speed > 0.34) return "Run";
  if (speed > 0.05) return "Walk";
  return s.party === null ? "Idle" : "Cheer";
}

export type Hud = {
  near: string | null;
  canRide: boolean;
  lift: string | null;
  roof: boolean;
  chute: "ready" | "open" | null;
};
export const CAR_GAP = 0.108;

type Shared = { city: City; solids: Solid[]; stage: RefObject<Stage>; audio: Audio };

/** The little visitor: moves, jumps, gets thrown about, and rides the train. */
export function Visitor({ city, solids, terraces, seats, stage, audio, onHud }: Shared & {
  terraces: Terrace[]; seats: Seat[]; onHud: (hud: Hud) => void;
}) {
  const body = useRef<THREE.Group>(null);
  const canopy = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const memo = useRef({ hud: "", shake: 0, foot: 0 });

  useFrame((_, rawDelta) => {
    const s = stage.current;
    const p = s.player;
    const group = body.current;
    if (!group) return;
    group.visible = s.blend > 0.25;
    if (shadow.current) shadow.current.visible = group.visible && s.mode !== "ride";
    if (!group.visible) return;
    if (s.mode === "ride") {
      // Sitting on the front edge of the first carriage's roof, boots over the platform.
      const a = s.train + CAR_GAP - 0.165 / TRACK_R;
      p.x = Math.cos(a) * TRACK_R;
      p.z = Math.sin(a) * TRACK_R;
      p.y = GROUND_Y + 0.216;
      p.vy = p.speed = p.tumble = 0;
      p.face = Math.PI - a;
    } else if (s.mode === "walk") {
      const ready = s.blend > 0.8;
      const rooftop = terraceAt(terraces, p);
      const lift = rooftop ?? liftAt(terraces, p);
      if (ready && s.useLift && lift && Math.abs(p.vy) < 0.1) {
        const { deck, entrance } = lift;
        if (rooftop) {
          Object.assign(p, entrance, { y: floorAt(solids, city, entrance.x, entrance.z, GROUND_Y + 0.05) });
          s.look.yaw = 0;
          p.face = Math.PI;
        } else {
          Object.assign(p, { x: deck.x, z: deck.z + deck.d * 0.09, y: deck.top });
          s.look.yaw = Math.PI;
          p.face = 0;
        }
        p.speed = p.vy = p.tumble = 0;
        s.look.pitch = 0.29;
        s.flight.x = s.flight.z = 0;
        s.parachute = false;
      }
      if (ready && s.launch && rooftop && !s.useLift) {
        const { deck } = rooftop;
        Object.assign(p, { x: deck.x, z: deck.z + deck.d / 2 + 0.02, y: deck.top + 0.015, vy: 0.52, face: 0 });
        s.look.yaw = Math.PI;
        s.flight.x = 0;
        s.flight.z = 0.58;
      }
      if (ready && s.deploy && p.y > GROUND_Y + MIN_CHUTE_HEIGHT
        && p.y > floorAt(solids, city, p.x, p.z, p.y) + 0.045) {
        s.parachute = true;
        p.vy = THREE.MathUtils.clamp(p.vy, -0.36, 0.12);
        p.tumble = 0;
      }
      s.useLift = s.launch = s.deploy = false;
      // Small fixed steps, so you walk at the same pace however slow the frames are.
      for (let left = Math.min(rawDelta, 0.4); left > 0; left -= 0.03) {
        const delta = Math.min(left, 0.03);
        const down = (...keys: string[]) => keys.some((key) => s.keys.has(key));
        let mx = Number(down("KeyD", "ArrowRight")) - Number(down("KeyA", "ArrowLeft")) + s.stick.x;
        let mz = Number(down("KeyS", "ArrowDown")) - Number(down("KeyW", "ArrowUp")) + s.stick.y;
        const push = Math.min(1, Math.hypot(mx, mz));
        const pace = ready ? push * (down("ShiftLeft", "ShiftRight") || Math.hypot(s.stick.x, s.stick.y) > 0.92 ? 1.15 : 0.62) : 0;
        p.speed = THREE.MathUtils.damp(p.speed, pace, 12, delta);
        const priorFloor = floorAt(solids, city, p.x, p.z, p.y);
        const airborne = p.y > priorFloor + 0.006 || p.vy > 0;
        if (push > 0.05 && ready) {
          const l = Math.hypot(mx, mz);
          mx /= l;
          mz /= l;
          const { yaw } = s.look;
          const dx = mx * Math.cos(yaw) + mz * Math.sin(yaw);
          const dz = -mx * Math.sin(yaw) + mz * Math.cos(yaw);
          const heading = Math.atan2(dx, dz);
          p.face += Math.atan2(Math.sin(heading - p.face), Math.cos(heading - p.face)) * (1 - Math.exp(-14 * delta));
          const speed = s.parachute ? 0.78 * push : p.speed;
          s.flight.x = THREE.MathUtils.damp(s.flight.x, dx * speed, airborne ? 4.5 : 24, delta);
          s.flight.z = THREE.MathUtils.damp(s.flight.z, dz * speed, airborne ? 4.5 : 24, delta);
        } else {
          s.flight.x = THREE.MathUtils.damp(s.flight.x, 0, airborne ? 0.42 : 24, delta);
          s.flight.z = THREE.MathUtils.damp(s.flight.z, 0, airborne ? 0.42 : 24, delta);
        }
        const moved = slide(solids, p, s.flight.x * delta, s.flight.z * delta, p.y);
        p.x = moved.x;
        p.z = moved.z;

        // A shake throws you into the air with everything else.
        if (s.shake > memo.current.shake + 0.05 && ready) {
          s.parachute = false;
          p.vy = 2.55;
          p.tumble = 1;
        }
        memo.current.shake = s.shake;
        const floor = floorAt(solids, city, p.x, p.z, p.y);
        const grounded = p.y <= floor + 0.004;
        if (s.jump && grounded && ready) p.vy = 0.8;
        s.jump = false;
        p.vy = fallSpeed(p.vy, delta, s.parachute);
        const roof = Math.min(
          ceilingAt(solids, p.x, p.z, p.y) - PLAYER_HEIGHT,
          Math.sqrt(Math.max(0, (INNER_R - 0.2) ** 2 - p.x ** 2 - p.z ** 2)) - (s.parachute ? 0.46 : PLAYER_HEIGHT),
        );
        p.y += p.vy * delta;
        if (p.y > roof) {
          p.y = roof;
          p.vy = Math.min(0, p.vy);
        }
        if (p.y <= floor) {
          p.y = floor;
          p.vy = 0;
          p.tumble = 0;
          s.parachute = false;
        }
        if (grounded && p.speed > 0.08) {
          p.stride += p.speed * delta * 18;
          const foot = Math.floor(p.stride / Math.PI);
          if (foot !== memo.current.foot) audio.step();
          memo.current.foot = foot;
        }
        if (shadow.current) {
          shadow.current.position.set(p.x, floor + 0.003, p.z);
          shadow.current.scale.setScalar(Math.max(0.35, 1 - (p.y - floor) * 0.7));
        }
      }
    }
    memo.current.shake = s.shake;

    // Land on a bench and you sit on it. Walk or jump to get up.
    const seat = s.mode === "walk" && p.vy === 0 && p.speed < 0.06 ? seatAt(seats, p) : undefined;
    s.seated = Boolean(seat);
    if (seat) {
      const ease = 1 - Math.exp(-12 * Math.min(rawDelta, 0.1));
      p.x += (seat.x - p.x) * ease;
      p.z += (seat.z - p.z) * ease;
      p.face += Math.atan2(Math.sin(seat.face - p.face), Math.cos(seat.face - p.face)) * ease;
    }

    group.position.set(p.x, p.y, p.z);
    const air = p.tumble ? Math.sin(p.vy * 1.6) * 0.9 : 0;
    group.rotation.set(air, p.face, air * 0.5);
    if (canopy.current) {
      canopy.current.visible = s.parachute;
      canopy.current.scale.setScalar(THREE.MathUtils.damp(canopy.current.scale.x, s.parachute ? 1 : 0.15, 9, rawDelta));
      canopy.current.rotation.z = -Math.sin(p.face - s.look.yaw) * 0.12 * p.speed;
    }

    let canRide = s.mode === "ride";
    const walking = s.mode === "walk" && s.blend > 0.8;
    if (walking && p.y < GROUND_Y + 0.25 && !s.parachute) {
      for (let i = 0; i <= city.trainCars; i++) {
        const a = s.train + i * CAR_GAP;
        if (Math.hypot(Math.cos(a) * TRACK_R - p.x, Math.sin(a) * TRACK_R - p.z) < 0.75) canRide = true;
      }
    }
    s.canRide = canRide;
    const near = s.mode === "walk" ? nearest(city.buildings, p.x, p.z)?.id ?? null : null;
    const roof = walking && Boolean(terraceAt(terraces, p));
    const lift = walking && !roof ? liftAt(terraces, p)?.id ?? null : null;
    const chute = s.parachute ? "open" : walking && p.y > GROUND_Y + MIN_CHUTE_HEIGHT
      && p.y > floorAt(solids, city, p.x, p.z, p.y) + 0.045 ? "ready" : null;
    const key = `${near}|${canRide}|${lift}|${roof}|${chute}`;
    if (key !== memo.current.hud) {
      memo.current.hud = key;
      onHud({ near, canRide, lift, roof, chute });
    }
  });

  return (
    <>
      <group ref={body} visible={false}>
        <Character name="hero" height={0.172} motion={() => heroClip(stage.current)} stride={() => stage.current.player.stride} />
        <group ref={canopy} visible={false} scale={0.15}>
          <Model name="parachute" />
        </group>
      </group>
      <mesh ref={shadow} rotation-x={-Math.PI / 2} visible={false}>
        <circleGeometry args={[0.036, 20]} />
        <meshBasicMaterial color="#0c1030" transparent opacity={0.35} depthWrite={false} />
      </mesh>
    </>
  );
}

/** One present for each fact about the year, waiting at a crossroads. */
export function Gifts({ city, stage, count, found, onFind }: {
  city: City; stage: RefObject<Stage>; count: number; found: number[]; onFind: (index: number) => void;
}) {
  const spots = useMemo(() => giftSpots(count, city.seed), [count, city.seed]);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const taken = useRef(new Set<number>());
  useEffect(() => {
    taken.current = new Set(found);
  }, [found]);
  const beam = useMemo(() => new THREE.MeshBasicMaterial({
    color: "#ffd98a", transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }), []);

  useFrame(({ clock }) => {
    const s = stage.current;
    const p = s.player;
    groups.current.forEach((group, i) => {
      if (!group) return;
      group.visible = s.t === 1 && !taken.current.has(i);
      if (!group.visible) return;
      group.rotation.y = clock.elapsedTime * 0.9 + i;
      group.position.y = GROUND_Y + 0.045 + Math.sin(clock.elapsedTime * 2.2 + i) * 0.012;
      if (s.mode === "walk" && s.blend > 0.9 && Math.hypot(p.x - spots[i].x, p.y - GROUND_Y, p.z - spots[i].z) < 0.15) {
        taken.current.add(i);
        onFind(i);
      }
    });
  });

  const papers = ["#ff5d6c", "#36b6a8", "#ffb83d", "#8a6cff"];
  return spots.map((spot, i) => (
    <group key={i} ref={(group) => { groups.current[i] = group; }} position={[spot.x, GROUND_Y, spot.z]} visible={false}>
      <mesh castShadow position-y={0.035}>
        <boxGeometry args={[0.075, 0.07, 0.075]} />
        <meshStandardMaterial color={papers[i % 4]} emissive={papers[i % 4]} emissiveIntensity={0.35} roughness={0.5} />
      </mesh>
      {[0, Math.PI / 2].map((turn) => (
        <group key={turn} rotation-y={turn}>
          <mesh position-y={0.036}>
            <boxGeometry args={[0.014, 0.074, 0.079]} />
            <meshBasicMaterial color="#fff3cf" />
          </mesh>
          <mesh position={[0.014, 0.082, 0]} rotation-z={0.6}>
            <torusGeometry args={[0.012, 0.0045, 6, 12]} />
            <meshBasicMaterial color="#fff3cf" />
          </mesh>
        </group>
      ))}
      <mesh position-y={0.62} material={beam}>
        <cylinderGeometry args={[0.012, 0.05, 1.1, 12, 1, true]} />
      </mesh>
    </group>
  ));
}

/** Neighbours on the sidewalks and inside the lobbies. */
export function Townsfolk({ city, stage, lobbies }: { city: City; stage: RefObject<Stage>; lobbies: Terrace[] }) {
  const groups = useRef<(THREE.Group | null)[]>([]);
  const interior = useRef<THREE.Group>(null);
  const strides = useRef<number[]>([]);
  const people = useMemo(() => {
    const random = rng(city.seed ^ 0x9e37);
    return city.buildings.slice(0, 10).map((b) => ({
      x: b.x, z: b.z, at: random() * 4, pace: (0.13 + random() * 0.1) * (random() < 0.5 ? -1 : 1),
    }));
  }, [city]);

  useFrame(({ clock }) => {
    const shown = stage.current.t === 1;
    if (interior.current) interior.current.visible = shown;
    const side = LOT / 2 - 0.055;
    people.forEach((person, i) => {
      const group = groups.current[i];
      if (!group) return;
      group.visible = shown;
      if (!shown) return;
      const lap = (((person.at + clock.elapsedTime * person.pace) % 4) + 4) % 4;
      strides.current[i] = person.at + clock.elapsedTime * Math.abs(person.pace) * 2 * side * 80;
      const edge = Math.floor(lap);
      const along = (lap - edge) * 2 * side - side;
      const [dx, dz] = edge === 0 ? [along, side] : edge === 1 ? [side, -along] : edge === 2 ? [-along, -side] : [-side, along];
      group.position.set(person.x + dx, GROUND_Y + 0.008, person.z + dz);
      const yaw = Math.PI / 2 + edge * Math.PI / 2 + (person.pace < 0 ? Math.PI : 0);
      group.rotation.y += Math.atan2(Math.sin(yaw - group.rotation.y), Math.cos(yaw - group.rotation.y)) * 0.16;
    });
  });

  return (
    <>
      {people.map((_, i) => (
        <group key={i} ref={(group) => { groups.current[i] = group; }} visible={false}>
          <Character name={NEIGHBOURS[i % 4]} motion={() => "Walk"} stride={() => strides.current[i] ?? 0} />
        </group>
      ))}
      <group ref={interior} visible={false}>
        {lobbies.map(({ id, entrance }, i) => (
          <group key={id} position={[entrance.x, GROUND_Y + 0.034, entrance.z]}>
            <group position={[-0.09, 0, -0.075]} rotation-y={1.05}><Character name={NEIGHBOURS[(i * 2 + 1) % 4]} motion={() => "Talk"} /></group>
            <group position={[0.089, 0, -0.02]} rotation-y={-2}><Character name={NEIGHBOURS[(i * 2 + 2) % 4]} motion={() => "Idle"} /></group>
            <pointLight position={[0, 0.22, 0]} intensity={0.05} color="#ffcf9c" distance={0.6} />
          </group>
        ))}
      </group>
    </>
  );
}

const BURSTS = 12;
const SPARKS = 110;
/** Each spark drags this many fading copies of itself. */
const TRAIL = 6;
const PARTY = 13;

/** The reward for finding every gift. */
export function Fireworks({ stage, audio }: { stage: RefObject<Stage>; audio: Audio }) {
  const light = useRef<THREE.PointLight>(null);
  const memo = useMemo(() => {
    const random = rng(2026);
    const palette = ["#ff6b6b", "#ffd166", "#5ee6c8", "#8fa8ff", "#ff9de2"].map((c) => new THREE.Color(c));
    const bursts = Array.from({ length: BURSTS }, (_, i) => {
      const a = random() * Math.PI * 2;
      const r = 0.5 + random() * 1.7;
      return { start: i * 0.85, x: Math.cos(a) * r, y: 2.1 + random() * 1.1, z: Math.sin(a) * r, color: palette[i % 5] };
    });
    const directions = Array.from({ length: SPARKS }, (_, i) => {
      const y = 1 - (2 * (i + 0.5)) / SPARKS;
      const a = i * 2.39996;
      const r = Math.sqrt(1 - y * y);
      return [Math.cos(a) * r, y, Math.sin(a) * r];
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(BURSTS * SPARKS * TRAIL * 3), 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(BURSTS * SPARKS * TRAIL * 3), 3));
    const dot = document.createElement("canvas");
    dot.width = dot.height = 32;
    const pen = dot.getContext("2d")!;
    const round = pen.createRadialGradient(16, 16, 0, 16, 16, 16);
    round.addColorStop(0, "#fff");
    round.addColorStop(0.35, "rgb(255 255 255 / 0.8)");
    round.addColorStop(1, "rgb(255 255 255 / 0)");
    pen.fillStyle = round;
    pen.fillRect(0, 0, 32, 32);
    return { bursts, directions, geometry, spark: new THREE.CanvasTexture(dot), fired: -1 };
  }, []);

  useFrame((_, delta) => {
    const s = stage.current;
    if (s.party === null) {
      if (light.current) light.current.intensity = 0;
      memo.geometry.setDrawRange(0, 0);
      memo.fired = -1;
      return;
    }
    s.party += Math.min(delta, 0.1);
    if (s.party > PARTY) {
      s.party = null;
      return;
    }
    memo.geometry.setDrawRange(0, Infinity);
    const position = memo.geometry.attributes.position as THREE.BufferAttribute;
    const color = memo.geometry.attributes.color as THREE.BufferAttribute;
    let flash = 0;
    memo.bursts.forEach((burst, b) => {
      const age = s.party! - burst.start;
      const live = age > 0 && age < 2.2;
      if (age > 0 && memo.fired < b) {
        memo.fired = b;
        audio.boom();
        light.current?.color.copy(burst.color);
        light.current?.position.set(burst.x, burst.y, burst.z);
      }
      flash = Math.max(flash, live ? Math.exp(-age * 3) : 0);
      for (let step = 0; step < TRAIL; step++) {
        const then = Math.max(0, age - step * 0.045);
        const reach = 1.25 * (1 - Math.exp(-2.6 * then));
        const fade = live ? (1 - age / 2.2) * 2.6 * (1 - step / TRAIL) ** 1.5 : 0;
        memo.directions.forEach(([x, y, z], i) => {
          const at = (b * SPARKS + i) * TRAIL + step;
          position.setXYZ(at, burst.x + x * reach, live ? burst.y + y * reach - then * then * 0.18 : -50, burst.z + z * reach);
          color.setXYZ(at, burst.color.r * fade, burst.color.g * fade, burst.color.b * fade);
        });
      }
    });
    position.needsUpdate = color.needsUpdate = true;
    if (light.current) light.current.intensity = flash * 30;
  });

  return (
    <>
      <points geometry={memo.geometry} frustumCulled={false} raycast={() => null}>
        <pointsMaterial size={0.075} map={memo.spark} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <pointLight ref={light} intensity={0} distance={9} decay={1.4} />
    </>
  );
}

/** Dragging on the picture turns your head while you're inside. */
export function useLook(stage: RefObject<Stage>) {
  const { gl } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    let pointer: number | null = null;
    let last = { x: 0, y: 0 };
    const down = (event: PointerEvent) => {
      if (stage.current.mode === "outside" || pointer !== null) return;
      pointer = event.pointerId;
      last = { x: event.clientX, y: event.clientY };
      stage.current.look.dragging = true;
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      const { look } = stage.current;
      look.yaw -= (event.clientX - last.x) * 0.0055;
      look.pitch = THREE.MathUtils.clamp(look.pitch + (event.clientY - last.y) * 0.004, -0.35, 1.25);
      last = { x: event.clientX, y: event.clientY };
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      pointer = null;
      stage.current.look.dragging = false;
    };
    canvas.addEventListener("pointerdown", down);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    return () => {
      canvas.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
    };
  }, [gl, stage]);
}
