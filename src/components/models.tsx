"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AnimationMixer, Box3, type Mesh, type Object3D } from "three";
import type { PropKind } from "@/lib/street";
import { clone } from "three/addons/utils/SkeletonUtils.js";

/** The hero is the player. Everyone else is dressed down so the hero stands out. */
export type Person = "hero" | Neighbour;
export type Neighbour = "baker" | "grandpa" | "student" | "skater";
export const NEIGHBOURS: Neighbour[] = ["baker", "skater", "grandpa", "student"];
/** Neighbours only have Idle, Walk and Talk. */
export type Clip = "Idle" | "Walk" | "Talk" | "Run" | "Jump" | "Fall" | "Glide" | "Sit" | "Cheer";
type Prop = "locomotive" | "coach" | "pine" | "street-tree" | "parachute";

export const modelPath = (name: Prop | Person | PropKind) => `/models/${name}.glb`;

function enableShadows(object: Object3D) {
  if ((object as Mesh).isMesh) object.castShadow = object.receiveShadow = true;
}

export function Model({ name }: { name: Prop }) {
  const { scene } = useGLTF(modelPath(name));
  const model = useMemo(() => {
    const copy = scene.clone();
    copy.traverse(enableShadows);
    return copy;
  }, [scene]);
  return <primitive object={model} dispose={null} />;
}

/** `stride` ties walking and running to the ground covered, in radians, so feet land with the footsteps. */
export function Character({ name, motion, stride, height = 0.15 }: {
  name: Person; motion: () => Clip; stride?: () => number; height?: number;
}) {
  const { scene, animations } = useGLTF(modelPath(name));
  const { model, mixer, actions, scale, ground } = useMemo(() => {
    const model = clone(scene);
    model.traverse((object) => {
      enableShadows(object);
      // Limbs swing outside the resting bounds.
      object.frustumCulled = false;
    });
    const bounds = new Box3().setFromObject(model, true);
    const scale = height / (bounds.max.y - bounds.min.y);
    const mixer = new AnimationMixer(model);
    const actions = new Map(animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
    return { model, mixer, actions, scale, ground: -bounds.min.y * scale };
  }, [scene, animations, height]);
  const current = useRef<string | null>(null);

  useEffect(() => () => {
    mixer.stopAllAction();
    current.current = null;
  }, [mixer]);

  useFrame((_, delta) => {
    if (model.parent?.parent && !model.parent.parent.visible) return;
    const requested = motion();
    const next = actions.has(requested) ? requested : "Idle";
    if (next !== current.current) {
      if (current.current) actions.get(current.current)?.fadeOut(0.16);
      actions.get(next)?.reset().fadeIn(0.16).play();
      current.current = next;
    }
    if (stride) {
      for (const moving of ["Walk", "Run"]) {
        const action = actions.get(moving);
        if (!action) continue;
        const turns = stride() / (Math.PI * 2) + 0.33;
        action.timeScale = 0;
        action.time = (((turns % 1) + 1) % 1) * action.getClip().duration;
      }
    }
    mixer.update(Math.min(delta, 0.05));
  });
  return (
    <group position-y={ground} scale={scale}>
      <primitive object={model} dispose={null} />
    </group>
  );
}
