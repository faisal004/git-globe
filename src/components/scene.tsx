"use client";

import { Environment, Lightformer, OrbitControls, PerformanceMonitor, useGLTF } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import type { OrbitControls as Controls } from "three-stdlib";
import { raiseCity, Mesher, SIGN, type Parts } from "@/lib/architecture";
import type { Audio } from "@/lib/audio";
import { builtBy, GLASS_R, GROUND_Y, INNER_R, LOT, PAD, TRACK_R, type Building, type City } from "@/lib/city";
import { emptySeason, seasonAt, type Season } from "@/lib/seasons";
import type { Stage } from "@/lib/stage";
import { furnish } from "@/lib/street";
import { clearance, type Solid } from "@/lib/walk";
import { CAR_GAP, Fireworks, Gifts, Townsfolk, useLook, Visitor, type Hud } from "./inside";
import { Street } from "./street";
import { ClockTower } from "./clock-tower";
import { Model, modelPath } from "./models";

const BUILD_SECONDS = 22;
const FLAKES = 900;
const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

type Props = {
  city: City;
  plate: [string, string];
  stage: RefObject<Stage>;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onDay: (day: number) => void;
  onBuilt: () => void;
  onReady: () => void;
  audio: Audio;
  gifts: number;
  found: number[];
  onFind: (index: number) => void;
  onHud: (hud: Hud) => void;
};

export default function Scene(props: Props) {
  // Slower machines drop to fewer pixels instead of fewer frames.
  const [sharpness, setSharpness] = useState(1.75);
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, sharpness]}
      camera={{ fov: 30, near: 1, far: 90, position: [0, 3, 24] }}
      gl={{ antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.localClippingEnabled = true;
        props.onReady();
      }}
      onPointerMissed={() => props.onSelect(null)}
    >
      <PerformanceMonitor onDecline={() => setSharpness((value) => Math.max(1, value - 0.375))} />
      <World {...props} />
      <EffectComposer multisampling={4}>
        <Bloom intensity={0.55} luminanceThreshold={1.05} luminanceSmoothing={0.2} mipmapBlur />
        <Vignette offset={0.2} darkness={0.3} />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      </EffectComposer>
    </Canvas>
  );
}

/** Buildings wait below the snow. This hides whatever hasn't come up yet. */
const GROUND_CLIP = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -(GROUND_Y - 0.3))];

function useMaterials() {
  return useMemo(() => {
    const clipped = { clippingPlanes: GROUND_CLIP, clipShadows: true };
    return {
      walls: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, ...clipped }),
      ice: new THREE.MeshPhysicalMaterial({
        vertexColors: true, roughness: 0.22, clearcoat: 0.6, transparent: true, opacity: 0.72, ...clipped,
      }),
      lit: new THREE.MeshBasicMaterial({ vertexColors: true, ...clipped }),
      snowcap: new THREE.MeshStandardMaterial({ color: "#f6f9ff", roughness: 0.95, transparent: true, ...clipped }),
      ground: new THREE.MeshStandardMaterial({ roughness: 0.96 }),
      street: new THREE.MeshStandardMaterial({ roughness: 0.9 }),
      iron: new THREE.MeshStandardMaterial({ color: "#2c2f36", roughness: 0.5, metalness: 0.4 }),
      bulb: new THREE.MeshBasicMaterial({ color: "#ffd58a" }),
      star: new THREE.MeshBasicMaterial({ color: "#ffcf5c", ...clipped }),
    };
  }, []);
}
type Materials = ReturnType<typeof useMaterials>;

