"use client";
import { ContactShadows, Environment, Html, Lightformer, OrbitControls, PointerLockControls, useGLTF } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import * as THREE from "three";
import type { FloorPlan, FurnitureCatalogItem, Material, SceneState } from "@/lib/types";
import { FurnitureLayer } from "./furniture";
import { HIGHLIGHT, ROLE_DEFAULT, archMaterial, libraryMaterial } from "./materials";
import { collectGroups, type Group } from "./model-groups";

export type Mode = "architectural" | "presentation";
export type Nav = "orbit" | "walk";

export interface Pose { position: [number, number, number]; target: [number, number, number]; fov?: number }
export interface ViewportApi {
  getPose(): Required<Pose>;
  setPose(p: Pose): void;
  /** Renders the current view at an exact pixel size and returns a PNG data URL. */
  capture(width: number, height: number): string;
  topView(): void;
  frame(): void;
  snapshot(): string;
}

interface Props {
  url: string;
  mode: Mode;
  nav: Nav;
  scene: SceneState;
  library: Record<string, Material>;
  selected: string | null;
  hidden: Set<string>;
  floorplan: FloorPlan | null;
  onGroups(g: Group[]): void;
  onSelect(key: string | null): void;
  onBounds(b: THREE.Box3): void;
  bounds: THREE.Box3 | null;
  walkStart: THREE.Vector3 | null;
  apiRef: Ref<ViewportApi>;
  onLockChange(locked: boolean): void;
  catalog: Record<string, FurnitureCatalogItem>;
  canEdit: boolean;
  onMoveFurniture(id: string, position: [number, number]): void;
}

export function Viewport(p: Props) {
  return (
    <Canvas shadows dpr={[1, 2]} gl={{ preserveDrawingBuffer: true, antialias: true }} camera={{ fov: 50, near: 0.05, far: 500, position: [14, 12, 16] }}
      onPointerMissed={() => p.nav === "orbit" && p.onSelect(null)}>
      {/* presentation: a sky tone so windows read as daylight rather than black holes; dark at night */}
      <color attach="background" args={[p.mode === "architectural" ? "#e8e6e1" : p.scene.lighting?.preset === "evening" ? "#0d1220" : p.scene.lighting?.preset === "golden_hour" ? "#e6c9a8" : "#c4d2df"]} />
      <Suspense fallback={null}>
        <ModelScene {...p} />
        <Lights mode={p.mode} scene={p.scene} bounds={p.bounds} floorplan={p.floorplan} />
        {p.mode === "architectural" && p.floorplan && <Dimensions plan={p.floorplan} />}
      </Suspense>
      <Suspense fallback={null}>
        <FurnitureLayer items={p.scene.furniture ?? []} catalog={p.catalog} library={p.library} architectural={p.mode === "architectural"}
          selected={p.selected} editable={p.canEdit && p.nav === "orbit"} onSelect={p.onSelect} onMove={p.onMoveFurniture} />
      </Suspense>
      <Controls {...p} />
    </Canvas>
  );
}

