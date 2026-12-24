"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AnimationMixer, Box3, type Mesh, type Object3D } from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";

export type Person = "leo" | "mia";
type Clip = "Idle" | "Walk" | "Talk";
type Prop = "locomotive" | "coach" | "pine" | "street-tree" | "parachute";

export const modelPath = (name: Prop | Person) => `/models/${name}.glb`;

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

export function Character({ name, motion }: { name: Person; motion: () => Clip }) {
  const { scene, animations } = useGLTF(modelPath(name));
  const { model, mixer, actions, scale, ground } = useMemo(() => {
    const model = clone(scene);
    model.traverse(enableShadows);
    const bounds = new Box3().setFromObject(model, true);
    const scale = 0.157 / (bounds.max.y - bounds.min.y);
    const mixer = new AnimationMixer(model);
    const actions = new Map(animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
    return { model, mixer, actions, scale, ground: -bounds.min.y * scale };
  }, [scene, animations]);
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
    mixer.update(Math.min(delta, 0.05));
  });
  return (
    <group position-y={ground} scale={scale}>
      <primitive object={model} dispose={null} />
    </group>
  );
}