function World({ city, plate, stage, selected, onSelect, onDay, onBuilt, audio, gifts, found, onFind, onHud }: Props) {
  const materials = useMaterials();
  const parts = useMemo(() => raiseCity(city), [city]);
  const terraces = useMemo(() => parts.flatMap(({ terrace }) => terrace ? [terrace] : []), [parts]);
  const lobbies = useMemo(() => terraces.filter((terrace) => terrace.lobby), [terraces]);
  const street = useMemo(() => furnish(city), [city]);
  const solids = useMemo(() => [...parts.flatMap((part) => part.solids), ...street.solids], [parts, street]);
  const signs = useMemo(() => paintSigns(city.buildings), [city]);
  useEffect(() => () => {
    signs.dispose();
    for (const part of parts) for (const g of [part.walls, part.lit, part.snow]) g.dispose();
  }, [parts, signs]);
  useLook(stage);
  const globe = useRef<THREE.Group>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const sky = useRef<THREE.HemisphereLight>(null);
  const glow = useRef<THREE.PointLight>(null);
  const flakeColor = useRef(new THREE.Color("#fff"));
  const season = useMemo(emptySeason, []);
  const signMaterial = useMemo(() => new THREE.MeshBasicMaterial({ map: signs, clippingPlanes: GROUND_CLIP }), [signs]);
  const work = useMemo(() => ({ day: -1, frame: 0, wobble: 0, night: 0, a: new THREE.Color(), b: new THREE.Color() }), []);
  const { gl } = useThree();
  const contact = useMemo(contactShadow, []);

  useEffect(() => {
    const current = stage.current;
    current.capture = () => gl.domElement.toDataURL("image/png");
    return () => {
      current.capture = null;
    };
  }, [gl, stage]);

  useFrame(({ clock }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const s = stage.current;
    // Shadows move slowly enough to redraw on every other frame.
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = work.frame++ % 2 === 0;
    if (s.playing) {
      s.t = Math.min(1, s.t + Math.min(rawDelta, 0.5) / BUILD_SECONDS);
      if (s.t === 1) {
        s.playing = false;
        s.shake = Math.max(s.shake, 0.75);
        onBuilt();
      }
    }
    const day = Math.floor(s.t * city.lastDay);
    if (day !== work.day) onDay((work.day = day));

    // The year runs by daylight and ends at dusk, so the windows can come on.
    seasonAt(s.t * city.lastDay, city.yearDays, season);
    const night = (work.night = smooth(0.84, 1, s.t));
    const { a, b } = work;
    materials.ground.color.copy(season.ground);
    materials.street.color.set("#5d6072").lerp(a.set("#8f97b0"), season.snow * 0.5);
    materials.snowcap.opacity = season.snow;
    materials.snowcap.visible = season.snow > 0.02;
    materials.lit.color.set("#3d5064").lerp(a.set("#ffffff").multiplyScalar(1.75), night);
    materials.bulb.color.set("#8a8577").lerp(a.set("#ffcf80").multiplyScalar(2.6), night);
    materials.star.color.set("#e9b03d").lerp(a.set("#ffc94f").multiplyScalar(2.2), night);
    flakeColor.current.copy(season.flake);
    signMaterial.color.set("#a9adbd").lerp(a.set("#ffffff").multiplyScalar(1.15), night);
    if (sun.current) {
      sun.current.color.copy(season.sun).lerp(a.set("#8fb1ff"), night);
      sun.current.intensity = 3.1 - night * 1.5;
      const angle = -0.9 + s.t * 1.5;
      sun.current.position.set(Math.sin(angle) * 9, 11, 8);
    }
    if (sky.current) {
      sky.current.color.copy(b.set("#ffffff").lerp(season.glow, 0.25));
      sky.current.groundColor.copy(season.ground).multiplyScalar(0.5);
      sky.current.intensity = 1.15 - night * 0.1;
    }
    if (glow.current) glow.current.intensity = night * 7;

    // The train never stops, whatever else is going on.
    s.train -= delta * (s.playing ? 0.3 : 0.17);

    // Shaking: energy drains away, and the globe rocks while it does.
    s.shake = Math.max(0, s.shake - delta * 0.42);
    work.wobble = THREE.MathUtils.damp(work.wobble, Math.max(0, s.shake - 0.45), 9, delta);
    if (globe.current) {
      const time = clock.elapsedTime * 21;
      globe.current.position.x = Math.sin(time) * work.wobble * 0.5;
      globe.current.position.y = Math.abs(Math.sin(time * 0.7)) * work.wobble * 0.35;
      globe.current.rotation.z = Math.sin(time + 0.6) * work.wobble * 0.09;
    }
  });

  return (
    <>
      <hemisphereLight ref={sky} />
      <directionalLight
        ref={sun}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-camera-far={36}
      />
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={2.4} position={[-6, 5, 5]} scale={[4, 6, 1]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.1} position={[7, 2, 3]} scale={[2, 6, 1]} target={[0, 0, 0]} color="#ffd9ae" />
        <Lightformer form="rect" intensity={1.6} position={[0, -1, 9]} scale={[9, 2.5, 1]} target={[0, -3, 0]} color="#ffe6c4" />
        <Lightformer form="ring" intensity={0.8} position={[0, 8, -4]} scale={5} target={[0, 0, 0]} />
      </Environment>

      <group ref={globe}>
        <Ground city={city} materials={materials} />
        {city.buildings.map((building, i) => (
          <Tower
            key={building.id}
            building={building}
            parts={parts[i]}
            sign={{ index: i, count: city.buildings.length, material: signMaterial }}
            materials={materials}
            stage={stage}
            audio={audio}
            lastDay={city.lastDay}
            selected={selected === building.id}
            onSelect={onSelect}
          />
        ))}
        <Trees city={city} stage={stage} />
        <Street layout={street} stage={stage} glow={materials.bulb} />
        <Train cars={city.trainCars} stage={stage} />
        <Townsfolk city={city} stage={stage} lobbies={lobbies} />
        <Gifts city={city} stage={stage} count={gifts} found={found} onFind={onFind} />
        <Visitor city={city} solids={solids} terraces={terraces} seats={street.seats} stage={stage} audio={audio} onHud={onHud} />
        <Fireworks stage={stage} audio={audio} />
        <pointLight ref={glow} position={[0, 0.9, 0]} color="#ffd2a1" distance={8} decay={1.8} />
        <Snow stage={stage} color={flakeColor} />
        <Glass />
        <Base plate={plate} />
      </group>

      <Sky season={season} stage={stage} />
      <mesh rotation-x={-Math.PI / 2} position={[0.3, -4.41, -0.3]}>
        <planeGeometry args={[17, 17]} />
        <meshBasicMaterial map={contact} transparent depthWrite={false} fog={false} />
      </mesh>
      <CameraRig stage={stage} solids={solids} />
    </>
  );
}

type SignProps = { index: number; count: number; material: THREE.Material };