function ModelScene({ url, mode, nav, scene, library, selected, hidden, onGroups, onSelect, onBounds }: Props) {
  const gltf = useGLTF(url);
  const root = useMemo(() => {
    const r = gltf.scene.clone(true);
    r.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.userData.original = m.material;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 25), new THREE.LineBasicMaterial({ color: "#3a3936" }));
      edges.raycast = () => {};
      edges.userData.isEdge = true;
      m.add(edges);
    });
    return r;
  }, [gltf]);
  const groups = useMemo(() => collectGroups(root), [root]);
  useEffect(() => {
    onGroups(groups);
    onBounds(new THREE.Box3().setFromObject(root));
  }, [groups, root, onGroups, onBounds]);

  const highlightCache = useRef(new Map<THREE.Material, THREE.Material>());
  useEffect(() => {
    for (const g of groups) {
      const visible = !hidden.has(g.key);
      let mat: THREE.Material | THREE.Material[];
      if (mode === "architectural") mat = archMaterial(g.role);
      else {
        const key = scene.materials?.[g.key] ?? (g.role !== "object" ? ROLE_DEFAULT[g.role] : undefined);
        mat = key && library[key] ? libraryMaterial(library[key]) : (g.meshes[0].userData.original as THREE.Material);
      }
      if (selected === g.key && !Array.isArray(mat)) {
        const base = mat;
        let hl = highlightCache.current.get(base);
        if (!hl) {
          hl = base.clone();
          if ("emissive" in hl) { (hl as THREE.MeshStandardMaterial).emissive = HIGHLIGHT; (hl as THREE.MeshStandardMaterial).emissiveIntensity = 0.18; }
          highlightCache.current.set(base, hl);
        }
        mat = hl;
      }
      for (const m of g.meshes) {
        m.material = mode === "presentation" ? (selected === g.key ? mat : (g.role === "object" && !scene.materials?.[g.key] ? m.userData.original : mat)) : mat;
        m.visible = visible;
        m.castShadow = mode === "presentation" && g.role !== "window";
        m.receiveShadow = true;
        for (const c of m.children) if (c.userData.isEdge) c.visible = mode === "architectural";
      }
    }
  }, [groups, mode, nav, scene.materials, library, selected, hidden]);

  // Ceilings are cut away when looking from above and shown once the camera is inside (walk, or an eye-level view).
  const camera = useThree((s) => s.camera);
  const ceilingTop = useMemo(() => new THREE.Box3().setFromObject(root).max.y, [root]);
  useFrame(() => {
    const inside = nav === "walk" || camera.position.y < ceilingTop - 0.1;
    for (const g of groups) if (g.role === "ceiling") for (const m of g.meshes) m.visible = inside && !hidden.has(g.key);
  });

  return (
    <primitive object={root}
      onClick={(e: { stopPropagation(): void; object: THREE.Object3D }) => {
        if (nav !== "orbit") return;
        e.stopPropagation();
        onSelect((e.object.userData.groupKey as string) ?? null);
      }} />
  );
}

function sunDirection(elev: number, az: number) {
  const e = THREE.MathUtils.degToRad(elev), a = THREE.MathUtils.degToRad(az);
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
}

