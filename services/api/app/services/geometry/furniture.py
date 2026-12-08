"""Parametric furniture & fixture library.

Every item is assembled from simple primitives (boxes, cylinders) at real-world dimensions, so it is
light enough for the browser and identical in Blender. These are deliberately simple stand-ins
("massing" furniture), not branded product models. Each part has a material slot with a default
library material; node names are "part--<slot>--<n>" so slots survive GLTFLoader name sanitising.

Coordinates: metres, glTF Y-up, item origin at floor level in the centre of its footprint,
front facing +Z.
"""
import io
from functools import lru_cache

import numpy as np
import trimesh

from app.services.geometry.builder import _box_uv, _material


def _b(sx, sy, sz, x, y, z):
    m = trimesh.creation.box(extents=(sx, sy, sz))
    m.apply_translation((x, y + sy / 2, z))
    return m


def _cyl(r, h, x, y, z, sections=24):
    m = trimesh.creation.cylinder(radius=r, height=h, sections=sections)
    m.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, (1, 0, 0)))
    m.apply_translation((x, y + h / 2, z))
    return m


def _legs(w, d, h, inset=0.05, r=0.02):
    return [_cyl(r, h, sx * (w / 2 - inset), 0, sz * (d / 2 - inset), 10) for sx in (-1, 1) for sz in (-1, 1)]


def _sofa(w=2.1, d=0.92, h=0.82):
    return {"fabric": [_b(w, 0.22, d - 0.1, 0, 0.18, 0.05), _b(w, 0.62, 0.2, 0, 0.18, -d / 2 + 0.1),
                       _b(0.18, 0.4, d, -w / 2 + 0.09, 0.18, 0), _b(0.18, 0.4, d, w / 2 - 0.09, 0.18, 0),
                       *[_b((w - 0.4) / 3 - 0.02, 0.12, d - 0.32, -((w - 0.4) / 3) + i * ((w - 0.4) / 3), 0.4, 0.08) for i in range(3)]],
            "legs": [_b(w - 0.04, 0.18, d - 0.04, 0, 0, 0)]}


def _armchair():
    s = _sofa(0.85, 0.85)
    s["fabric"] = [_b(0.85, 0.22, 0.75, 0, 0.18, 0.05), _b(0.85, 0.62, 0.2, 0, 0.18, -0.33),
                   _b(0.15, 0.4, 0.85, -0.35, 0.18, 0), _b(0.15, 0.4, 0.85, 0.35, 0.18, 0), _b(0.55, 0.12, 0.55, 0, 0.4, 0.08)]
    return s


def _table(w, d, h, top=0.035):
    return {"top": [_b(w, top, d, 0, h - top, 0)], "legs": [_cyl(0.025, h - top, sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.07), 12)
                                                         for sx in (-1, 1) for sz in (-1, 1)]}


def _chair():
    return {"seat": [_b(0.45, 0.04, 0.45, 0, 0.44, 0), _b(0.45, 0.42, 0.03, 0, 0.48, -0.21)],
            "legs": [_cyl(0.015, 0.44, sx * 0.19, 0, sz * 0.19, 8) for sx in (-1, 1) for sz in (-1, 1)]}


def _bed(w=1.6, l=2.1):
    return {"frame": [_b(w + 0.08, 0.3, l, 0, 0.05, 0), _b(w + 0.08, 0.75, 0.08, 0, 0.05, -l / 2 + 0.04)],
            "fabric": [_b(w, 0.22, l - 0.12, 0, 0.35, 0.04)],
            "linen": [_b(w - 0.02, 0.06, l * 0.55, 0, 0.57, l * 0.2), _b(0.6, 0.12, 0.35, -w / 4, 0.57, -l / 2 + 0.3), _b(0.6, 0.12, 0.35, w / 4, 0.57, -l / 2 + 0.3)],
            "legs": [_b(w, 0.05, l - 0.1, 0, 0, 0)]}


def _cabinet(w, d, h, plinth=0.1, top=None):
    parts = {"plinth": [_b(w - 0.02, plinth, d - 0.06, 0, 0, -0.02)], "carcass": [_b(w, h - plinth, d - 0.02, 0, plinth, -0.01)],
             "fronts": [_b(w / max(1, round(w / 0.6)) - 0.006, h - plinth - 0.006, 0.02, -w / 2 + (i + 0.5) * w / max(1, round(w / 0.6)), plinth + 0.003, d / 2 - 0.01)
                        for i in range(max(1, round(w / 0.6)))],
             "handles": [_b(0.012, 0.012, 0.14, -w / 2 + (i + 0.5) * w / max(1, round(w / 0.6)) + 0.2, plinth + h * 0.55, d / 2 + 0.01) for i in range(max(1, round(w / 0.6)))]}
    if top:
        parts["countertop"] = [_b(w + 0.02, 0.03, d + 0.03, 0, h, 0)]
    return parts