function Tower({ building, parts, sign, materials, stage, audio, lastDay, selected, onSelect }: {
  building: Building;
  parts: Parts;
  sign: SignProps;
  materials: Materials;
  stage: RefObject<Stage>;
  audio: Audio;
  lastDay: number;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const height = useRef(0);
  const board = useMemo(() => signGeometry(building, sign.index, sign.count), [building, sign.index, sign.count]);

  useFrame((_, delta) => {
    if (!group.current) return;
    const s = stage.current;
    const target = builtBy(building.growth, s.t * lastDay);
    height.current = s.playing || Math.abs(target - height.current) > 0.001
      ? THREE.MathUtils.damp(height.current, target, 7, Math.min(delta, 0.5))
      : target;
    if (s.mode !== "outside") height.current = target;
    group.current.position.y = GROUND_Y - (parts.top + 0.05) * (1 - height.current);
    group.current.visible = height.current > 0.004;
  });

  const pick = (event: ThreeEvent<MouseEvent>) => {
    // Ignore the end of a drag.
    if (event.delta > 6) return;
    event.stopPropagation();
    onSelect(building.id);
  };
  const beacons = building.stars > 0 ? Math.min(5, Math.ceil(Math.log10(building.stars + 1))) : 0;

  return (
    <group
      ref={group}
      position={[building.x, -20, building.z]}
      onClick={pick}
      onPointerOver={() => (document.body.style.cursor = "pointer")}
      onPointerOut={() => (document.body.style.cursor = "")}
    >
      <mesh geometry={parts.walls} material={building.style === "frosted" ? materials.ice : materials.walls} castShadow receiveShadow />
      <mesh geometry={parts.lit} material={materials.lit} />
      {parts.clock && <ClockTower clock={parts.clock} stage={stage} audio={audio} clip={GROUND_CLIP} />}
      {[1, -1].map((side) => (
        <mesh key={side} geometry={board} material={sign.material} position={[0, parts.sign, side * (parts.front + 0.0265)]} rotation-y={side < 0 ? Math.PI : 0} />
      ))}
      <mesh geometry={parts.snow} material={materials.snowcap} receiveShadow />
      {Array.from({ length: beacons }, (_, i) => (
        <mesh key={i} material={materials.star} position={[(i - (beacons - 1) / 2) * 0.1, parts.top + (parts.terrace ? 0.36 : 0.07), 0]}>
          <octahedronGeometry args={[0.042]} />
        </mesh>
      ))}
      {selected && (
        <mesh position-y={parts.top + 0.38} rotation-x={Math.PI}>
          <coneGeometry args={[0.11, 0.22, 4]} />
          <meshBasicMaterial color={[2.4, 0.5, 0.35]} />
        </mesh>
      )}
    </group>
  );
}

function Ground({ city, materials }: { city: City; materials: Materials }) {
  const { mound, pads, lanes } = useMemo(() => {
    const points = [new THREE.Vector2(0, GROUND_Y), new THREE.Vector2(3.9, GROUND_Y)];
    const rim = Math.sqrt(INNER_R ** 2 - (GROUND_Y + 0.02) ** 2);
    points.push(new THREE.Vector2(rim, GROUND_Y - 0.02));
    for (let y = GROUND_Y - 0.1; y > -2.7; y -= 0.1) points.push(new THREE.Vector2(Math.sqrt(INNER_R ** 2 - y ** 2), y));
    const lots = new Mesher();
    const white = new THREE.Color("#fff");
    for (const lot of city.lots) lots.box(lot.x, GROUND_Y + 0.004, lot.z, PAD, 0.03, PAD, white);
    // Lane markings down the middle of every road.
    const lanes = new Mesher();
    const paint = new THREE.Color("#fff");
    for (let k = -4; k < 4; k++) {
      const across = (k + 0.5) * LOT;
      for (let at = -3.8; at < 3.8; at += 0.17) {
        const off = Math.abs((((at / LOT + 0.5) % 1) + 1) % 1);
        if (Math.hypot(across, at) > 3.8 || off < 0.12 || off > 0.88) continue;
        lanes.box(across, GROUND_Y + 0.004, at, 0.012, 0.004, 0.08, paint);
        lanes.box(at, GROUND_Y + 0.004, across, 0.08, 0.004, 0.012, paint);
      }
    }
    return { mound: new THREE.LatheGeometry(points.reverse(), 72), pads: lots.build(), lanes: lanes.build() };
  }, [city]);
  const ties = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const rail = ties.current;
    if (!rail) return;
    const tie = new THREE.Object3D();
    for (let i = 0; i < rail.count; i++) {
      const angle = (i / rail.count) * Math.PI * 2;
      tie.position.set(Math.cos(angle) * TRACK_R, GROUND_Y + 0.004, Math.sin(angle) * TRACK_R);
      tie.rotation.y = -angle;
      tie.updateMatrix();
      rail.setMatrixAt(i, tie.matrix);
    }
    rail.instanceMatrix.needsUpdate = true;
  }, []);
  const asphalt = useMemo(() => {
    const side = 128;
    const pixels = new Uint8Array(side * side * 4);
    let seed = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      seed = (Math.imul(1664525, seed) + 1013904223) | 0;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 159 + (seed >>> 24) * 0.34;
      pixels[i + 3] = 255;
    }
    const texture = new THREE.DataTexture(pixels, side, side);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.setScalar(25);
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
  }, []);
  useEffect(() => {
    const street = materials.street;
    street.map = asphalt;
    street.bumpMap = asphalt;
    street.bumpScale = 0.002;
    street.needsUpdate = true;
    return () => { asphalt.dispose(); };
  }, [asphalt, materials]);
  return (
    <>
      <mesh geometry={mound} material={materials.ground} receiveShadow />
      <mesh rotation-x={-Math.PI / 2} position-y={GROUND_Y + 0.006} material={materials.street} receiveShadow>
        <circleGeometry args={[3.92, 64]} />
      </mesh>
      <mesh geometry={pads} material={materials.ground} receiveShadow />
      <mesh geometry={lanes} receiveShadow>
        <meshStandardMaterial color="#f3e3b8" roughness={0.8} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={GROUND_Y + 0.001} receiveShadow>
        <ringGeometry args={[TRACK_R - 0.136, TRACK_R + 0.136, 144]} />
        <meshStandardMaterial color="#66605e" roughness={0.98} />
      </mesh>
      <instancedMesh ref={ties} args={[undefined, undefined, 198]} receiveShadow>
        <boxGeometry args={[0.218, 0.013, 0.044]} />
        <meshStandardMaterial color="#49403b" roughness={0.86} />
      </instancedMesh>
      {[-0.055, 0.055].map((offset) => (
        <mesh key={offset} rotation-x={-Math.PI / 2} position-y={GROUND_Y + 0.02} material={materials.iron}>
          <torusGeometry args={[TRACK_R + offset, 0.012, 5, 128]} />
        </mesh>
      ))}
    </>
  );
}

