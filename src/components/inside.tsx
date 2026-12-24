"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { Audio } from "@/lib/audio";
import { GROUND_Y, INNER_R, LOT, rng, TRACK_R, type City } from "@/lib/city";
import type { Stage } from "@/lib/stage";
import { blocked, floorAt, giftSpots, nearest, slide, type Solid } from "@/lib/walk";

export type Hud = { near: string | null; canRide: boolean };
const GRAVITY = 2.3;
export const CAR_GAP = 0.108;

type Shared = { city: City; solids: Solid[]; stage: RefObject<Stage>; audio: Audio };

/** The little visitor: moves, jumps, gets thrown about, and rides the train. */
export function Visitor({ city, solids, stage, audio, onHud }: Shared & { onHud: (hud: Hud) => void }) {
  const body = useRef<THREE.Group>(null);
  const legs = useRef<(THREE.Group | null)[]>([]);
  const arms = useRef<(THREE.Group | null)[]>([]);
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
      // Sitting on the roof of the first carriage.
      const a = s.train + CAR_GAP;
      p.x = Math.cos(a) * TRACK_R;
      p.z = Math.sin(a) * TRACK_R;
      p.y = GROUND_Y + 0.235;
      p.vy = p.speed = p.tumble = 0;
      p.face = Math.PI - a;
    } else if (s.mode === "walk") {
      // Small fixed steps, so you walk at the same pace however slow the frames are.
      for (let left = Math.min(rawDelta, 0.4); left > 0; left -= 0.03) {
        const delta = Math.min(left, 0.03);
        const down = (...keys: string[]) => keys.some((key) => s.keys.has(key));
        let mx = Number(down("KeyD", "ArrowRight")) - Number(down("KeyA", "ArrowLeft")) + s.stick.x;
        let mz = Number(down("KeyS", "ArrowDown")) - Number(down("KeyW", "ArrowUp")) + s.stick.y;
        const push = Math.min(1, Math.hypot(mx, mz));
        const ready = s.blend > 0.8 ? 1 : 0;
        const pace = push * ready * (down("ShiftLeft", "ShiftRight") || Math.hypot(s.stick.x, s.stick.y) > 0.92 ? 1.15 : 0.62);
        p.speed = THREE.MathUtils.damp(p.speed, pace, 12, delta);
        if (push > 0.05 && ready) {
          const l = Math.hypot(mx, mz);
          mx /= l;
          mz /= l;
          const { yaw } = s.look;
          const dx = mx * Math.cos(yaw) + mz * Math.sin(yaw);
          const dz = -mx * Math.sin(yaw) + mz * Math.cos(yaw);
          const heading = Math.atan2(dx, dz);
          p.face += Math.atan2(Math.sin(heading - p.face), Math.cos(heading - p.face)) * (1 - Math.exp(-14 * delta));
          const moved = slide(solids, p, dx * p.speed * delta, dz * p.speed * delta, p.y);
          p.x = moved.x;
          p.z = moved.z;
          // The camera drifts round behind you, unless you're steering it.
          if (!s.look.dragging) s.look.yaw -= mx * delta * 1.5;
        }

        // A shake throws you into the air with everything else.
        if (s.shake > memo.current.shake + 0.05 && ready) {
          p.vy = 2.55;
          p.tumble = 1;
        }
        memo.current.shake = s.shake;
        const floor = floorAt(solids, city, p.x, p.z, p.y);
        const grounded = p.y <= floor + 0.004;
        if (s.jump && grounded && ready) p.vy = 0.8;
        s.jump = false;
        p.vy -= GRAVITY * delta;
        p.y += p.vy * delta;
        const roof = Math.sqrt(Math.max(0, (INNER_R - 0.2) ** 2 - p.x ** 2 - p.z ** 2)) - 0.14;
        if (p.y > roof) {
          p.y = roof;
          p.vy = Math.min(0, p.vy);
        }
        if (p.y <= floor) {
          p.y = floor;
          p.vy = 0;
          p.tumble = 0;
        } else if (p.tumble === 0 && p.vy <= 0 && p.y - floor < 0.035 && !blocked(solids, p.x, p.z, floor, 0)) {
          p.y = floor; // Walk down a kerb without falling off it.
        }
        if (grounded && p.speed > 0.08) {
          p.stride += p.speed * delta * 24;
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

    group.position.set(p.x, p.y, p.z);
    const air = p.tumble ? Math.sin(p.vy * 1.6) * 0.9 : 0;
    group.rotation.set(air, p.face, air * 0.5);
    const riding = s.mode === "ride";
    const swing = Math.sin(p.stride) * Math.min(1, p.speed * 2) * 0.85;
    legs.current.forEach((leg, i) => leg && (leg.rotation.x = riding ? -1.45 : i ? swing : -swing));
    arms.current.forEach((arm, i) => {
      if (!arm) return;
      arm.rotation.x = p.tumble ? -2.6 : i ? -swing : swing;
      arm.rotation.z = (i ? 1 : -1) * (p.tumble ? 0.7 : 0.25);
    });

    let canRide = s.mode === "ride";
    if (s.mode === "walk") {
      for (let i = 0; i <= city.trainCars; i++) {
        const a = s.train + i * CAR_GAP;
        if (Math.hypot(Math.cos(a) * TRACK_R - p.x, Math.sin(a) * TRACK_R - p.z) < 0.75) canRide = true;
      }
    }
    s.canRide = canRide;
    const near = s.mode === "walk" ? nearest(city.buildings, p.x, p.z)?.id ?? null : null;
    const key = `${near}|${canRide}`;
    if (key !== memo.current.hud) {
      memo.current.hud = key;
      onHud({ near, canRide });
    }
  });

  const coat = "#ff6b4a";
  return (
    <>
      <group ref={body} visible={false}>
        {[-1, 1].map((side, i) => (
          <group key={side} ref={(leg) => { legs.current[i] = leg; }} position={[side * 0.012, 0.038, 0]}>
            <mesh castShadow position-y={-0.019}>
              <boxGeometry args={[0.016, 0.038, 0.02]} />
              <meshStandardMaterial color="#27305a" />
            </mesh>
          </group>
        ))}
        <mesh position-y={0.062} castShadow>
          <cylinderGeometry args={[0.021, 0.032, 0.054, 12]} />
          <meshStandardMaterial color={coat} roughness={0.7} />
        </mesh>
        {[-1, 1].map((side, i) => (
          <group key={side} ref={(arm) => { arms.current[i] = arm; }} position={[side * 0.027, 0.083, 0]}>
            <mesh castShadow position-y={-0.017}>
              <capsuleGeometry args={[0.0075, 0.026, 4, 8]} />
              <meshStandardMaterial color={coat} roughness={0.7} />
            </mesh>
          </group>
        ))}
        <mesh position-y={0.09} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.02, 0.008, 8, 16]} />
          <meshStandardMaterial color="#ffd36e" />
        </mesh>
        <mesh position={[0.012, 0.074, -0.03]} rotation-x={0.3}>
          <boxGeometry args={[0.013, 0.036, 0.005]} />
          <meshStandardMaterial color="#ffd36e" />
        </mesh>
        <mesh position-y={0.116} castShadow>
          <sphereGeometry args={[0.026, 16, 14]} />
          <meshStandardMaterial color="#c98d63" />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.009, 0.118, 0.0245]}>
            <sphereGeometry args={[0.0032, 8, 8]} />
            <meshBasicMaterial color="#20140f" />
          </mesh>
        ))}
        <mesh position-y={0.121}>
          <sphereGeometry args={[0.0285, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color="#2fa39a" />
        </mesh>
        <mesh position-y={0.153}>
          <sphereGeometry args={[0.009, 8, 8]} />
          <meshStandardMaterial color="#fff6e6" />
        </mesh>
        <pointLight position={[0, 0.17, 0.05]} color="#ffd9a0" intensity={0.09} distance={1.1} decay={1.6} />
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

/** Neighbours out for a stroll, each on a lap of their own block. */
export function Townsfolk({ city, stage }: { city: City; stage: RefObject<Stage> }) {
  const coats = useRef<THREE.InstancedMesh>(null);
  const heads = useRef<THREE.InstancedMesh>(null);
  const people = useMemo(() => {
    const random = rng(city.seed ^ 0x9e37);
    return city.buildings.slice(0, 18).map((b) => ({
      x: b.x, z: b.z, at: random() * 4, pace: (0.12 + random() * 0.12) * (random() < 0.5 ? -1 : 1), size: 0.85 + random() * 0.3,
    }));
  }, [city]);
  const temp = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    const color = new THREE.Color();
    const palette = ["#3f6fd8", "#d8476b", "#e8a13a", "#3d9b7a", "#8d63c9", "#e9e2d2"];
    people.forEach((_, i) => coats.current?.setColorAt(i, color.set(palette[i % palette.length])));
    if (coats.current?.instanceColor) coats.current.instanceColor.needsUpdate = true;
  }, [people]);

  useFrame(({ clock }) => {
    const shown = stage.current.t === 1 ? 1 : 0.0001;
    const side = LOT / 2 - 0.04;
    people.forEach((person, i) => {
      const lap = (((person.at + clock.elapsedTime * person.pace) % 4) + 4) % 4;
      const edge = Math.floor(lap);
      const along = (lap - edge) * 2 * side - side;
      const [dx, dz] = edge === 0 ? [along, side] : edge === 1 ? [side, -along] : edge === 2 ? [-along, -side] : [-side, along];
      temp.position.set(person.x + dx, GROUND_Y + 0.01 + Math.abs(Math.sin(clock.elapsedTime * 7 + i)) * 0.004, person.z + dz);
      temp.scale.setScalar(person.size * shown);
      temp.updateMatrix();
      coats.current?.setMatrixAt(i, temp.matrix);
      heads.current?.setMatrixAt(i, temp.matrix);
    });
    if (coats.current) coats.current.instanceMatrix.needsUpdate = true;
    if (heads.current) heads.current.instanceMatrix.needsUpdate = true;
  });

  const geometry = useMemo(() => ({
    coat: new THREE.CylinderGeometry(0.016, 0.03, 0.085, 10).translate(0, 0.043, 0),
    head: new THREE.SphereGeometry(0.021, 12, 10).translate(0, 0.102, 0),
  }), []);
  if (people.length === 0) return null;
  return (
    <>
      <instancedMesh ref={coats} args={[geometry.coat, undefined, people.length]} castShadow frustumCulled={false}>
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
      <instancedMesh ref={heads} args={[geometry.head, undefined, people.length]} castShadow frustumCulled={false}>
        <meshStandardMaterial color="#b98660" />
      </instancedMesh>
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
