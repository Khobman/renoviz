"use client";
import { TransformControls, useGLTF } from "@react-three/drei";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import type { FurnitureCatalogItem, FurnitureItem, Material } from "@/lib/types";
import { HIGHLIGHT, archMaterial, libraryMaterial } from "./materials";

export const furnitureUrl = (key: string) => `/api/furniture/${key}.glb`;
const SLOT_RE = /^part--([a-z_]+)--\d+$/;

/** Keys are "furniture:<id>" so selection shares one namespace with architectural elements. */
export const furnitureKey = (id: string) => `furniture:${id}`;

interface Props {
  items: FurnitureItem[];
  catalog: Record<string, FurnitureCatalogItem>;
  library: Record<string, Material>;
  architectural: boolean;
  selected: string | null;
  editable: boolean;
  onSelect(key: string): void;
  onMove(id: string, position: [number, number]): void;
}

export function FurnitureLayer(p: Props) {
  return (<>
    {p.items.filter((it) => p.catalog[it.key]).map((it) => <Piece key={it.id} item={it} {...p} />)}
  </>);
}

function Piece({ item, catalog, library, architectural, selected, editable, onSelect, onMove }: Props & { item: FurnitureItem }) {
  const gltf = useGLTF(furnitureUrl(item.key));
  const root = useMemo(() => gltf.scene.clone(true), [gltf]);
  const [obj, setObj] = useState<THREE.Group | null>(null);
  const isSel = selected === furnitureKey(item.id);

  useEffect(() => {
    const slots = { ...catalog[item.key].slots, ...(item.materials ?? {}) };
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const slot = SLOT_RE.exec(m.name)?.[1] ?? "";
      const lib = library[slots[slot]];
      let mat: THREE.Material = architectural ? archMaterial("object") : lib ? libraryMaterial(lib) : (m.material as THREE.Material);
      if (isSel) {
        mat = mat.clone();
        (mat as THREE.MeshStandardMaterial).emissive = HIGHLIGHT;
        (mat as THREE.MeshStandardMaterial).emissiveIntensity = 0.25;
      }
      m.material = mat;
      m.castShadow = !architectural && slot !== "emitter" && slot !== "glass";
      m.receiveShadow = true;
      m.userData.role = slot === "rug" ? "rug" : "furniture";
      m.userData.groupKey = furnitureKey(item.id);
    });
  }, [root, item, catalog, library, architectural, isSel]);

  return (<>
    <group ref={setObj} position={[item.position[0], 0, item.position[1]]} rotation={[0, THREE.MathUtils.degToRad(item.rotation), 0]}
      onClick={(e) => { e.stopPropagation(); onSelect(furnitureKey(item.id)); }}>
      <primitive object={root} />
    </group>
    {isSel && editable && obj && (
      <TransformControls object={obj} mode="translate" showY={false} translationSnap={0.05} size={0.7}
        onMouseUp={() => { const g = obj; onMove(item.id, [round(g.position.x), round(g.position.z)]); }} />
    )}
  </>);
}

const round = (v: number) => Math.round(v * 1000) / 1000;