function Trees({ city, stage }: { city: City; stage: RefObject<Stage> }) {
  const pine = useGLTF(modelPath("pine")).scene;
  const broadleaf = useGLTF(modelPath("street-tree")).scene;
  const types = useMemo(() => [broadleaf, pine].map((scene, kind) => {
    scene.updateMatrixWorld(true);
    const parts: THREE.Mesh[] = [];
    scene.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) parts.push(object as THREE.Mesh);
    });
    return { parts, trees: city.trees.filter((tree) => Number(tree.pine) === kind) };
  }), [broadleaf, pine, city]);
  const meshes = useRef<(THREE.InstancedMesh | null)[][]>([[], []]);
  const temp = useMemo(() => new THREE.Object3D(), []);
  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const previous = useRef(-1);

  useFrame(() => {
    const t = stage.current.t;
    if (previous.current === t) return;
    previous.current = t;
    const day = t * city.lastDay;
    types.forEach(({ trees, parts }, kind) => {
      trees.forEach((tree, i) => {
        const grown = smooth(tree.day - 1, tree.day + 16, Math.min(day + (t === 1 ? 20 : 0), 400));
        temp.position.set(tree.x, GROUND_Y + 0.014, tree.z);
        temp.rotation.y = i * 1.7;
        temp.scale.setScalar(Math.max(0.0001, tree.s * grown));
        temp.updateMatrix();
        parts.forEach((part, j) => {
          meshes.current[kind][j]?.setMatrixAt(i, matrix.multiplyMatrices(temp.matrix, part.matrixWorld));
        });
      });
      for (const part of meshes.current[kind]) if (part) part.instanceMatrix.needsUpdate = true;
    });
  });

  return types.flatMap(({ trees, parts }, kind) => trees.length === 0 ? [] : parts.map((part, index) => (
    <instancedMesh
      key={part.uuid} ref={(mesh) => { meshes.current[kind][index] = mesh; }}
      args={[part.geometry, part.material, trees.length]} castShadow frustumCulled={false} dispose={null}
    />
  )));
}

const PUFFS = 22;

