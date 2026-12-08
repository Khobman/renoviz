import * as THREE from "three";
import type { Material, MaterialParams } from "@/lib/types";

/**
 * Builds Three.js materials from the shared PBR library definition.
 * Patterns are generated procedurally on a canvas (no texture downloads); UVs on generated
 * models are metric (1 unit = 1 m), so `repeat` sets the real-world pattern size.
 */
const texCache = new Map<string, THREE.Texture>();

function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

function shade(hex: string, f: number) {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, f);
  return `#${c.getHexString()}`;
}

function patternCanvas(p: MaterialParams): { canvas: HTMLCanvasElement; metres: number } | null {
  if (!p.pattern) return null;
  const S = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const g = canvas.getContext("2d")!;
  const r = rng(7);
  const base = p.base_color;
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  switch (p.pattern) {
    case "planks": {
      const rows = 8; // 8 planks per 1.6 m tile => 20 cm boards
      const h = S / rows;
      for (let i = 0; i < rows; i++) {
        const offset = r() * S;
        for (let x = -offset; x < S; x += S / 2) {
          g.fillStyle = shade(base, (r() - 0.5) * 0.08);
          g.fillRect(x, i * h, S / 2, h);
          for (let k = 0; k < 14; k++) {
            g.strokeStyle = shade(base, (r() - 0.6) * 0.1);
            g.globalAlpha = 0.35;
            g.beginPath();
            const y = i * h + r() * h;
            g.moveTo(x, y);
            g.bezierCurveTo(x + S / 6, y + (r() - 0.5) * 4, x + S / 3, y + (r() - 0.5) * 4, x + S / 2, y);
            g.stroke();
          }
          g.globalAlpha = 1;
          g.fillStyle = shade(base, -0.18);
          g.fillRect(x, i * h, 1.5, h);
        }
        g.fillStyle = shade(base, -0.2);
        g.fillRect(0, i * h, S, 1.5);
      }
      return { canvas, metres: 1.6 };
    }
    case "tiles": {
      const n = 4;
      const t = S / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        g.fillStyle = shade(base, (r() - 0.5) * 0.04);
        g.fillRect(i * t, j * t, t, t);
      }
      g.fillStyle = shade(base, -0.12);
      for (let i = 0; i <= n; i++) { g.fillRect(i * t - 2, 0, 4, S); g.fillRect(0, i * t - 2, S, 4); }
      return { canvas, metres: (p.tile_size ?? 0.3) * n };
    }
    case "veins": {
      const dark = new THREE.Color(base).getHSL({ h: 0, s: 0, l: 0 }).l > 0.5;
      for (let k = 0; k < 22; k++) {
        g.strokeStyle = dark ? shade(base, -0.25 - r() * 0.2) : shade(base, 0.35 + r() * 0.3);
        g.globalAlpha = 0.25 + r() * 0.4;
        g.lineWidth = 0.5 + r() * 2;
        g.beginPath();
        let x = r() * S, y = 0;
        g.moveTo(x, y);
        while (y < S) { x += (r() - 0.5) * 40; y += 10 + r() * 30; g.lineTo(x, y); }
        g.stroke();
      }
      g.globalAlpha = 1;
      return { canvas, metres: 1.2 };
    }
    case "speckle": {
      for (let k = 0; k < 9000; k++) {
        g.fillStyle = shade(base, (r() - 0.5) * 0.5);
        g.globalAlpha = 0.6;
        const s = 1 + r() * 3;
        g.fillRect(r() * S, r() * S, s, s);
      }
      g.globalAlpha = 1;
      return { canvas, metres: 0.6 };
    }
    case "grain": {
      for (let k = 0; k < 120; k++) {
        g.strokeStyle = shade(base, (r() - 0.5) * 0.14);
        g.globalAlpha = 0.5;
        g.beginPath();
        const y = r() * S;
        g.moveTo(0, y);
        g.bezierCurveTo(S / 3, y + (r() - 0.5) * 10, (2 * S) / 3, y + (r() - 0.5) * 10, S, y);
        g.stroke();
      }
      g.globalAlpha = 1;
      return { canvas, metres: 0.8 };
    }
    case "linen": {
      g.globalAlpha = 0.18;
      for (let i = 0; i < S; i += 3) {
        g.fillStyle = shade(base, (r() - 0.5) * 0.2);
        g.fillRect(i, 0, 1, S);
        g.fillRect(0, i, S, 1);
      }
      g.globalAlpha = 1;
      return { canvas, metres: 0.25 };
    }
  }
  return null;
}

function textureFor(key: string, p: MaterialParams): THREE.Texture | null {
  if (texCache.has(key)) return texCache.get(key)!;
  const c = patternCanvas(p);
  if (!c) return null;
  const tex = new THREE.CanvasTexture(c.canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / c.metres, 1 / c.metres);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  texCache.set(key, tex);
  return tex;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();

export function libraryMaterial(m: Pick<Material, "key" | "params">): THREE.MeshStandardMaterial {
  const hit = matCache.get(m.key);
  if (hit) return hit;
  const p = m.params;
  const tex = textureFor(m.key, p);
  const mat = new THREE.MeshPhysicalMaterial({
    color: tex ? 0xffffff : new THREE.Color(p.base_color),
    map: tex ?? undefined,
    roughness: p.roughness,
    metalness: p.metalness,
    transparent: p.opacity !== undefined,
    opacity: p.opacity ?? 1,
    transmission: p.transmission ?? 0,
    side: p.opacity !== undefined ? THREE.DoubleSide : THREE.FrontSide,
    emissive: p.emissive ? new THREE.Color(p.emissive) : undefined,
    emissiveIntensity: p.emissive ? Math.min(p.emissive_strength ?? 1, 3) : 0,
  });
  mat.name = m.key;
  matCache.set(m.key, mat);
  return mat;
}

/** Defaults used in presentation mode for generated geometry when nothing is assigned. */
export const ROLE_DEFAULT: Record<string, string> = {
  wall: "paint_warm_white",
  floor: "oak_hardwood",
  ceiling: "paint_warm_white",
  door: "wood_white_lacquer",
  window: "clear_glass",
};

const clay: Record<string, THREE.MeshStandardMaterial> = {};
export function archMaterial(role: string): THREE.MeshStandardMaterial {
  if (!clay[role]) {
    const color = role === "floor" ? "#d9d6d0" : role === "window" ? "#9fc3d6" : role === "door" ? "#b9b3a8" : "#f2f1ee";
    clay[role] = new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, transparent: role === "window", opacity: role === "window" ? 0.4 : 1 });
  }
  return clay[role];
}

export const HIGHLIGHT = new THREE.Color("#c9a876");
