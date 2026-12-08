"""Builds and renders a Blender (Cycles) scene from the same data the browser uses:
the model revision's GLB, its scene JSON (materials, lighting, furniture) and the shared PBR
material library. Runs inside Blender's Python (the `bpy` module from PyPI, or `blender -P`).
"""
import math
import os

import bpy
from mathutils import Vector

ROLE_DEFAULT = {"wall": "paint_warm_white", "floor": "oak_hardwood", "ceiling": "paint_warm_white", "door": "wood_white_lacquer", "window": "clear_glass"}
ALPHA_GLASS = {"clear_glass"}  # alpha-blended so sunlight reaches interiors (true transmission blocks shadow rays)


def three_to_blender(v):
    """three.js / glTF (x, y-up, z) -> Blender (x, -z, z-up)."""
    return Vector((v[0], -v[2], v[1]))


def _hex(c):
    c = c.lstrip("#")
    srgb = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in srgb]
    return (*lin, 1.0)


def _shade(rgba, f):
    return tuple(min(1.0, max(0.0, x * f)) for x in rgba[:3]) + (1.0,)


def _set(node, names, value):
    for n in names if isinstance(names, (list, tuple)) else [names]:
        if n in node.inputs:
            node.inputs[n].default_value = value
            return


def make_material(key, p):
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    base = _hex(p.get("base_color", "#cccccc"))
    _set(bsdf, "Roughness", float(p.get("roughness", 0.8)))
    _set(bsdf, "Metallic", float(p.get("metalness", 0.0)))
    if key in ALPHA_GLASS or p.get("opacity") is not None:
        _set(bsdf, "Alpha", float(p.get("opacity", 0.2)))
        _set(bsdf, "Base Color", base)
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else None
        return mat
    if p.get("transmission"):
        _set(bsdf, ["Transmission Weight", "Transmission"], float(p["transmission"]))
    if p.get("emissive"):
        _set(bsdf, ["Emission Color", "Emission"], _hex(p["emissive"]))
        _set(bsdf, "Emission Strength", float(p.get("emissive_strength", 5)))

    pattern = p.get("pattern")
    if not pattern:
        _set(bsdf, "Base Color", base)
        return mat
    links = nt.links
    uv = nt.nodes.new("ShaderNodeTexCoord")
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.15
    if pattern in ("planks", "tiles"):
        brick = nt.nodes.new("ShaderNodeTexBrick")
        links.new(uv.outputs["UV"], brick.inputs["Vector"])
        brick.inputs["Color1"].default_value = _shade(base, 1.06)
        brick.inputs["Color2"].default_value = _shade(base, 0.9)
        brick.inputs["Mortar"].default_value = _shade(base, 0.55)
        brick.inputs["Scale"].default_value = 1.0
        if pattern == "planks":
            brick.inputs["Brick Width"].default_value = 1.2
            brick.inputs["Row Height"].default_value = 0.2
            brick.inputs["Mortar Size"].default_value = 0.002
            brick.offset = 0.37
        else:
            size = float(p.get("tile_size", 0.3))
            brick.inputs["Brick Width"].default_value = size
            brick.inputs["Row Height"].default_value = size
            brick.inputs["Mortar Size"].default_value = 0.003
            brick.offset = 0.0
        links.new(brick.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(brick.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        return mat
    # veins / speckle / grain / linen: noise or wave driven mix between base and accent colour
    tex = nt.nodes.new("ShaderNodeTexWave" if pattern in ("veins", "grain") else "ShaderNodeTexNoise")
    links.new(uv.outputs["UV"], tex.inputs["Vector"])
    if pattern == "veins":
        tex.inputs["Scale"].default_value = 1.2
        tex.inputs["Distortion"].default_value = 9.0
        accent = _shade(base, 0.45) if sum(base[:3]) > 1.2 else _shade(base, 3.0)
    elif pattern == "grain":
        tex.inputs["Scale"].default_value = 6.0
        tex.inputs["Distortion"].default_value = 3.0
        accent = _shade(base, 0.8)
    elif pattern == "speckle":
        tex.inputs["Scale"].default_value = 160.0
        accent = _shade(base, 0.55)
    else:  # linen
        tex.inputs["Scale"].default_value = 300.0
        accent = _shade(base, 0.85)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = base
    ramp.color_ramp.elements[1].color = accent
    ramp.color_ramp.elements[0].position = 0.55 if pattern in ("veins", "speckle") else 0.3
    links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(tex.outputs["Fac"], bump.inputs["Height"])
    bump.inputs["Strength"].default_value = 0.05
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def _key(name):
    """'wall--w_n--0.001' -> ('wall', 'wall--w_n'); 'part--fabric--2' -> ('part', 'fabric')."""
    base = name.split(".")[0]
    bits = base.split("--")
    if bits[0] == "part" and len(bits) >= 2:
        return "part", bits[1]
    if bits[0] in ROLE_DEFAULT or bits[0] == "ceiling" and len(bits) >= 2:
        return bits[0], f"{bits[0]}--{bits[1]}"
    return "object", f"node:{base}"


def build_and_render(job, files, out_path):
    """job: payload from /api/internal/render-jobs/claim. files: {"model": path, "furniture": {key: path}}."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    lib = job["materials"]
    cache = {}

    def mat(key):
        if key not in cache and key in lib:
            cache[key] = make_material(key, lib[key])
        return cache.get(key)

    scene_state = job.get("scene") or {}
    assigned = scene_state.get("materials") or {}
    cam_pos = three_to_blender(job["camera"]["position"])
    plan = job.get("floorplan") or {}
    wall_h = plan.get("default_wall_height", 2.7)
    inside = cam_pos.z < wall_h - 0.05  # interior shot keeps ceilings; overview cuts them away

    for o in _import_glb(files["model"]):
        if o.type != "MESH":
            continue
        role, key = _key(o.name)
        if role == "ceiling" and not inside:
            o.hide_render = True
            continue
        mk = assigned.get(key) or ROLE_DEFAULT.get(role)
        m = mat(mk) if mk else None
        if m:
            o.data.materials.clear()
            o.data.materials.append(m)

    # furniture: import each item once, instance per placement
    for item in scene_state.get("furniture", []):
        path = files["furniture"].get(item["key"])
        if not path:
            continue
        pivot = bpy.data.objects.new(f"furniture--{item['id']}", None)
        bpy.context.scene.collection.objects.link(pivot)
        x, z = item["position"]
        pivot.location = three_to_blender((x, 0, z))
        pivot.rotation_euler = (0, 0, math.radians(item.get("rotation", 0)))
        slots = {**job["furniture"][item["key"]]["slots"], **(item.get("materials") or {})}
        for o in _import_glb(path):
            if o.parent is None:
                o.parent = pivot
            if o.type == "MESH":
                _, slot = _key(o.name)
                m = mat(slots.get(slot, ""))
                if m:
                    o.data.materials.clear()
                    o.data.materials.append(m)

    # lighting (mirrors the browser presets)
    L = scene_state.get("lighting") or {}
    preset = L.get("preset", "daylight")
    elev = math.radians(L.get("sun_elevation", 12 if preset == "golden_hour" else 45))
    az = math.radians(L.get("sun_azimuth", 135))
    sun_dir = three_to_blender((math.cos(elev) * math.sin(az), math.sin(elev), math.cos(elev) * math.cos(az)))
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = {"daylight": 4.0, "golden_hour": 3.0, "evening": 0.15}[preset]
    sun.color = {"daylight": (1, 0.96, 0.9), "golden_hour": (1, 0.68, 0.42), "evening": (0.5, 0.58, 1)}[preset]
    sun.angle = math.radians(1.5)
    so = bpy.data.objects.new("sun", sun)
    so.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(so)
    if preset != "daylight":
        for r in plan.get("rooms", []):
            cx = sum(p[0] for p in r["polygon"]) / len(r["polygon"])
            cy = sum(p[1] for p in r["polygon"]) / len(r["polygon"])
            pl = bpy.data.lights.new(f"room-{r['id']}", "POINT")
            pl.energy = 110 if preset == "evening" else 80
            pl.color = (1, 0.82, 0.62)
            pl.shadow_soft_size = 0.3
            po = bpy.data.objects.new(pl.name, pl)
            po.location = three_to_blender((cx, (r.get("ceiling_height") or wall_h) - 0.3, cy))
            bpy.context.scene.collection.objects.link(po)

    world = bpy.data.worlds.new("world")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = {"daylight": (0.55, 0.68, 0.9, 1), "golden_hour": (0.9, 0.6, 0.4, 1), "evening": (0.02, 0.03, 0.07, 1)}[preset]
    bg.inputs["Strength"].default_value = {"daylight": 1.0, "golden_hour": 0.6, "evening": 0.2}[preset]
    bpy.context.scene.world = world

    # camera
    cam = bpy.data.cameras.new("cam")
    cam.sensor_fit = "VERTICAL"
    cam.angle_y = math.radians(job["camera"].get("fov", 50))
    cam.clip_start = 0.05
    co = bpy.data.objects.new("cam", cam)
    co.location = cam_pos
    co.rotation_euler = (three_to_blender(job["camera"]["target"]) - cam_pos).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(co)

    s = bpy.context.scene
    s.camera = co
    s.render.engine = "CYCLES"
    s.cycles.device = "GPU" if os.environ.get("RENDER_DEVICE") == "GPU" else "CPU"
    s.cycles.samples = int(job["settings"].get("samples", 128))
    # CPU-first defaults: adaptive sampling stops early on clean pixels and the OpenImageDenoise AI denoiser
    # (bundled with Blender, free, runs on CPU) cleans the rest, so low sample counts still look finished.
    s.cycles.use_adaptive_sampling = True
    s.cycles.adaptive_threshold = 0.02
    s.cycles.use_denoising = True
    if hasattr(s.cycles, "denoiser"):
        s.cycles.denoiser = "OPENIMAGEDENOISE"
    if hasattr(s.cycles, "denoising_input_passes"):
        s.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    s.render.use_persistent_data = False
    s.cycles.max_bounces = 8
    s.render.resolution_x, s.render.resolution_y = job["width"], job["height"]
    s.render.resolution_percentage = 100
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGB"
    s.view_settings.exposure = math.log2(max(0.05, float(L.get("exposure", 1.0)))) + (1.0 if inside else 0.0)
    s.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    return out_path