function Lights({ mode, scene, bounds, floorplan }: { mode: Mode; scene: SceneState; bounds: THREE.Box3 | null; floorplan: FloorPlan | null }) {
  const gl = useThree((s) => s.gl);
  const L = scene.lighting ?? {};
  const preset = L.preset ?? "daylight";
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = mode === "presentation" ? (L.exposure ?? 1) : 1;
  }, [gl, mode, L.exposure]);
  const center = bounds ? bounds.getCenter(new THREE.Vector3()) : new THREE.Vector3();
  const size = bounds ? bounds.getSize(new THREE.Vector3()).length() : 20;
  const elev = L.sun_elevation ?? (preset === "golden_hour" ? 12 : 45);
  const az = L.sun_azimuth ?? 135;
  const sunPos = sunDirection(elev, az).multiplyScalar(size).add(center);
  const sunColor = preset === "golden_hour" ? "#ffb070" : preset === "evening" ? "#6a7cff" : "#fff4e6";
  const sunIntensity = preset === "evening" ? 0.25 : preset === "golden_hour" ? 2.2 : 2.8;
  const lightRef = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const l = lightRef.current;
    if (!l) return;
    l.target.position.copy(center);
    l.target.updateMatrixWorld();
    const s = size / 2;
    Object.assign(l.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.1, far: size * 3 });
    l.shadow.camera.updateProjectionMatrix();
  });
  const roomLights = useMemo(() => (floorplan?.rooms ?? []).map((r) => {
    const cx = r.polygon.reduce((a, p) => a + p[0], 0) / r.polygon.length;
    const cy = r.polygon.reduce((a, p) => a + p[1], 0) / r.polygon.length;
    return { id: r.id, pos: [cx, (r.ceiling_height ?? floorplan!.default_wall_height) - 0.25, cy] as [number, number, number] };
  }), [floorplan]);

  if (mode === "architectural") {
    return (<>
      <hemisphereLight args={["#ffffff", "#bdb8ae", 1.6]} />
      <directionalLight position={sunPos} intensity={1.2} />
    </>);
  }
  return (<>
    <hemisphereLight args={[preset === "evening" ? "#2a3350" : "#dfe8ff", "#5c5246", preset === "evening" ? 0.15 : 0.45]} />
    <ambientLight intensity={preset === "evening" ? 0.06 : 0.25} color="#fff1e0" />
    <directionalLight ref={lightRef} position={sunPos} intensity={sunIntensity} color={sunColor} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02} />
    {preset !== "daylight" && roomLights.map((l) => (
      <pointLight key={l.id} position={l.pos} intensity={preset === "evening" ? 6 : 2} distance={9} decay={2} color="#ffd9a8" castShadow={false} />
    ))}
    <Environment resolution={128} environmentIntensity={preset === "evening" ? 0.15 : 0.5}>
      <Lightformer form="rect" intensity={2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[20, 20, 1]} />
      <Lightformer form="rect" intensity={1} color="#ffe9d0" position={[-8, 3, 0]} rotation-y={Math.PI / 2} scale={[12, 4, 1]} />
      <Lightformer form="rect" intensity={1} color="#d6e4ff" position={[8, 3, 0]} rotation-y={-Math.PI / 2} scale={[12, 4, 1]} />
      {/* floor bounce: WebGL has no global illumination, so ceilings would otherwise render black at eye level */}
      <Lightformer form="rect" intensity={0.8} color="#e8d2b4" position={[0, -4, 0]} rotation-x={-Math.PI / 2} scale={[20, 20, 1]} />
    </Environment>
    {bounds && <ContactShadows position={[center.x, bounds.min.y - 0.005, center.z]} scale={size * 1.5} opacity={0.45} blur={2.5} far={4} />}
  </>);
}

function Dimensions({ plan }: { plan: FloorPlan }) {
  return (<>
    {plan.walls.map((w) => {
      const len = Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]);
      const h = w.height ?? plan.default_wall_height;
      const uncertain = !w.verified;
      return (
        <Html key={w.id} position={[(w.start[0] + w.end[0]) / 2, h + 0.25, (w.start[1] + w.end[1]) / 2]} center zIndexRange={[10, 0]}>
          <div title={`${w.provenance}${w.verified ? ", verified" : ", not verified"}`}
            className={`pointer-events-none whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] shadow ${uncertain ? "border border-dashed border-[#9a7a4f] bg-[#fffaf1]/90 text-[#6b5536]" : "bg-[#23221f] text-white"}`}>
            {len.toFixed(2)} m{uncertain ? " ?" : " ✓"}
          </div>
        </Html>
      );
    })}
  </>);
}