/** Steam that is thick in the middle, soft at the rim, and thins as each puff grows. */
function steamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying float facing;
      varying float fade;
      void main() {
        vec4 at = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
        facing = max(dot(n, normalize(-at.xyz)), 0.0);
        fade = 1.0 - smoothstep(0.45, 2.1, length(instanceMatrix[0].xyz));
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      varying float facing;
      varying float fade;
      void main() {
        gl_FragColor = vec4(1.0, 0.95, 0.9, facing * facing * facing * fade * 0.42);
        #include <colorspace_fragment>
      }`,
  });
}

function Train({ cars, stage }: { cars: number; stage: RefObject<Stage> }) {
  const group = useRef<THREE.Group>(null);
  const steam = useRef<THREE.InstancedMesh>(null);
  const puff = useMemo(steamMaterial, []);
  const temp = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    const { train } = stage.current;
    if (group.current) group.current.rotation.y = -train;
    // Each puff stays where the chimney was, rising and spreading.
    for (let i = 0; i < PUFFS; i++) {
      const age = (clock.elapsedTime * 0.55 + i / PUFFS) % 1;
      const a = train - 0.035 + age * 0.21;
      const r = TRACK_R - age * 0.12;
      temp.position.set(Math.cos(a) * r, GROUND_Y + 0.265 + age * 0.43, Math.sin(a) * r);
      temp.scale.setScalar(0.4 + Math.sqrt(age) * 1.7);
      temp.updateMatrix();
      steam.current?.setMatrixAt(i, temp.matrix);
    }
    if (steam.current) steam.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <group ref={group} position-y={GROUND_Y + 0.03}>
        {Array.from({ length: cars + 1 }, (_, i) => {
          const a = i * CAR_GAP;
          return (
            <group key={i} position={[Math.cos(a) * TRACK_R, 0, Math.sin(a) * TRACK_R]} rotation-y={Math.PI - a}>
              <Model name={i === 0 ? "locomotive" : "coach"} />
            </group>
          );
        })}
      </group>
      <instancedMesh ref={steam} args={[undefined, puff, PUFFS]} frustumCulled={false} raycast={() => null}>
        <icosahedronGeometry args={[0.045, 2]} />
      </instancedMesh>
    </>
  );
}

const SIGN_COLUMNS = 4;

/** Every sign in one picture, so all of them share a texture. */
function paintSigns(buildings: Building[]) {
  const [w, h] = [512, 72];
  const canvas = document.createElement("canvas");
  canvas.width = w * SIGN_COLUMNS;
  canvas.height = h * Math.max(1, Math.ceil(buildings.length / SIGN_COLUMNS));
  const c = canvas.getContext("2d")!;
  c.textAlign = "center";
  c.textBaseline = "middle";
  buildings.forEach((b, i) => {
    const [x, y] = [(i % SIGN_COLUMNS) * w, Math.floor(i / SIGN_COLUMNS) * h];
    c.fillStyle = b.style === "frosted" ? "#6f86a3" : "#1d2338";
    c.fillRect(x, y, w, h);
    c.fillStyle = "#ffe9bd";
    const size = Math.min(46, (46 * (w - 40)) / Math.max(1, measure(c, b.name)));
    c.font = `400 ${size}px Caprasimo, serif`;
    c.fillText(b.name, x + w / 2, y + h / 2 + 2);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function measure(c: CanvasRenderingContext2D, text: string) {
  c.font = '400 46px Caprasimo, serif';
  return c.measureText(text).width;
}

function signGeometry(b: Building, index: number, count: number) {
  const geometry = new THREE.PlaneGeometry(SIGN.width(b), SIGN.h);
  const rows = Math.max(1, Math.ceil(count / SIGN_COLUMNS));
  const uv = geometry.attributes.uv;
  const [column, row] = [index % SIGN_COLUMNS, Math.floor(index / SIGN_COLUMNS)];
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (column + uv.getX(i)) / SIGN_COLUMNS, 1 - (row + 1 - uv.getY(i)) / rows);
  return geometry;
}

/** Flakes, petals, fireflies or leaves, depending on the month. */
function Snow({ stage, color }: { stage: RefObject<Stage>; color: RefObject<THREE.Color> }) {
  const points = useRef<THREE.Points>(null);
  const flakes = useMemo(() => {
    const position = new Float32Array(FLAKES * 3);
    const velocity = new Float32Array(FLAKES * 3);
    for (let i = 0; i < FLAKES; i++) drop(position, i, true);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    const material = new THREE.PointsMaterial({ size: 0.15, map: softDot(), transparent: true, depthWrite: false, opacity: 0.95 });
    return { position, velocity, geometry, material, last: 0 };
  }, []);

  useFrame(({ clock }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.04);
    const { position: p, velocity: v } = flakes;
    const energy = stage.current.shake;
    const kicked = energy > flakes.last + 0.05;
    flakes.last = energy;
    flakes.material.color.copy(color.current);
    // From down in the street, a flake should look like a flake and not a football.
    flakes.material.size = THREE.MathUtils.lerp(0.15, 0.034, stage.current.blend);
    const time = clock.elapsedTime;
    const limit = INNER_R - 0.08;
    const swirl = Math.min(1, energy) ** 2;

    for (let i = 0; i < FLAKES; i++) {
      const [x, y, z] = [i * 3, i * 3 + 1, i * 3 + 2];
      const phase = i * 12.9898;
      if (kicked) {
        v[x] += Math.sin(phase * 1.3) * 5 * energy;
        v[y] += (2.5 + Math.sin(phase * 2.1) * 4) * energy;
        v[z] += Math.cos(phase * 1.7) * 5 * energy;
      }
      // Water: things swirl round the middle, slow down, then sink.
      const drag = Math.exp(-delta * 1.5);
      v[x] = v[x] * drag + (-p[z] * 1.5 * swirl + Math.sin(time * 0.7 + phase) * 0.14) * delta * 1.5;
      v[z] = v[z] * drag + (p[x] * 1.5 * swirl + Math.cos(time * 0.6 + phase) * 0.14) * delta * 1.5;
      v[y] = v[y] * drag + (-0.42 - (i % 7) * 0.03 + Math.sin(time * 3 + phase) * 2.4 * swirl) * delta * 1.5;
      p[x] += v[x] * delta;
      p[y] += v[y] * delta;
      p[z] += v[z] * delta;

      const r = Math.hypot(p[x], p[y], p[z]);
      if (r > limit) {
        const k = limit / r;
        const push = (v[x] * p[x] + v[y] * p[y] + v[z] * p[z]) / (r * r);
        for (const axis of [x, y, z]) {
          if (push > 0) v[axis] -= p[axis] * push;
          p[axis] *= k;
        }
      }
      if (p[y] < GROUND_Y + 0.03) {
        p[y] = GROUND_Y + 0.03;
        v[x] = v[y] = v[z] = 0;
        // Rest on the ground a while, then fall again.
        if (energy < 0.3 && Math.random() < delta * 0.3) drop(p, i, false);
      }
    }
    flakes.geometry.attributes.position.needsUpdate = true;
  });
  return <points ref={points} geometry={flakes.geometry} material={flakes.material} frustumCulled={false} raycast={() => null} renderOrder={1} />;
}

function drop(p: Float32Array, i: number, anywhere: boolean) {
  const r = Math.sqrt(Math.random()) * 4.4;
  const a = Math.random() * Math.PI * 2;
  const roof = Math.sqrt(Math.max(0, (INNER_R - 0.15) ** 2 - r * r));
  p[i * 3] = Math.cos(a) * r;
  p[i * 3 + 1] = anywhere ? GROUND_Y + 0.05 + Math.random() * Math.max(0, roof - GROUND_Y) : roof;
  p[i * 3 + 2] = Math.sin(a) * r;
}

function softDot() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0.35, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(canvas);
}

/** A soft shadow where the base meets the table. */
function contactShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(128, 128, 60, 128, 128, 128);
  gradient.addColorStop(0, "rgba(0,0,0,.75)");
  gradient.addColorStop(0.35, "rgba(0,0,0,.42)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

function Glass() {
  const material = useMemo(() => new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 vNormal; varying vec3 vView;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-p.xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 vNormal; varying vec3 vView;
      // A window reflected in the glass, bent along its edge.
      float pane(vec2 n, float a0, float a1, float r0, float r1) {
        float a = atan(n.y, n.x); float r = length(n);
        return smoothstep(a0, a0 + .03, a) * smoothstep(a1, a1 - .03, a)
             * smoothstep(r0, r0 + .02, r) * smoothstep(r1, r1 - .02, r);
      }
      void main() {
        vec3 n = normalize(vNormal);
        float facing = clamp(dot(n, normalize(vView)), 0.0, 1.0);
        float rim = pow(1.0 - facing, 3.2);
        float shine = pane(n.xy, 2.06, 2.36, .75, .85) + pane(n.xy, 2.41, 2.76, .75, .85);
        shine += .45 * pane(n.xy, -.75, -.30, .87, .92);
        float alpha = rim * .62 + shine * .17 + .015;
        vec3 color = mix(vec3(.62, .78, .92), vec3(1.0), clamp(shine, 0.0, 1.0));
        gl_FragColor = vec4(color, alpha);
      }`,
  }), []);
  return (
    <mesh material={material} raycast={() => null} renderOrder={2}>
      <sphereGeometry args={[GLASS_R, 96, 64, 0, Math.PI * 2, 0, Math.PI * 0.635]} />
    </mesh>
  );
}

