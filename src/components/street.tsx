"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { Stage } from "@/lib/stage";
import { METRE, PROPS, type PropKind, type Street as Layout } from "@/lib/street";
import { Character, modelPath, NEIGHBOURS } from "./models";

/** Every copy of one prop, in a draw call per material. */
function Copies({ kind, layout, glow }: { kind: PropKind; layout: Layout; glow: THREE.Material }) {
  const { scene } = useGLTF(modelPath(kind));
  const placed = useMemo(() => layout.props.filter((prop) => prop.kind === kind), [kind, layout]);
  const parts = useMemo(() => {
    scene.updateMatrixWorld(true);
    const found: THREE.Mesh[] = [];
    scene.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) found.push(object as THREE.Mesh);
    });
    return found;
  }, [scene]);
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  useLayoutEffect(() => {
    const at = new THREE.Object3D();
    const matrix = new THREE.Matrix4();
    placed.forEach((prop, i) => {
      at.position.set(prop.x, prop.y, prop.z);
      at.rotation.y = (prop.turn * Math.PI) / 2;
      at.scale.setScalar(METRE);
      at.updateMatrix();
      parts.forEach((part, j) => meshes.current[j]?.setMatrixAt(i, matrix.multiplyMatrices(at.matrix, part.matrixWorld)));
    });
    for (const mesh of meshes.current) if (mesh) mesh.instanceMatrix.needsUpdate = true;
  }, [placed, parts]);
  if (placed.length === 0) return null;
  return parts.map((part, j) => {
    const lit = (part.material as THREE.Material).name === "glow";
    return (
      <instancedMesh
        key={part.uuid} ref={(mesh) => { meshes.current[j] = mesh; }}
        args={[part.geometry, lit ? glow : part.material, placed.length]}
        castShadow={!lit} receiveShadow={!lit} frustumCulled={false} raycast={() => null} dispose={null}
      />
    );
  });
}

export function Street({ layout, stage, glow }: { layout: Layout; stage: RefObject<Stage>; glow: THREE.Material }) {
  const regulars = useRef<THREE.Group>(null);
  const lamps = useRef<(THREE.PointLight | null)[]>([]);
  useFrame(() => {
    const { t } = stage.current;
    if (regulars.current) regulars.current.visible = t === 1;
    for (const lamp of lamps.current) if (lamp) lamp.intensity = 0.09 * THREE.MathUtils.smoothstep(t, 0.84, 1);
  });
  return (
    <>
      {PROPS.map((kind) => <Copies key={kind} kind={kind} layout={layout} glow={glow} />)}
      {layout.cafes.map((cafe, i) => (
        <pointLight key={i} ref={(lamp) => { lamps.current[i] = lamp; }} position={[cafe.x, -1.6 + 0.24, cafe.z + 0.03]} color="#ffbf78" distance={0.9} decay={1.6} intensity={0} />
      ))}
      <group ref={regulars} visible={false}>
        {layout.people.map((person, i) => (
          <group key={i} position={[person.x, person.y, person.z]} rotation-y={person.face}>
            <Character name={NEIGHBOURS[(i * 3 + 1) % 4]} motion={() => person.pose} />
          </group>
        ))}
      </group>
    </>
  );
}
