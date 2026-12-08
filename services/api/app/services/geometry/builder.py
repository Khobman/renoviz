"""Floor plan -> GLB. Walls are split around openings into solid boxes (no CSG needed),
floors/ceilings are extruded room polygons. Node names encode element identity
("wall--<id>--<n>", "floor--<room>", "door--<id>"...; ":" would be stripped by three.js GLTFLoader) so the browser can map materials
and selections back to the structured floor plan."""
import io
import math

import numpy as np
import trimesh
from shapely.geometry import Polygon

from app.services.geometry.floorplan import FloorPlan

DEFAULT_COLORS = {
    "wall": (238, 234, 226, 255),
    "floor": (176, 140, 100, 255),
    "ceiling": (250, 250, 248, 255),
    "door": (120, 92, 66, 255),
    "frame": (240, 240, 238, 255),
    "glass": (200, 220, 230, 90),
}


def _material(role: str, name: str):
    from trimesh.visual.material import PBRMaterial

    color = DEFAULT_COLORS[role]
    return PBRMaterial(name=name, baseColorFactor=color, metallicFactor=0.0,
                       roughnessFactor=0.1 if role == "glass" else 0.85,
                       alphaMode="BLEND" if color[3] < 255 else "OPAQUE", doubleSided=role in ("glass",))


def _box_uv(mesh: trimesh.Trimesh) -> np.ndarray:
    """World-space box projection, 1 UV unit = 1 metre. Lets tiled textures (planks, tiles)
    keep real-world scale in both Three.js and Blender. Expects unmerged vertices."""
    n = np.repeat(np.abs(mesh.face_normals), 3, axis=0)
    v = mesh.vertices[mesh.faces.reshape(-1)]
    axis = n.argmax(axis=1)
    uv = np.where(axis[:, None] == 1, v[:, [0, 2]], np.where(axis[:, None] == 0, v[:, [2, 1]], v[:, [0, 1]]))
    out = np.zeros((len(mesh.vertices), 2))
    out[mesh.faces.reshape(-1)] = uv
    return out


def _box(length: float, height: float, depth: float, center_along: float, bottom: float, wall_start, angle: float):
    """Box aligned with a wall. `center_along` is distance from wall start along its axis."""
    m = trimesh.creation.box(extents=(length, height, depth))
    m.apply_translation((center_along, bottom + height / 2, 0))
    rot = trimesh.transformations.rotation_matrix(-angle, (0, 1, 0))
    m.apply_transform(rot)
    m.apply_translation((wall_start[0], 0, wall_start[1]))
    return m


def build_scene(plan: FloorPlan) -> trimesh.Scene:
    scene = trimesh.Scene()

    def add(mesh, node: str, role: str, mat_name: str):
        mesh.unmerge_vertices()  # hard edges: flat shading per face, required for crisp architectural boxes
        mesh.visual = trimesh.visual.TextureVisuals(uv=_box_uv(mesh), material=_material(role, mat_name))
        scene.add_geometry(mesh, node_name=node, geom_name=node)

    openings_by_wall: dict[str, list] = {}
    for o in plan.openings:
        openings_by_wall.setdefault(o.wall_id, []).append(o)

    for i, w in enumerate(plan.walls):
        # Walls overlap at corners; stagger their tops by < 3 mm so the overlapping top faces are never
        # coplanar (coplanar faces render as black specks in Cycles and flicker in WebGL).
        h = (w.height or plan.default_wall_height) - (i % 7) * 0.0004
        dx, dy = w.end[0] - w.start[0], w.end[1] - w.start[1]
        length = math.hypot(dx, dy)
        angle = math.atan2(dy, dx)
        # Extend each wall by (almost) half thickness at both ends so corners close cleanly. The 2 mm
        # shortfall keeps end caps from being coplanar with the neighbouring wall's face, which renders
        # as black streaks in Cycles (and z-fighting in WebGL).
        ext = max(0.0, w.thickness / 2 - 0.002)
        sx, sy = w.start[0] - math.cos(angle) * ext, w.start[1] - math.sin(angle) * ext
        total = length + 2 * ext
        ops = sorted(openings_by_wall.get(w.id, []), key=lambda o: o.offset)
        cursor, n = 0.0, 0
        for o in ops:
            a, b = o.offset - o.width / 2 + ext, o.offset + o.width / 2 + ext
            if a - cursor > 0.005:
                add(_box(a - cursor, h, w.thickness, (cursor + a) / 2, 0, (sx, sy), angle), f"wall--{w.id}--{n}", "wall", f"wall--{w.id}")
                n += 1
            if o.sill_height > 0.005:
                add(_box(b - a, o.sill_height, w.thickness, (a + b) / 2, 0, (sx, sy), angle), f"wall--{w.id}--{n}", "wall", f"wall--{w.id}")
                n += 1
            top = o.sill_height + o.height
            if h - top > 0.005:
                add(_box(b - a, h - top, w.thickness, (a + b) / 2, top, (sx, sy), angle), f"wall--{w.id}--{n}", "wall", f"wall--{w.id}")
                n += 1
            if o.type == "door":
                add(_box(o.width - 0.04, o.height - 0.02, 0.04, (a + b) / 2, 0, (sx, sy), angle), f"door--{o.id}", "door", f"door--{o.id}")
            elif o.type == "window":
                add(_box(o.width, o.height, 0.02, (a + b) / 2, o.sill_height, (sx, sy), angle), f"window--{o.id}", "glass", f"window--{o.id}")
            cursor = b
        if total - cursor > 0.005:
            add(_box(total - cursor, h, w.thickness, (cursor + total) / 2, 0, (sx, sy), angle), f"wall--{w.id}--{n}", "wall", f"wall--{w.id}")

    for r in plan.rooms:
        poly = Polygon(r.polygon)
        if not poly.is_valid or poly.area < 0.05:
            continue
        ch = r.ceiling_height or plan.default_wall_height
        for kind, thickness, elev in (("floor", 0.04, -0.04), ("ceiling", 0.04, ch)):
            m = trimesh.creation.extrude_polygon(poly, thickness)
            # extrude_polygon builds along +Z in XY; map plan (x,y,z) -> (x, z, y). trimesh fixes winding for reflections.
            m.apply_transform(np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], dtype=float))
            m.apply_translation((0, elev, 0))
            add(m, f"{kind}--{r.id}", kind, f"{kind}--{r.id}")
    return scene


def build_glb(plan: FloorPlan) -> tuple[bytes, dict]:
    scene = build_scene(plan)
    data = scene.export(file_type="glb")
    bounds = scene.bounds.tolist() if len(scene.geometry) else None
    tris = int(sum(len(g.faces) for g in scene.geometry.values()))
    return data, {"triangles": tris, "bounds": bounds, "bytes": len(data), "meshes": len(scene.geometry)}


def inspect_glb(data: bytes) -> dict:
    """Validate an uploaded GLB and collect stats. Raises ValueError if unreadable."""
    if data[:4] != b"glTF":
        raise ValueError("Not a binary glTF (.glb) file")
    version = int.from_bytes(data[4:8], "little")
    if version != 2:
        raise ValueError(f"Unsupported glTF version {version}; glTF 2.0 required")
    try:
        scene = trimesh.load(io.BytesIO(data), file_type="glb", force="scene")
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"Could not parse GLB: {e}")
    tris = int(sum(len(g.faces) for g in scene.geometry.values() if hasattr(g, "faces")))
    return {"triangles": tris, "bounds": scene.bounds.tolist() if len(scene.geometry) else None,
            "bytes": len(data), "meshes": len(scene.geometry)}