const PLATE = { r: 4.86, h: 0.98, arc: 1.16 };

function Base({ plate }: { plate: [string, string] }) {
  const { body, trim, texture } = useMemo(() => {
    const at = (points: [number, number][]) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 128);
    return {
      body: at([[5.2, -4.4], [5.2, -4.12], [5.02, -3.98], [4.82, -3.86], [4.82, -2.62], [4.7, -2.46], [4.45, -2.36]]),
      trim: [
        at([[4.86, -3.86], [4.93, -3.82], [4.93, -3.76], [4.83, -3.72]]),
        at([[4.44, -2.38], [4.66, -2.34], [4.7, -2.24], [4.6, -2.12], [4.46, -2.1]]),
      ],
      texture: engrave(plate),
    };
  }, [plate]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <>
      <mesh geometry={body} castShadow receiveShadow>
        <meshPhysicalMaterial color="#0d5450" roughness={0.38} clearcoat={0.8} clearcoatRoughness={0.18} side={THREE.DoubleSide} />
      </mesh>
      {trim.map((geometry, i) => (
        <mesh key={i} geometry={geometry}>
          <meshStandardMaterial color="#d9a441" metalness={0.9} roughness={0.28} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <mesh position-y={-3.24}>
        <cylinderGeometry args={[PLATE.r, PLATE.r, PLATE.h, 48, 1, true, -PLATE.arc / 2, PLATE.arc]} />
        <meshStandardMaterial map={texture} emissiveMap={texture} emissive="#ffffff" emissiveIntensity={0.28} metalness={0.3} roughness={0.42} />
      </mesh>
    </>
  );
}

/** The brass plate on the front, drawn with the page's own display font. */
function engrave([title, detail]: [string, string]) {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = Math.round((2048 * PLATE.h) / (PLATE.r * PLATE.arc));
  const c = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  const metal = c.createLinearGradient(0, 0, w, h);
  metal.addColorStop(0, "#e9bf68");
  metal.addColorStop(0.45, "#f6dc9b");
  metal.addColorStop(1, "#d39d3f");
  c.fillStyle = metal;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = "#6b3d12";
  c.lineWidth = 6;
  c.strokeRect(24, 24, w - 48, h - 48);
  c.fillStyle = "#4a250b";
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  const fit = (text: string, family: string, size: number, weight: number) => {
    c.font = `${weight} ${size}px ${family}`;
    const width = c.measureText(text).width;
    if (width > w - 200) c.font = `${weight} ${(size * (w - 200)) / width}px ${family}`;
  };
  fit(title, 'Caprasimo, serif', 176, 400);
  c.fillText(title, w / 2, h * 0.55);
  fit(detail, 'Figtree, sans-serif', 68, 600);
  c.fillText(detail, w / 2, h * 0.81);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Outside it's a painted backdrop. Inside it wraps right round you, with stars at night. */
function Sky({ season, stage }: { season: Season; stage: RefObject<Stage> }) {
  const mesh = useRef<THREE.Mesh>(null);
  const { size } = useThree();
  const material = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      top: { value: season.top }, bottom: { value: season.bottom }, glow: { value: season.glow },
      at: { value: new THREE.Vector2(0.67, 0.4) }, aspect: { value: 1 }, inside: { value: 0 }, night: { value: 0 },
    },
    vertexShader: `
      varying vec4 vClip; varying vec3 vDirection;
      void main() {
        vDirection = position;
        vClip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = vClip;
      }`,
    fragmentShader: `
      uniform vec3 top, bottom, glow; uniform vec2 at; uniform float aspect, inside, night;
      varying vec4 vClip; varying vec3 vDirection;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main() {
        vec2 uv = vClip.xy / vClip.w * .5 + .5;
        vec3 d = normalize(vDirection);
        float height = mix(smoothstep(-.05, 1.0, uv.y), smoothstep(-.02, .75, d.y), inside);
        vec3 color = mix(bottom, top, height);
        float away = length((uv - at) * vec2(aspect, 1.0)) / min(1.0, aspect * 1.4);
        float halo = mix(exp(-away * away * 4.2) * .86, exp(-max(d.y, 0.0) * 5.5) * .55, inside);
        color = mix(color, glow, halo);
        vec3 cell = floor(d * 90.0);
        float star = step(.9965, hash(cell)) * smoothstep(.45, .1, length(fract(d * 90.0) - .5));
        color += star * night * inside * smoothstep(.08, .4, d.y) * 1.4;
        // Outside, the globe stands in front of snowy hills and pine ridges.
        float x = (uv.x - .5) * aspect;
        float sparkle = step(.9985, hash(vec3(floor(gl_FragCoord.xy / 3.0), 2.0))) * smoothstep(.5, .9, uv.y);
        color += sparkle * night * (1.0 - inside) * .55;
        vec3 land = color;
        for (int i = 0; i < 3; i++) {
          float f = float(i);
          float line = .33 - f * .105 + .030 * sin(x * (2.1 + f) + f * 2.4 + .6) + .014 * sin(x * (5.3 - f) + f * 4.1);
          float cell = x * (74.0 - f * 17.0) + f * 3.7;
          float size = .3 + .7 * hash(vec3(floor(cell), f, 5.0));
          float grove = smoothstep(-.1, .5, sin(x * 1.9 + f * 2.1));
          // Three stacked skirts make a fir.
          float side = abs(fract(cell) - .5) * 2.1;
          float fir = max(0.0, max(1.0 - side * 3.2, max(.72 - side * 1.25, .42 - side * .42)));
          float tree = fir * size * grove * (.030 + f * .013);
          float soft = 1.5 * fwidth(uv.y);
          vec3 slope = mix(mix(bottom, glow, .20 - f * .07), top, .18 + f * .30);
          vec3 snowy = mix(slope, glow, .22 * smoothstep(line - .09, line, uv.y));
          land = mix(land, slope * .62, smoothstep(line + tree + soft, line + tree, uv.y));
          land = mix(land, snowy, smoothstep(line + soft, line, uv.y));
        }
        color = mix(color, land, 1.0 - inside);
        color += (hash(vec3(gl_FragCoord.xy, 1.0)) - .5) / 200.0;
        gl_FragColor = vec4(color, 1.0);
      }`,
  }), [season]);
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    const u = material.uniforms;
    mesh.current?.position.copy(camera.position);
    point.set(0, -0.6, 0).project(camera);
    if (stage.current.blend === 0) u.at.value.set(point.x * 0.5 + 0.5, point.y * 0.5 + 0.5);
    u.aspect.value = size.width / size.height;
    u.inside.value = smooth(0.35, 0.75, stage.current.blend);
    u.night.value = smooth(0.84, 1, stage.current.t);
  });
  return (
    <mesh ref={mesh} material={material} renderOrder={-10} frustumCulled={false} raycast={() => null}>
      <sphereGeometry args={[30, 48, 32]} />
    </mesh>
  );
}