function Controls({ nav, apiRef, bounds, walkStart, onLockChange, floorplan }: Props) {
  const { camera, gl, scene } = useThree();
  const orbit = useRef<React.ComponentRef<typeof OrbitControls>>(null);

  const frame = () => {
    if (!bounds) return;
    const c = bounds.getCenter(new THREE.Vector3());
    const s = bounds.getSize(new THREE.Vector3()).length();
    camera.position.set(c.x + s * 0.55, c.y + s * 0.6, c.z + s * 0.75);
    orbit.current?.target.copy(c);
    orbit.current?.update();
  };
  const framed = useRef(false);
  useEffect(() => {
    if (bounds && !framed.current) { framed.current = true; frame(); }
  });

  useImperativeHandle(apiRef, () => ({
    getPose() {
      const t = orbit.current?.target ?? camera.getWorldDirection(new THREE.Vector3()).add(camera.position);
      return { position: camera.position.toArray() as [number, number, number], target: [t.x, t.y, t.z], fov: (camera as THREE.PerspectiveCamera).fov };
    },
    setPose({ position, target, fov }) {
      const cam = camera as THREE.PerspectiveCamera;
      cam.fov = fov ?? 50;
      cam.updateProjectionMatrix();
      camera.position.set(...position);
      if (orbit.current) { orbit.current.target.set(...target); orbit.current.update(); } else camera.lookAt(...target);
    },
    topView() {
      if (!bounds) return;
      const c = bounds.getCenter(new THREE.Vector3());
      const s = bounds.getSize(new THREE.Vector3());
      camera.position.set(c.x, c.y + Math.max(s.x, s.z) * 1.25, c.z + 0.001);
      orbit.current?.target.copy(c);
      orbit.current?.update();
    },
    frame,
    snapshot: () => gl.domElement.toDataURL("image/png"),
    capture(width, height) {
      const cam = camera as THREE.PerspectiveCamera;
      const size = gl.getSize(new THREE.Vector2());
      const ratio = gl.getPixelRatio();
      const aspect = cam.aspect;
      gl.setPixelRatio(1);
      gl.setSize(width, height, false);
      cam.aspect = width / height;
      cam.updateProjectionMatrix();
      gl.render(scene, cam);
      const url = gl.domElement.toDataURL("image/png");
      gl.setPixelRatio(ratio);
      gl.setSize(size.x, size.y, false);
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
      return url;
    },
  }));

  if (nav === "orbit") return <OrbitControls ref={orbit} makeDefault enableDamping dampingFactor={0.12} maxPolarAngle={Math.PI * 0.495} />;
  return <Walk start={walkStart} scene={scene} onLockChange={onLockChange} eye={1.6} hasPlan={!!floorplan} />;
}

function Walk({ start, scene, onLockChange, eye }: { start: THREE.Vector3 | null; scene: THREE.Scene; onLockChange(l: boolean): void; eye: number; hasPlan: boolean }) {
  const camera = useThree((s) => s.camera);
  const keys = useRef<Record<string, boolean>>({});
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const floorY = useRef(0);

  useEffect(() => {
    if (start) { camera.position.set(start.x, start.y + eye, start.z); floorY.current = start.y; }
    camera.rotation.set(0, 0, 0, "YXZ");
    const down = (e: KeyboardEvent) => (keys.current[e.code] = true);
    const up = (e: KeyboardEvent) => (keys.current[e.code] = false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); keys.current = {}; };
  }, [camera, start, eye]);

  const colliders = () => {
    const out: THREE.Object3D[] = [];
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      // Doors are treated as open (passable); floors/ceilings are horizontal and never block.
      if (m.isMesh && m.visible && ["wall", "window", "object", "furniture"].includes(m.userData.role)) out.push(m);
    });
    return out;
  };

  useFrame((_, dt) => {
    const k = keys.current;
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    const s = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    if (!f && !s) return;
    const speed = (k.ShiftLeft || k.ShiftRight ? 3.2 : 1.5) * Math.min(dt, 0.05);
    const fwd = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
    const move = fwd.multiplyScalar(f).add(right.multiplyScalar(s)).normalize().multiplyScalar(speed);
    const objs = colliders();
    const blocked = (dir: THREE.Vector3) => {
      const len = dir.length();
      if (len === 0) return false;
      const n = dir.clone().normalize();
      for (const h of [0.4, eye - 0.1]) {
        ray.set(new THREE.Vector3(camera.position.x, floorY.current + h, camera.position.z), n);
        ray.far = len + 0.3;
        if (ray.intersectObjects(objs, false).length) return true;
      }
      return false;
    };
    // Axis-separated moves let you slide along walls instead of sticking.
    const mx = new THREE.Vector3(move.x, 0, 0), mz = new THREE.Vector3(0, 0, move.z);
    if (!blocked(mx)) camera.position.x += move.x;
    if (!blocked(mz)) camera.position.z += move.z;
  });

  return <PointerLockControls onLock={() => onLockChange(true)} onUnlock={() => onLockChange(false)} selector="#walk-lock" />;
}