def _fridge():
    return {"body": [_b(0.75, 1.85, 0.7, 0, 0, 0)], "handles": [_b(0.02, 0.5, 0.03, 0.3, 1.1, 0.37), _b(0.02, 0.35, 0.03, 0.3, 0.45, 0.37)],
            "trim": [_b(0.74, 0.006, 0.005, 0, 1.0, 0.352)]}


def _range():
    return {"body": [_b(0.76, 0.9, 0.65, 0, 0, 0)], "trim": [_b(0.6, 0.35, 0.01, 0, 0.3, 0.33)],
            "countertop": [_b(0.76, 0.02, 0.65, 0, 0.9, 0)], "handles": [_b(0.55, 0.02, 0.03, 0, 0.72, 0.34)]}


def _pendant(drop=0.8, ceiling=2.7):
    return {"cord": [_cyl(0.004, drop, 0, ceiling - drop, 0, 6)], "shade": [_cyl(0.18, 0.22, 0, ceiling - drop - 0.22, 0, 32)],
            "emitter": [_cyl(0.16, 0.01, 0, ceiling - drop - 0.225, 0, 24)]}


def _floor_lamp():
    return {"base": [_cyl(0.15, 0.03, 0, 0, 0)], "cord": [_cyl(0.012, 1.4, 0, 0.03, 0, 8)], "shade": [_cyl(0.2, 0.3, 0, 1.3, 0, 32)],
            "emitter": [_cyl(0.18, 0.01, 0, 1.29, 0, 24)]}


def _toilet():
    return {"ceramic": [_b(0.36, 0.4, 0.45, 0, 0, 0.08), _b(0.42, 0.05, 0.52, 0, 0.4, 0.08), _b(0.42, 0.38, 0.18, 0, 0.42, -0.2)]}


def _vanity(w=0.9):
    p = _cabinet(w, 0.5, 0.82, plinth=0.08)
    p["countertop"] = [_b(w + 0.02, 0.03, 0.52, 0, 0.82, 0)]
    p["ceramic"] = [_b(0.5, 0.12, 0.38, 0, 0.85, 0.02)]
    p["mirror"] = [_b(w * 0.9, 0.8, 0.02, 0, 1.15, -0.24)]
    return p


def _bathtub():
    return {"ceramic": [_b(1.7, 0.55, 0.06, 0, 0, 0.35), _b(1.7, 0.55, 0.06, 0, 0, -0.35), _b(0.06, 0.55, 0.76, 0.82, 0, 0),
                        _b(0.06, 0.55, 0.76, -0.82, 0, 0), _b(1.58, 0.06, 0.64, 0, 0, 0)]}


def _shower():
    return {"ceramic": [_b(0.9, 0.05, 0.9, 0, 0, 0)], "glass": [_b(0.9, 2.0, 0.01, 0, 0.05, 0.445), _b(0.01, 2.0, 0.9, 0.445, 0.05, 0)],
            "handles": [_cyl(0.1, 0.01, 0, 2.0, -0.3, 24)]}


def _rug(w=2.4, d=1.7):
    return {"rug": [_b(w, 0.01, d, 0, 0, 0)]}


def _plant():
    return {"pot": [_cyl(0.16, 0.32, 0, 0, 0)], "leaves": [trimesh.creation.icosphere(2, 0.32).apply_translation((0, 0.75, 0))]}


def _wardrobe():
    p = _cabinet(1.2, 0.6, 2.2, plinth=0.06)
    return p


def _tv_unit():
    p = _cabinet(1.8, 0.42, 0.5, plinth=0.06)
    p["screen"] = [_b(1.23, 0.72, 0.04, 0, 0.75, -0.1)]
    return p