const TARGET = new THREE.Vector3(0, -0.1, 0);
const DIVE_SECONDS = 2.6;

/** Frames the globe from outside, dives through the glass, and follows you around inside. */
function CameraRig({ stage, solids }: { stage: RefObject<Stage>; solids: Solid[] }) {
  const controls = useRef<Controls>(null);
  const { camera, size } = useThree();
  const distance = useRef(24);
  const view = useMemo(() => ({
    out: new THREE.Vector3(), outLook: new THREE.Vector3(), in: new THREE.Vector3(), inLook: new THREE.Vector3(),
    look: new THREE.Vector3(), room: 0.6, diving: false,
    show: 0, high: new THREE.Vector3(), sky: new THREE.Vector3(0, 1.45, 0),
    still: matchMedia("(prefers-reduced-motion: reduce)").matches,
  }), []);

  /** k is 0 for the framed view from outside and 1 for full screen inside. */
  const lens = (k: number) => {
    const c = camera as THREE.PerspectiveCamera;
    const wide = size.width >= 900;
    c.fov = THREE.MathUtils.lerp(30, size.width < size.height ? 68 : 56, k);
    c.near = THREE.MathUtils.lerp(1, 0.015, smooth(0, 0.6, k));
    c.far = distance.current + 70;
    c.setViewOffset(
      size.width, size.height,
      wide ? -size.width * 0.17 * (1 - k) : 0, wide ? 0 : size.height * 0.19 * (1 - k),
      size.width, size.height,
    );
  };

  useEffect(() => {
    const wide = size.width >= 900;
    // The part of the canvas the globe should fill.
    const free = wide ? { w: size.width * 0.62, h: size.height } : { w: size.width, h: size.height * 0.62 };
    const unitsPerPixel = Math.max(13.2 / free.h, 11.8 / free.w);
    distance.current = (unitsPerPixel * size.height) / (2 * Math.tan(THREE.MathUtils.degToRad(15)));
    const direction = camera.position.clone().sub(TARGET).normalize();
    if (stage.current.blend === 0) camera.position.copy(TARGET).addScaledVector(direction, distance.current);
    lens(stage.current.blend);
    controls.current?.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, size]);

  /** One slow turn over the year, ending with the name plate at the front. */
  const outside = (into: THREE.Vector3) => {
    const { t } = stage.current;
    const angle = -((1 - t) ** 1.6) * Math.PI * 1.5;
    const lift = 0.3 - 0.14 * smooth(0.75, 1, t);
    return into.set(
      Math.sin(angle) * Math.cos(lift), Math.sin(lift), Math.cos(angle) * Math.cos(lift),
    ).multiplyScalar(distance.current).add(TARGET);
  };

  useFrame((_, rawDelta) => {
    const s = stage.current;
    const delta = Math.min(rawDelta, 0.1);
    const inside = s.mode !== "outside";
    if (!controls.current) return;
    controls.current.enabled = !inside && s.blend === 0;

    if (!inside && s.blend === 0) {
      view.diving = false;
      if (s.held) return;
      camera.position.copy(outside(view.out));
      controls.current.update();
      return;
    }

    if (!view.diving) {
      view.diving = true;
      view.out.copy(camera.position);
      view.outLook.copy(TARGET);
    }
    if (!inside) outside(view.out);
    s.blend = THREE.MathUtils.clamp(s.blend + ((inside ? 1 : -1) * delta) / DIVE_SECONDS, 0, 1);

    const p = s.player;
    const riding = s.mode === "ride";
    const yaw = s.look.yaw + (riding ? -(s.train + CAR_GAP) : 0);
    const { pitch } = s.look;
    if (inside) {
      view.inLook.set(p.x, p.y + (s.parachute ? 0.22 : 0.122), p.z);
      const direction: [number, number, number] = [
        Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch),
      ];
      const wanted = riding || s.parachute ? 0.9 : 0.62;
      const room = clearance(solids, [view.inLook.x, view.inLook.y, view.inLook.z], direction, wanted);
      // Pull in at once when a wall gets close, but ease back out.
      view.room = room < view.room ? room : THREE.MathUtils.damp(view.room, room, 4, delta);
      view.in.set(...direction).multiplyScalar(view.room).add(view.inLook);
      view.in.y = Math.max(view.in.y, GROUND_Y + 0.05);
      // With a wall right behind you, rise above the hero's head instead of pressing into the hero's face.
      const rise = Math.max(0, 0.34 - view.room) * 1.25;
      if (rise > 0) view.in.y += Math.max(0, clearance(solids, [view.in.x, view.in.y, view.in.z], [0, 1, 0], rise) - 0.02);

      // Stand still during the fireworks and the camera rises over the rooftops.
      const busy = p.speed > 0.05 || s.look.dragging || s.shake > 0.3;
      const watching = s.party !== null && s.party < 11.5 && !busy && !view.still;
      view.show = THREE.MathUtils.damp(view.show, watching ? 1 : 0, watching ? 1.6 : 4, delta);
      if (view.show > 0.001) {
        const angle = s.look.yaw + (s.party ?? 0) * 0.05;
        view.high.set(Math.sin(angle) * 4, 1.35, Math.cos(angle) * 4);
        const y = THREE.MathUtils.lerp(view.in.y, view.high.y, Math.sqrt(view.show));
        view.in.lerp(view.high, view.show).setY(y);
        view.inLook.lerp(view.sky, view.show);
      }
    }

    const k = THREE.MathUtils.smootherstep(s.blend, 0, 1);
    camera.position.lerpVectors(view.out, view.in, k);
    view.look.lerpVectors(view.outLook, view.inLook, smooth(0, 0.8, s.blend));
    camera.lookAt(view.look);
    lens(k);
    if (s.blend === 0) s.held = false;
  });

  return (
    <OrbitControls
      ref={controls}
      target={[0, -0.1, 0]}
      enablePan={false}
      enableDamping
      minDistance={9}
      maxDistance={60}
      minPolarAngle={0.5}
      maxPolarAngle={1.56}
      onStart={() => {
        stage.current.held = true;
      }}
    />
  );
}
