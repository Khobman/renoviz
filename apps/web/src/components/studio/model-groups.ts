import * as THREE from "three";

export type Role = "wall" | "floor" | "ceiling" | "door" | "window" | "object";

export interface Group {
  key: string; // "wall--w_n" | "node:<name>"
  role: Role;
  elementId: string;
  label: string;
  meshes: THREE.Mesh[];
}

const RE = /^(wall|floor|ceiling|door|window)--([A-Za-z0-9_]+)(?:--\d+)?$/;

/** Groups meshes into editable elements. Generated models use "role--id[--n]" node names. */
export function collectGroups(root: THREE.Object3D): Group[] {
  const map = new Map<string, Group>();
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const mesh = o as THREE.Mesh;
    const name = mesh.name || mesh.parent?.name || mesh.uuid.slice(0, 8);
    const m = RE.exec(name);
    const role = (m?.[1] as Role) ?? "object";
    const elementId = m?.[2] ?? name;
    const key = m ? `${role}--${elementId}` : `node:${name}`;
    let g = map.get(key);
    if (!g) {
      g = { key, role, elementId, label: m ? elementId.replace(/^[a-z]+_/, "").replace(/_/g, " ") : name, meshes: [] };
      map.set(key, g);
    }
    g.meshes.push(mesh);
    mesh.userData.groupKey = key;
    mesh.userData.role = role;
  });
  return [...map.values()];
}
