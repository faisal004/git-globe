"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { Audio } from "@/lib/audio";
import type { Clock } from "@/lib/clock-tower";
import { handAngles } from "@/lib/clock-time";
import type { Stage } from "@/lib/stage";

const NUMERALS = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];

/** The dial: opal glass in an iron frame, with Roman numerals and a minute track. */
function paintDial() {
  const S = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const c = canvas.getContext("2d")!;
  c.translate(S / 2, S / 2);
  const ring = (r: number, width: number, color: string) => {
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  };
  const glass = c.createRadialGradient(0, 0, 40, 0, 0, 510);
  glass.addColorStop(0, "#fffaf0");
  glass.addColorStop(0.7, "#fdeecb");
  glass.addColorStop(1, "#efd39a");
  c.fillStyle = glass;
  c.beginPath();
  c.arc(0, 0, 512, 0, Math.PI * 2);
  c.fill();
  const ink = "#17223d";
  const gold = "#b9812a";
  ring(500, 22, gold);
  ring(482, 8, ink);
  ring(436, 5, ink);
  ring(290, 5, ink);
  ring(276, 3, gold);
  for (let i = 0; i < 60; i++) {
    c.save();
    c.rotate((i / 60) * Math.PI * 2);
    c.fillStyle = ink;
    if (i % 5) c.fillRect(-3, -478, 6, 38);
    else {
      c.beginPath();
      c.moveTo(0, -434);
      c.lineTo(15, -459);
      c.lineTo(0, -482);
      c.lineTo(-15, -459);
      c.fill();
    }
    c.restore();
  }
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = ink;
  c.font = "700 118px Georgia, 'Times New Roman', serif";
  NUMERALS.forEach((numeral, i) => {
    c.save();
    c.rotate((i / 12) * Math.PI * 2);
    c.translate(0, -360);
    // Condensed, as on a real tower clock.
    c.scale(numeral.length > 3 ? 0.56 : numeral.length > 2 ? 0.68 : 0.82, 1);
    c.fillText(numeral, 0, 4);
    c.restore();
  });
  // Tracery in the middle: twelve petals and a rose.
  for (let i = 0; i < 12; i++) {
    c.save();
    c.rotate((i / 12) * Math.PI * 2);
    c.beginPath();
    c.moveTo(0, -70);
    c.quadraticCurveTo(62, -180, 0, -268);
    c.quadraticCurveTo(-62, -180, 0, -70);
    c.lineWidth = 4;
    c.strokeStyle = "rgb(185 129 42 / 0.75)";
    c.stroke();
    c.beginPath();
    c.arc(0, -205, 13, 0, Math.PI * 2);
    c.fillStyle = "rgb(185 129 42 / 0.55)";
    c.fill();
    c.restore();
  }
  ring(70, 6, gold);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Hands are drawn pointing at twelve, for a dial of radius 1. */
function hand(points: [number, number][]) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  for (const [x, y] of [...points].reverse()) if (x !== 0) shape.lineTo(-x, y);
  return new THREE.ShapeGeometry(shape);
}

