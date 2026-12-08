"""Built-in PBR material library.

Parameters follow the glTF metallic-roughness model so the same definition drives
Three.js (MeshStandardMaterial / MeshPhysicalMaterial) and Blender (Principled BSDF).
Textures are not bundled yet: every material is a tuned flat PBR colour, with an optional
procedural "pattern" hint the browser can use. Real texture sets (CC0, e.g. ambientCG/Poly Haven)
are a Phase 4 task.
"""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Material

BUILTIN = [
    # key, name, category, params
    ("oak_hardwood", "Natural Oak Hardwood", "hardwood", {"base_color": "#b8875a", "roughness": 0.55, "metalness": 0.0, "pattern": "planks"}),
    ("walnut_hardwood", "Dark Walnut Hardwood", "hardwood", {"base_color": "#5a3b26", "roughness": 0.5, "metalness": 0.0, "pattern": "planks"}),
    ("white_oak_hardwood", "Whitewashed Oak", "hardwood", {"base_color": "#d6c3a5", "roughness": 0.6, "metalness": 0.0, "pattern": "planks"}),
    ("carrara_marble", "Carrara Marble", "marble", {"base_color": "#ecebe8", "roughness": 0.18, "metalness": 0.0, "pattern": "veins"}),
    ("nero_marquina", "Nero Marquina Marble", "marble", {"base_color": "#1d1d1f", "roughness": 0.15, "metalness": 0.0, "pattern": "veins"}),
    ("absolute_black_granite", "Absolute Black Granite", "granite", {"base_color": "#222222", "roughness": 0.2, "metalness": 0.0, "pattern": "speckle"}),
    ("kashmir_granite", "Kashmir White Granite", "granite", {"base_color": "#d9d2c8", "roughness": 0.25, "metalness": 0.0, "pattern": "speckle"}),
    ("white_quartz", "Pure White Quartz", "quartz", {"base_color": "#f4f3f0", "roughness": 0.12, "metalness": 0.0}),
    ("grey_quartz", "Concrete Grey Quartz", "quartz", {"base_color": "#a7a6a2", "roughness": 0.2, "metalness": 0.0}),
    ("white_ceramic_tile", "White Ceramic Tile 12x24", "ceramic_tile", {"base_color": "#f1efea", "roughness": 0.3, "metalness": 0.0, "pattern": "tiles", "tile_size": 0.3}),
    ("slate_ceramic_tile", "Slate Porcelain Tile 24x24", "ceramic_tile", {"base_color": "#5d5f61", "roughness": 0.55, "metalness": 0.0, "pattern": "tiles", "tile_size": 0.6}),
    ("polished_concrete", "Polished Concrete", "concrete", {"base_color": "#9b9a96", "roughness": 0.45, "metalness": 0.0}),
    ("paint_warm_white", "Paint, Warm White (matte)", "paint", {"base_color": "#f3efe7", "roughness": 0.9, "metalness": 0.0}),
    ("paint_greige", "Paint, Greige (eggshell)", "paint", {"base_color": "#cfc6b8", "roughness": 0.75, "metalness": 0.0}),
    ("paint_sage", "Paint, Sage Green", "paint", {"base_color": "#a3ad94", "roughness": 0.8, "metalness": 0.0}),
    ("paint_charcoal", "Paint, Charcoal", "paint", {"base_color": "#3a3b3c", "roughness": 0.8, "metalness": 0.0}),
    ("paint_navy", "Paint, Deep Navy", "paint", {"base_color": "#26324a", "roughness": 0.8, "metalness": 0.0}),
    ("wallpaper_linen", "Wallpaper, Linen Texture", "wallpaper", {"base_color": "#e6dccb", "roughness": 0.95, "metalness": 0.0, "pattern": "linen"}),
    ("wood_white_lacquer", "White Lacquer Cabinetry", "wood_finish", {"base_color": "#f5f4f1", "roughness": 0.35, "metalness": 0.0}),
    ("wood_rift_oak", "Rift Sawn Oak Cabinetry", "wood_finish", {"base_color": "#a9805a", "roughness": 0.5, "metalness": 0.0, "pattern": "grain"}),
    ("wood_espresso", "Espresso Stained Wood", "wood_finish", {"base_color": "#3b2a20", "roughness": 0.45, "metalness": 0.0, "pattern": "grain"}),
    ("brushed_steel", "Brushed Stainless Steel", "metal", {"base_color": "#b4b6b8", "roughness": 0.35, "metalness": 1.0}),
    ("matte_black_metal", "Matte Black Metal", "metal", {"base_color": "#1b1b1b", "roughness": 0.6, "metalness": 0.8}),
    ("brushed_brass", "Brushed Brass", "metal", {"base_color": "#b5935a", "roughness": 0.3, "metalness": 1.0}),
    ("fabric_oatmeal", "Fabric, Oatmeal Boucle", "fabric", {"base_color": "#d8cdbb", "roughness": 0.95, "metalness": 0.0, "pattern": "linen"}),
    ("fabric_charcoal", "Fabric, Charcoal Wool", "fabric", {"base_color": "#45464a", "roughness": 0.95, "metalness": 0.0, "pattern": "linen"}),
    ("fabric_linen", "Fabric, Natural Linen", "fabric", {"base_color": "#e2d9c8", "roughness": 0.95, "metalness": 0.0, "pattern": "linen"}),
    ("fabric_white", "Fabric, White Cotton", "fabric", {"base_color": "#f3f1ec", "roughness": 0.95, "metalness": 0.0}),
    ("fabric_sage", "Fabric, Sage Velvet", "fabric", {"base_color": "#8d9a82", "roughness": 0.8, "metalness": 0.0}),
    ("leather_cognac", "Leather, Cognac", "fabric", {"base_color": "#8a4f2a", "roughness": 0.55, "metalness": 0.0}),
    ("ceramic_white", "Glazed Ceramic, White", "fixture", {"base_color": "#f6f6f4", "roughness": 0.08, "metalness": 0.0}),
    ("mirror", "Mirror", "fixture", {"base_color": "#e8eef0", "roughness": 0.02, "metalness": 1.0}),
    ("screen_black", "Black Glass / Screen", "fixture", {"base_color": "#0c0c0d", "roughness": 0.08, "metalness": 0.0}),
    ("light_warm", "Light, Warm White (emissive)", "fixture", {"base_color": "#fff1d6", "roughness": 0.5, "metalness": 0.0, "emissive": "#ffe2b0", "emissive_strength": 6}),
    ("foliage", "Foliage", "fixture", {"base_color": "#4d6b3c", "roughness": 0.7, "metalness": 0.0}),
    ("clear_glass", "Clear Glass", "glass", {"base_color": "#dfe9ee", "roughness": 0.05, "metalness": 0.0, "opacity": 0.25, "transmission": 0.9}),
]


def ensure_builtin_library(db: Session) -> None:
    existing = set(db.scalars(select(Material.key).where(Material.company_id.is_(None))).all())
    for key, name, category, params in BUILTIN:
        if key not in existing:
            db.add(Material(company_id=None, key=key, name=name, category=category, params=params))