# key: (name, category, builder, footprint w/d/h, default material per slot)
CATALOG = {
    "sofa_3": ("Three-seat sofa", "sofas", _sofa, {"fabric": "fabric_oatmeal", "legs": "matte_black_metal"}),
    "armchair": ("Armchair", "sofas", _armchair, {"fabric": "fabric_charcoal", "legs": "matte_black_metal"}),
    "coffee_table": ("Coffee table", "tables", lambda: _table(1.2, 0.6, 0.42), {"top": "oak_hardwood", "legs": "matte_black_metal"}),
    "dining_table": ("Dining table (6)", "tables", lambda: _table(1.8, 0.9, 0.75), {"top": "oak_hardwood", "legs": "matte_black_metal"}),
    "dining_chair": ("Dining chair", "chairs", _chair, {"seat": "walnut_hardwood", "legs": "matte_black_metal"}),
    "bed_double": ("Double bed", "beds", _bed, {"frame": "wood_rift_oak", "fabric": "fabric_linen", "linen": "fabric_white", "legs": "matte_black_metal"}),
    "bed_king": ("King bed", "beds", lambda: _bed(1.93, 2.13), {"frame": "wood_rift_oak", "fabric": "fabric_linen", "linen": "fabric_white", "legs": "matte_black_metal"}),
    "nightstand": ("Nightstand", "cabinets", lambda: _cabinet(0.5, 0.4, 0.55, plinth=0.05), {"plinth": "matte_black_metal", "carcass": "wood_rift_oak", "fronts": "wood_rift_oak", "handles": "brushed_brass"}),
    "wardrobe": ("Wardrobe", "cabinets", _wardrobe, {"plinth": "paint_charcoal", "carcass": "wood_white_lacquer", "fronts": "wood_white_lacquer", "handles": "brushed_brass"}),
    "tv_unit": ("Media unit + TV", "cabinets", _tv_unit, {"plinth": "matte_black_metal", "carcass": "wood_rift_oak", "fronts": "wood_rift_oak", "handles": "matte_black_metal", "screen": "screen_black"}),
    "kitchen_base_600": ("Kitchen base cabinet 60 cm", "kitchen", lambda: _cabinet(0.6, 0.6, 0.9, top=True), {"plinth": "paint_charcoal", "carcass": "wood_white_lacquer", "fronts": "wood_white_lacquer", "handles": "brushed_steel", "countertop": "white_quartz"}),
    "kitchen_base_1200": ("Kitchen base run 120 cm", "kitchen", lambda: _cabinet(1.2, 0.6, 0.9, top=True), {"plinth": "paint_charcoal", "carcass": "wood_white_lacquer", "fronts": "wood_white_lacquer", "handles": "brushed_steel", "countertop": "white_quartz"}),
    "kitchen_island": ("Kitchen island", "kitchen", lambda: _cabinet(2.0, 0.95, 0.9, top=True), {"plinth": "paint_charcoal", "carcass": "wood_rift_oak", "fronts": "wood_rift_oak", "handles": "brushed_brass", "countertop": "carrara_marble"}),
    "kitchen_wall_600": ("Wall cabinet 60 cm", "kitchen", lambda: {k: [m.apply_translation((0, 1.45, 0)) for m in v] for k, v in _cabinet(0.6, 0.35, 0.72, plinth=0.0001).items()},
                         {"plinth": "wood_white_lacquer", "carcass": "wood_white_lacquer", "fronts": "wood_white_lacquer", "handles": "brushed_steel"}),
    "refrigerator": ("Refrigerator", "appliances", _fridge, {"body": "brushed_steel", "handles": "matte_black_metal", "trim": "matte_black_metal"}),
    "range": ("Range / oven", "appliances", _range, {"body": "brushed_steel", "trim": "screen_black", "countertop": "screen_black", "handles": "matte_black_metal"}),
    "pendant_light": ("Pendant light", "lighting", _pendant, {"cord": "matte_black_metal", "shade": "matte_black_metal", "emitter": "light_warm"}),
    "floor_lamp": ("Floor lamp", "lighting", _floor_lamp, {"base": "brushed_brass", "cord": "brushed_brass", "shade": "fabric_linen", "emitter": "light_warm"}),
    "toilet": ("Toilet", "bathroom", _toilet, {"ceramic": "ceramic_white"}),
    "vanity_900": ("Vanity 90 cm with basin", "bathroom", _vanity, {"plinth": "paint_charcoal", "carcass": "wood_rift_oak", "fronts": "wood_rift_oak", "handles": "brushed_brass", "countertop": "white_quartz", "ceramic": "ceramic_white", "mirror": "mirror"}),
    "bathtub": ("Bathtub 170 cm", "bathroom", _bathtub, {"ceramic": "ceramic_white"}),
    "shower": ("Shower 90 x 90", "bathroom", _shower, {"ceramic": "ceramic_white", "glass": "clear_glass", "handles": "brushed_steel"}),
    "rug": ("Rug 240 x 170", "decor", _rug, {"rug": "fabric_oatmeal"}),
    "plant": ("Potted plant", "decor", _plant, {"pot": "ceramic_white", "leaves": "foliage"}),
}


@lru_cache(maxsize=64)
def build_furniture_glb(key: str) -> tuple[bytes, dict]:
    name, category, builder, defaults = CATALOG[key]
    parts = builder()
    scene = trimesh.Scene()
    for slot, meshes in parts.items():
        for i, m in enumerate(meshes):
            m = m.copy()
            m.unmerge_vertices()
            role = "glass" if slot in ("glass",) else "wall"
            m.visual = trimesh.visual.TextureVisuals(uv=_box_uv(m), material=_material(role, f"part--{slot}"))
            scene.add_geometry(m, node_name=f"part--{slot}--{i}", geom_name=f"part--{slot}--{i}")
    data = scene.export(file_type="glb")
    lo, hi = scene.bounds
    return data, {"w": round(float(hi[0] - lo[0]), 3), "h": round(float(hi[1] - lo[1]), 3), "d": round(float(hi[2] - lo[2]), 3)}


def catalog() -> list[dict]:
    out = []
    for key, (name, category, _, defaults) in CATALOG.items():
        _, dims = build_furniture_glb(key)
        out.append({"key": key, "name": name, "category": category, "dimensions": dims, "slots": defaults})
    return out