/** Four working dials that show the viewer's own time, and a bell that strikes the hour. */
export function ClockTower({ clock, stage, audio, clip }: { clock: Clock; stage: RefObject<Stage>; audio: Audio; clip: THREE.Plane[] }) {
  const hands = useRef<(THREE.Group | null)[]>([]);
  const bell = useRef<THREE.Group>(null);
  const vane = useRef<THREE.Group>(null);
  const strike = useRef({ hour: -1, since: 99, left: 0 });
  const art = useMemo(() => {
    const dial = paintDial();
    return {
      dial,
      face: new THREE.MeshBasicMaterial({ map: dial, clippingPlanes: clip }),
      steel: new THREE.MeshStandardMaterial({ color: "#101a33", roughness: 0.4, metalness: 0.3, clippingPlanes: clip }),
      red: new THREE.MeshStandardMaterial({ color: "#c8372d", roughness: 0.5, clippingPlanes: clip }),
      brass: new THREE.MeshStandardMaterial({ color: "#e0ac45", roughness: 0.28, metalness: 0.75, clippingPlanes: clip }),
      disc: new THREE.CircleGeometry(1, 64),
      rim: new THREE.TorusGeometry(1.02, 0.045, 10, 72),
      hub: new THREE.SphereGeometry(0.07, 16, 12),
      hour: hand([[0.028, -0.16], [0.03, 0.3], [0.085, 0.4], [0.03, 0.5], [0, 0.62]]),
      minute: hand([[0.034, -0.22], [0.026, 0.55], [0.045, 0.62], [0.018, 0.7], [0, 0.93]]),
      second: hand([[0.026, -0.3], [0.026, -0.16], [0.008, -0.14], [0.006, 0.88], [0, 0.9]]),
      bell: new THREE.LatheGeometry(
        [[0.001, 0], [0.018, -0.002], [0.026, -0.014], [0.03, -0.04], [0.036, -0.066], [0.05, -0.088], [0.052, -0.096], [0.044, -0.094], [0.03, -0.07], [0.001, -0.03]]
          .map(([x, y]) => new THREE.Vector2(x, y)), 28),
    };
  }, [clip]);
  useEffect(() => () => {
    for (const thing of Object.values(art)) thing.dispose();
  }, [art]);

  useFrame(({ clock: timer }, delta) => {
    const s = stage.current;
    const now = new Date();
    const turn = handAngles(now);
    for (const group of hands.current) {
      if (!group) continue;
      group.children[0].rotation.z = -turn.hour;
      group.children[1].rotation.z = -turn.minute;
      group.children[2].rotation.z = -turn.second;
    }
    // Opal glass, lit from behind once the evening comes.
    art.face.color.setScalar(THREE.MathUtils.lerp(0.86, 1.12, THREE.MathUtils.smoothstep(s.t, 0.84, 1)));

    const memo = strike.current;
    if (memo.hour !== now.getHours()) {
      if (memo.hour >= 0 && s.mode !== "outside") {
        memo.left = now.getHours() % 12 || 12;
        memo.since = 99;
      }
      memo.hour = now.getHours();
    }
    memo.since += delta;
    if (memo.left > 0 && memo.since > 1.7) {
      memo.left--;
      memo.since = 0;
      audio.bell();
    }
    if (bell.current) {
      const ringing = Math.exp(-memo.since * 0.55) * 0.6;
      bell.current.rotation.z = Math.sin(memo.since * 3.7) * ringing + Math.sin(timer.elapsedTime * 0.8) * 0.02;
    }
    if (vane.current) vane.current.rotation.y = Math.sin(timer.elapsedTime * 0.23) * 1.1 + Math.sin(timer.elapsedTime * 0.71) * 0.25;
  });

  const top = clock.bell + 0.045 + 0.02 + 0.42;
  return (
    <>
      {[0, 1, 2, 3].map((side) => (
        <group key={side} rotation-y={(side * Math.PI) / 2}>
          <group position={[0, clock.y, clock.out + 0.005]} scale={clock.r}>
            <mesh geometry={art.disc} material={art.face} />
            <mesh geometry={art.rim} material={art.brass} castShadow />
            <group ref={(group) => { hands.current[side] = group; }}>
              <mesh geometry={art.hour} material={art.steel} position-z={0.03} />
              <mesh geometry={art.minute} material={art.steel} position-z={0.05} />
              <mesh geometry={art.second} material={art.red} position-z={0.07} />
            </group>
            <mesh geometry={art.hub} material={art.brass} position-z={0.07} />
          </group>
        </group>
      ))}
      <group ref={bell} position={[0, clock.bell, 0]}>
        <mesh geometry={art.bell} material={art.brass} scale={1.25} />
        <mesh material={art.steel} position-y={-0.108}><sphereGeometry args={[0.014, 10, 8]} /></mesh>
        <mesh material={art.steel} position-y={0.005}><boxGeometry args={[0.3, 0.016, 0.02]} /></mesh>
      </group>
      <group ref={vane} position-y={top + 0.105}>
        <mesh material={art.brass}><boxGeometry args={[0.13, 0.006, 0.006]} /></mesh>
        <mesh material={art.brass} position-x={0.072} rotation-z={-Math.PI / 2}><coneGeometry args={[0.014, 0.03, 4]} /></mesh>
        <mesh material={art.brass} position={[-0.055, 0.004, 0]}><boxGeometry args={[0.034, 0.034, 0.004]} /></mesh>
      </group>
    </>
  );
}
