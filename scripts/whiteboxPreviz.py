# -*- coding: utf-8 -*-
"""
whiteboxPreviz.py — Blender 4.x 无头（--background）白模 previz 逐镜渲染器
schema: whitebox-previz.v1（由 whiteboxPreviz.mjs 校验后调用；也可单独用 blender -b -P 本脚本）

用法（在 `--` 之后传参）：
  blender -b --factory-startup -noaudio -P whiteboxPreviz.py -- --spec "<previz.json>" --shot A1 --out "<out>/clips/A1.mp4" [--samples 8]
  blender -b --factory-startup -noaudio -P whiteboxPreviz.py -- --spec "<previz.json>" --shot A1 --stills "1,28,56" --outdir "<out>/qa"
  blender -b --factory-startup -noaudio -P whiteboxPreviz.py -- --spec "<previz.json>" --list

坐标：右手系，Z 向上，单位米。face=0° 朝 +Y；90° 朝 +X；180° 朝 -Y；270° 朝 -X。
风格：Workbench（STUDIO 灯 + OBJECT 颜色 + cavity + shadow + outline，无纹理、无 GI）——只做几何/机位/走位/时序的“白模预告”。
"""
import bpy
import sys
import os
import json
import math
import time

# ---------------------------------------------------------------- args
def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    args = {"spec": None, "shot": None, "out": None, "mode": "ffmpeg", "stills": None,
            "outdir": None, "samples": None, "width": None, "height": None, "fps": None,
            "list": False, "verbose": False, "clay": False, "scene": None}
    i = 0
    while i < len(argv):
        token = argv[i]
        if token.startswith("--"):
            key = token[2:]
            if key in ("list", "verbose", "clay"):
                args[key] = True
                i += 1
            elif i + 1 < len(argv):
                args[key] = argv[i + 1]
                i += 2
            else:
                i += 1
        else:
            i += 1
    return args


ARGS = parse_args()


def load_spec(path):
    with open(path, "r", encoding="utf-8-sig") as fh:
        return json.load(fh)


# ---------------------------------------------------------------- colors / materials
def to_color(value, fallback=(0.6, 0.6, 0.62)):
    if not value or len(value) < 3:
        return tuple(fallback)
    return (float(value[0]), float(value[1]), float(value[2]))


_MAT_CACHE = {}


def set_color(obj, color):
    c = to_color(color)
    obj.color = (c[0], c[1], c[2], 1.0)
    key = "wb_%02d%02d%02d" % (int(c[0] * 255), int(c[1] * 255), int(c[2] * 255))
    mat = _MAT_CACHE.get(key)
    if mat is None:
        mat = bpy.data.materials.new(key)
        mat.use_nodes = False
        mat.diffuse_color = (c[0], c[1], c[2], 1.0)
        mat.roughness = 0.9
        _MAT_CACHE[key] = mat
    if obj.data is not None and hasattr(obj.data, "materials"):
        obj.data.materials.clear()
        obj.data.materials.append(mat)


def link(obj, collection=None):
    (collection or bpy.context.scene.collection).objects.link(obj)
    return obj


def clear_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh, do_unlink=True)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat, do_unlink=True)
    _MAT_CACHE.clear()  # 同進程多場景（--clay 逐 scene）時，材質快取不能指向已移除的材質


# ---------------------------------------------------------------- primitives
def add_box(name, size, loc, rz=0.0, color=None, rx=0.0, ry=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (max(0.001, float(size[0])), max(0.001, float(size[1])), max(0.001, float(size[2])))
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    obj.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
    set_color(obj, color or (0.62, 0.62, 0.64))
    return obj


def add_cyl(name, radius, height, loc, rz=0.0, color=None, rx=0.0, ry=0.0, verts=24):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=float(radius), depth=float(height), location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    obj.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
    set_color(obj, color or (0.62, 0.62, 0.64))
    return obj


def add_sphere(name, radius, loc, color=None, segments=16, rings=10, ico=False):
    if ico:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=float(radius), location=(0, 0, 0))
    else:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=float(radius), location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    bpy.ops.object.shade_smooth()
    set_color(obj, color or (0.62, 0.62, 0.64))
    return obj


# ---------------------------------------------------------------- interpolation helpers
def lerp(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def ease_out(t):
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) * (1.0 - t)


def interp_keys(keys, frame, dim):
    """keys: [[f, [a,b,c...]], ...] 升序；返回长度 dim 的列表；smoothstep 段内插值。"""
    if not keys:
        return [0.0] * dim
    if frame <= keys[0][0]:
        return [float(x) for x in keys[0][1]][:dim]
    if frame >= keys[-1][0]:
        return [float(x) for x in keys[-1][1]][:dim]
    for idx in range(len(keys) - 1):
        f0, v0 = keys[idx]
        f1, v1 = keys[idx + 1]
        if f0 <= frame <= f1:
            t = smooth((frame - f0) / max(1e-6, (f1 - f0)))
            v0 = [float(x) for x in v0][:dim]
            v1 = [float(x) for x in v1][:dim]
            return [lerp(v0[k], v1[k], t) for k in range(dim)]
    return [float(x) for x in keys[-1][1]][:dim]


def interp_scalar(keys, frame, default):
    if not keys:
        return float(default)
    if frame <= keys[0][0]:
        return float(keys[0][1])
    if frame >= keys[-1][0]:
        return float(keys[-1][1])
    for idx in range(len(keys) - 1):
        f0, v0 = keys[idx]
        f1, v1 = keys[idx + 1]
        if f0 <= frame <= f1:
            t = smooth((frame - f0) / max(1e-6, (f1 - f0)))
            return lerp(float(v0), float(v1), t)
    return float(keys[-1][1])


# ---------------------------------------------------------------- set (静态布景)
def build_set(set_def):
    items = set_def.get("items") or []
    objs = []
    for idx, item in enumerate(items):
        t = str(item.get("t", "box")).lower()
        name = "SET_%s_%02d" % (item.get("id", t), idx)
        color = item.get("c") or item.get("color")
        rz = float(item.get("rz", 0.0))
        p = item.get("p") or [0, 0, 0]
        if t == "box":
            s = item.get("s") or [1, 1, 1]
            loc = [float(p[0]), float(p[1]), float(p[2]) if len(p) > 2 and p[2] is not None else float(s[2]) / 2.0]
            objs.append(add_box(name, s, loc, rz, color, item.get("rx", 0.0), item.get("ry", 0.0)))
        elif t == "plane":
            s = item.get("s") or [10, 10]
            loc = [float(p[0]), float(p[1]), float(p[2]) if len(p) > 2 and p[2] is not None else 0.0]
            objs.append(add_box(name, [s[0], s[1], float(item.get("thick", 0.04))], [loc[0], loc[1], loc[2] - float(item.get("thick", 0.04)) / 2.0], rz, color or (0.5, 0.5, 0.52)))
        elif t == "cyl":
            h = float(item.get("h", 1.0))
            loc = [float(p[0]), float(p[1]), float(p[2]) if len(p) > 2 and p[2] is not None else h / 2.0]
            objs.append(add_cyl(name, float(item.get("r", 0.3)), h, loc, rz, color, item.get("rx", 0.0), item.get("ry", 0.0)))
        elif t == "sph":
            loc = [float(p[0]), float(p[1]), float(p[2]) if len(p) > 2 and p[2] is not None else float(item.get("r", 0.5))]
            objs.append(add_sphere(name, float(item.get("r", 0.5)), loc, color))
        else:
            raise RuntimeError("未知 set item 类型：%s" % t)
    return objs


# ---------------------------------------------------------------- cast（人形：圆柱身+球头+鼻球朝向）
def build_figure(entry, defaults, frames):
    cid = str(entry.get("char") or entry.get("id") or "C")
    h = float(entry.get("h", 1.70))
    color = entry.get("c") or entry.get("color") or (0.80, 0.52, 0.30)
    root = bpy.data.objects.new("FIG_%s_ROOT" % cid, None)
    bpy.context.scene.collection.objects.link(root)
    root.empty_display_size = 0.2

    body_r = 0.115 * h
    body_h = 0.80 * h
    body = add_cyl("FIG_%s_BODY" % cid, body_r, body_h, (0, 0, 0.10 * h + body_h / 2.0), 0.0, color, verts=20)
    head = add_sphere("FIG_%s_HEAD" % cid, 0.082 * h, (0, 0, 0.935 * h), color)
    nose = add_sphere("FIG_%s_NOSE" % cid, 0.030 * h, (0, 0.082 * h, 0.94 * h), tuple(min(1.0, c * 0.55) for c in to_color(color)))
    # 双肩/双臂（细圆柱，方便读朝向与姿态）
    arm_off = 0.158 * h
    arm_len = 0.44 * h
    arm_l = add_cyl("FIG_%s_ARML" % cid, 0.040 * h, arm_len, (-arm_off, 0, 0.62 * h), 0.0, color, verts=12)
    arm_r = add_cyl("FIG_%s_ARMR" % cid, 0.040 * h, arm_len, (arm_off, 0, 0.62 * h), 0.0, color, verts=12)
    parts = [body, head, nose, arm_l, arm_r]
    for part in parts:
        part.parent = root
        part.matrix_parent_inverse = root.matrix_world.inverted()
    # 部件颜色可能被 set_color 写在 obj.color（Workbench OBJECT 色：父物体颜色会被子物体自身颜色覆盖），OK

    pose = entry.get("pose") or {}
    arm_raise = float(pose.get("armRaise", 0.0))  # 度：手臂前抬（绕 X 负向）
    if arm_raise:
        for arm in (arm_l, arm_r):
            arm.rotation_euler.x = math.radians(-arm_raise)

    anim = entry.get("anim") or []
    base_p = entry.get("p") or [0.0, 0.0]
    base_face = float(entry.get("face", 0.0))
    base_scale = float(entry.get("scale", 1.0))
    base_rot = entry.get("rot") or [0.0, 0.0, 0.0]
    if anim:
        keys = []
        for k in anim:
            f = float(k.get("f", 1))
            p = k.get("p") or base_p
            keys.append([f, [float(p[0]), float(p[1])]])
    else:
        keys = [[1, [float(base_p[0]), float(base_p[1])]]]

    face_keys = None
    if anim and any("face" in k for k in anim):
        face_keys = []
        last = base_face
        for k in anim:
            last = float(k.get("face", last))
            face_keys.append([float(k.get("f", 1)), last])

    scale_keys = None
    if anim and any(("scale" in k or "vis" in k or "s" in k) for k in anim):
        scale_keys = []
        last = base_scale
        for k in anim:
            if k.get("vis") is False:
                last = 0.001
            elif "scale" in k or "s" in k:
                last = float(k.get("scale", k.get("s", last)))
            scale_keys.append([float(k.get("f", 1)), last])

    rot_keys = None
    if anim and any("rot" in k for k in anim):
        rot_keys = []
        last = list(base_rot)
        for k in anim:
            last = k.get("rot", last)
            rot_keys.append([float(k.get("f", 1)), [float(last[0]), float(last[1]), float(last[2])]])

    for f in range(1, frames + 1):
        xy = interp_keys(keys, f, 2)
        face = interp_scalar(face_keys, f, base_face) if face_keys else base_face
        sc = interp_scalar(scale_keys, f, base_scale) if scale_keys else base_scale
        rot = interp_keys(rot_keys, f, 3) if rot_keys else [float(base_rot[0]), float(base_rot[1]), float(base_rot[2])]
        root.location = (xy[0], xy[1], float(entry.get("z", 0.0)))
        root.rotation_euler = (math.radians(rot[0]), math.radians(rot[1]), math.radians(rot[2]) - math.radians(face))
        root.scale = (sc, sc, sc)
        root.keyframe_insert("location", frame=f)
        root.keyframe_insert("rotation_euler", frame=f)
        root.keyframe_insert("scale", frame=f)
    set_linear(root)
    return root


# ---------------------------------------------------------------- props（可动画的道具/产品）
def build_prop(entry, idx, frames):
    pid = str(entry.get("id") or ("PR%02d" % (idx + 1)))
    t = str(entry.get("t", "box")).lower()
    color = entry.get("c") or entry.get("color") or (0.30, 0.55, 0.85)
    base_p = entry.get("p") or [0, 0, 0.3]
    base_rz = float(entry.get("rz", 0.0))
    root = bpy.data.objects.new("PROP_%s_ROOT" % pid, None)
    bpy.context.scene.collection.objects.link(root)
    if t == "cyl":
        r = float(entry.get("r", 0.12)); h = float(entry.get("h", 0.3))
        body = add_cyl("PROP_%s_BODY" % pid, r, h, (0, 0, 0), base_rz, color)
    elif t == "sph":
        body = add_sphere("PROP_%s_BODY" % pid, float(entry.get("r", 0.15)), (0, 0, 0), color)
    else:
        s = entry.get("size") or entry.get("s") or [0.3, 0.2, 0.3]
        body = add_box("PROP_%s_BODY" % pid, s, (0, 0, 0), base_rz, color)
    body.parent = root
    body.matrix_parent_inverse = root.matrix_world.inverted()

    anim = entry.get("anim") or []
    if anim:
        pos_keys = []
        rz_keys = []
        vis_keys = []
        last_p = [float(base_p[0]), float(base_p[1]), float(base_p[2])]
        last_rz = base_rz
        last_vis = 1.0
        for k in anim:
            f = float(k.get("f", 1))
            if "p" in k:
                last_p = [float(k["p"][0]), float(k["p"][1]), float(k["p"][2])]
            if "rz" in k:
                last_rz = float(k["rz"])
            if "vis" in k:
                last_vis = 1.0 if k["vis"] else 0.001
            pos_keys.append([f, last_p])
            rz_keys.append([f, last_rz])
            vis_keys.append([f, last_vis])
        for f in range(1, frames + 1):
            p = interp_keys(pos_keys, f, 3)
            rz = interp_scalar(rz_keys, f, base_rz)
            vis = interp_scalar(vis_keys, f, 1.0)
            root.location = (p[0], p[1], p[2])
            root.rotation_euler = (math.radians(float(entry.get("rx", 0.0))), math.radians(float(entry.get("ry", 0.0))), math.radians(rz))
            root.scale = (vis, vis, vis)
            root.keyframe_insert("location", frame=f)
            root.keyframe_insert("rotation_euler", frame=f)
            root.keyframe_insert("scale", frame=f)
        set_linear(root)
    else:
        root.location = (float(base_p[0]), float(base_p[1]), float(base_p[2]))
        root.rotation_euler = (math.radians(float(entry.get("rx", 0.0))), math.radians(float(entry.get("ry", 0.0))), math.radians(base_rz))
        root.scale = (1, 1, 1)
    return root


# ---------------------------------------------------------------- fx（烟团/爆点：多球簇）
PUFF_CLUSTER = [(0.0, 0.0, 0.0, 1.0), (0.55, 0.1, 0.05, 0.75), (-0.5, 0.15, 0.0, 0.72), (0.1, 0.55, 0.0, 0.68),
                (-0.12, -0.5, 0.08, 0.70), (0.15, 0.05, 0.55, 0.66), (-0.2, -0.05, -0.45, 0.62), (0.42, -0.4, 0.2, 0.58),
                (-0.45, -0.3, -0.15, 0.56)]


def build_fx(entry, idx, frames):
    kind = str(entry.get("type", "puff")).lower()
    color = entry.get("c") or entry.get("color") or (0.86, 0.84, 0.80)
    p = entry.get("p") or [0, 0, 1.0]
    base_scale = float(entry.get("scale", 0.6))
    birth = float(entry.get("birth", 1))
    grow = max(1.0, float(entry.get("grow", 4)))
    death = entry.get("death")
    end_scale = entry.get("endScale", 1.0)
    drift = entry.get("drift") or [0.0, 0.0, 0.0]
    rot_speed = float(entry.get("spin", 0.0))

    root = bpy.data.objects.new("FX_%02d_ROOT" % idx, None)
    bpy.context.scene.collection.objects.link(root)
    if kind == "sphere":  # 单球（如冲击波/火球核）
        body = add_sphere("FX_%02d_BODY" % idx, 1.0, (0, 0, 0), color)
        body.parent = root
        body.matrix_parent_inverse = root.matrix_world.inverted()
    else:
        for k, (cx, cy, cz, r) in enumerate(PUFF_CLUSTER):
            blob = add_sphere("FX_%02d_B%02d" % (idx, k), max(0.05, r * 0.42), (cx, cy, cz), color, ico=True)
            blob.parent = root
            blob.matrix_parent_inverse = root.matrix_world.inverted()

    def scale_at(f):
        if f < birth:
            return 0.001
        if death is not None and f > float(death):
            return 0.001
        t = (f - birth) / grow
        if t < 1.0:
            return max(0.001, base_scale * ease_out(t))
        full = base_scale
        end_frame = float(death) if death is not None else float(frames)
        span = max(1.0, end_frame - (birth + grow))
        u = min(1.0, max(0.0, (f - (birth + grow)) / span))
        return max(0.001, full * lerp(1.0, float(end_scale), u))

    span = max(1.0, (float(death) if death is not None else float(frames)) - birth)
    for f in range(1, frames + 1):
        s = scale_at(f)
        u = min(1.0, max(0.0, (f - birth) / span))
        root.location = (float(p[0]) + drift[0] * u, float(p[1]) + drift[1] * u, float(p[2]) + drift[2] * u)
        root.scale = (s, s, s)
        root.rotation_euler = (0.0, 0.0, math.radians(rot_speed * (f - 1)))
        root.keyframe_insert("location", frame=f)
        root.keyframe_insert("scale", frame=f)
        root.keyframe_insert("rotation_euler", frame=f)
    set_linear(root)
    return root


def set_linear(obj):
    ad = obj.animation_data
    if not ad or not ad.action:
        return
    act = ad.action
    fcurves = []
    try:
        fcurves = list(act.fcurves)
    except Exception:
        fcurves = []
    if not fcurves:
        # Blender 4.4+ slotted actions
        try:
            for layer in act.layers:
                for strip in layer.strips:
                    for bag in strip.channelbags:
                        fcurves.extend(list(bag.fcurves))
        except Exception:
            fcurves = []
    for fc in fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"


# ---------------------------------------------------------------- camera
def build_camera(shot, defaults, frames):
    cam_def = shot.get("camera") or {}
    keys = cam_def.get("keys") or []
    if not keys:
        raise RuntimeError("鏡 %s 缺少 camera.keys（至少 [[1,[cx,cy,cz],[tx,ty,tz]]]）" % shot.get("code"))
    cam_data = bpy.data.cameras.new("WB_CAM")
    cam_data.sensor_fit = "AUTO"
    cam_data.sensor_width = 36.0
    cam_data.clip_start = 0.05
    cam_data.clip_end = 500.0
    cam = bpy.data.objects.new("WB_CAM", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    pos_keys = [[float(k[0]), [float(x) for x in k[1]]] for k in keys]
    tgt_keys = [[float(k[0]), [float(x) for x in k[2]]] for k in keys]
    lens_keys = cam_def.get("lensKeys") or []
    base_lens = float(cam_def.get("lens", defaults.get("lens", 35.0)))
    handheld = float(cam_def.get("handheld", defaults.get("handheld", 0.0)) or 0.0)
    from mathutils import Vector

    for f in range(1, frames + 1):
        pos = interp_keys(pos_keys, f, 3)
        tgt = interp_keys(tgt_keys, f, 3)
        if handheld > 0:
            ph = 0.37
            pos[0] += handheld * (math.sin(f * 0.31 + ph) + 0.45 * math.sin(f * 0.93 + 0.4))
            pos[1] += handheld * (math.cos(f * 0.27 + ph) + 0.45 * math.sin(f * 0.79 + 1.7))
            pos[2] += handheld * 0.55 * math.sin(f * 0.41 + 0.9)
            tgt[0] += handheld * 0.6 * math.sin(f * 0.23 + 2.1)
            tgt[2] += handheld * 0.5 * math.cos(f * 0.33 + 0.3)
        cam.location = (pos[0], pos[1], pos[2])
        direction = Vector((tgt[0] - pos[0], tgt[1] - pos[1], tgt[2] - pos[2]))
        if direction.length < 1e-6:
            direction = Vector((0, 0, 0.0001))
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        lens = interp_scalar([[float(k[0]), float(k[1])] for k in lens_keys], f, base_lens) if lens_keys else base_lens
        cam_data.lens = lens
        cam.keyframe_insert("location", frame=f)
        cam.keyframe_insert("rotation_euler", frame=f)
        cam_data.keyframe_insert("lens", frame=f)
    set_linear(cam)
    if cam_data.animation_data and cam_data.animation_data.action:
        for fc in getattr(cam_data.animation_data.action, "fcurves", []):
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"
    return cam


# ---------------------------------------------------------------- render settings
def setup_render(spec, shot, args, frames, still_mode, out_file):
    sc = bpy.context.scene
    r = sc.render
    width = int(args.get("width") or spec.get("width") or 1080)
    height = int(args.get("height") or spec.get("height") or 1920)
    fps = int(args.get("fps") or spec.get("fps") or 24)
    r.resolution_x = width
    r.resolution_y = height
    r.resolution_percentage = 100
    r.fps = fps
    r.fps_base = 1.0
    sc.frame_start = 1
    sc.frame_end = frames
    r.film_transparent = False
    defaults = spec.get("defaults") or {}
    world_color = shot.get("world") or defaults.get("world") or [0.55, 0.57, 0.60]
    world = bpy.data.worlds.new("WB_WORLD")
    world.color = to_color(world_color)[:3]
    sc.world = world
    r.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light = "STUDIO"
    sh.color_type = "OBJECT"
    sh.show_shadows = True
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.show_object_outline = True
    sh.show_specular_highlight = False
    samples = str(args.get("samples") or shot.get("samples") or defaults.get("samples") or 8)
    sc.display.render_aa = samples
    r.image_settings.color_mode = "RGB"
    if still_mode:
        r.image_settings.file_format = "PNG"
        r.image_settings.color_depth = "8"
        r.image_settings.compression = 20
        r.filepath = out_file
    else:
        r.image_settings.file_format = "FFMPEG"
        r.ffmpeg.format = "MPEG4"
        r.ffmpeg.codec = "H264"
        r.ffmpeg.constant_rate_factor = "HIGH"
        r.ffmpeg.ffmpeg_preset = "GOOD"
        r.ffmpeg.gopsize = int(fps // 2) if fps >= 12 else fps
        r.ffmpeg.audio_codec = "NONE"
        r.filepath = out_file
        r.use_file_extension = False
    return fps, width, height


# ---------------------------------------------------------------- clay stills（場景資產同源母版）
# 由 previz.json 的同一份 sets（= Space Map 世界座標建的 3D 盒模型）導出：
#   SCxx_PLAN_TOPDOWN.png  正交俯視施工圖（90° 垂直向下，+Y 向上＝北，+X 向右＝東）
#   SCxx_PLAN_annot.png    俯視標注圖（CAM_A／CAM_B 角位、視野楔線、角色站位 marks）
#   SCxx_clay_CAM_A.png    A 角位 clay 幾何真值（俯視圖左上角→右下角）
#   SCxx_clay_CAM_B.png    B 角位 clay 幾何真值（俯視圖右下角→左上角）
# 人眼高度 1.5m、水平平視、水平視場約 84°（36mm 感光 ↔ lens≈20mm）、16:9 2048×1152。
def _bbox_xy():
    from mathutils import Vector
    xs, ys, zs = [], [], []
    bpy.context.view_layer.update()
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        for corner in obj.bound_box:
            w = obj.matrix_world @ Vector(corner)
            xs.append(w.x); ys.append(w.y); zs.append(w.z)
    if not xs:
        return (-3.0, 3.0, -3.0, 3.0, 0.0, 2.7)
    return (min(xs), max(xs), min(ys), max(ys), min(zs), max(zs))


def _make_camera(name="WB_CAM"):
    cam_data = bpy.data.cameras.new(name)
    cam_data.sensor_fit = "AUTO"
    cam_data.sensor_width = 36.0
    cam_data.clip_start = 0.05
    cam_data.clip_end = 500.0
    cam = bpy.data.objects.new(name, cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    return cam


def _drop_camera(cam):
    data = cam.data
    try:
        bpy.data.objects.remove(cam, do_unlink=True)
    except Exception:
        pass
    try:
        bpy.data.cameras.remove(data, do_unlink=True)
    except Exception:
        pass


def _look_at(cam, pos, tgt):
    from mathutils import Vector
    cam.location = (float(pos[0]), float(pos[1]), float(pos[2]))
    d = Vector((float(tgt[0]) - pos[0], float(tgt[1]) - pos[1], float(tgt[2]) - pos[2]))
    if d.length < 1e-6:
        d = Vector((0.0, 0.0, -1.0))
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def _add_label(text, x, y, z, size=0.26, color=(0.03, 0.03, 0.03)):
    curve = bpy.data.curves.new("LBL_" + str(text), type="FONT")
    curve.body = str(text)
    curve.size = float(size)
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    obj = bpy.data.objects.new("LBL_" + str(text), curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = (float(x), float(y), float(z))
    set_color(obj, color)
    return obj


def _add_disc(name, x, y, z, r=0.12, color=(0.9, 0.2, 0.2)):
    return add_cyl(name, r, 0.03, (x, y, z), 0.0, color, verts=20)


def _add_strip(name, p0, p1, z, w=0.06, color=(0.08, 0.08, 0.08)):
    """俯視圖上的粗線段（兩點間細長方塊，平放）。"""
    dx = float(p1[0]) - float(p0[0]); dy = float(p1[1]) - float(p0[1])
    length = math.hypot(dx, dy)
    if length < 1e-6:
        return None
    ang = math.degrees(math.atan2(dy, dx))
    return add_box(name, [length, w, 0.03], [(float(p0[0]) + float(p1[0])) / 2.0, (float(p0[1]) + float(p1[1])) / 2.0, float(z)], ang, color)


def _auto_marks(shots, set_name, scenes_cfg):
    marks = []
    seen = set()
    for s in shots:
        if s.get("set") != set_name:
            continue
        for c in (s.get("cast") or []):
            cid = str(c.get("char") or c.get("id") or "C")
            if cid in seen:
                continue
            seen.add(cid)
            p = c.get("p") or ((c.get("anim") or [{}])[0].get("p")) or [0.0, 0.0]
            marks.append({"label": cid, "p": [float(p[0]), float(p[1])], "face": c.get("face", 0.0), "c": c.get("c")})
    return marks


def run_clay(spec):
    """--clay：同源導出俯視施工圖＋標注圖＋A/B clay 幾何真值（逐 scene 一組 PNG）。"""
    t0 = time.time()
    clay = spec.get("clay") or {}
    width = int(ARGS.get("width") or clay.get("width") or 2048)
    height = int(ARGS.get("height") or clay.get("height") or 1152)
    if abs(width / float(height) - 16.0 / 9.0) > 0.01:
        height = int(round(width * 9.0 / 16.0))
    eye = float(clay.get("eyeHeight", 1.5))
    hfov = float(clay.get("hfov", 84.0))
    inset = float(clay.get("inset", 0.35))
    lens = float(clay.get("lens") or (18.0 / math.tan(math.radians(hfov) / 2.0)))  # sensor 36mm → HFOV84° ≈ 20mm
    sets = spec.get("sets") or {}
    scenes_cfg = clay.get("scenes") or {}
    only = ARGS.get("scene")
    if only:
        names = [x.strip() for x in str(only).split(",") if x.strip()]
    else:
        names = list(scenes_cfg.keys()) + [k for k in sets.keys() if k not in scenes_cfg]
    if not names:
        raise SystemExit("whiteboxPreviz.py --clay: spec 沒有任何 sets 可導出")
    outdir = os.path.abspath(ARGS.get("outdir") or os.path.dirname(os.path.abspath(ARGS["spec"])))
    os.makedirs(outdir, exist_ok=True)
    ARGS["width"] = str(width); ARGS["height"] = str(height)
    ARGS.setdefault("samples", None)
    if ARGS.get("samples") is None and clay.get("samples") is not None:
        ARGS["samples"] = str(clay.get("samples"))
    shots = spec.get("shots") or []
    for name in names:
        if name not in sets and name not in scenes_cfg:
            raise SystemExit("whiteboxPreviz.py --clay: 找不到 set／scene %s（spec.sets：%s）" % (name, "、".join(sets.keys()) or "無"))
        cfg = scenes_cfg.get(name) or {}
        clear_scene()
        if name in sets:
            build_set(sets[name])
        minx, maxx, miny, maxy, minz, maxz = _bbox_xy()
        cx = (minx + maxx) / 2.0; cy = (miny + maxy) / 2.0
        camA = list(cfg.get("camA") or [minx + inset, maxy - inset])
        camB = list(cfg.get("camB") or [maxx - inset, miny + inset])
        lookA = list(cfg.get("lookA") or [cx, cy])
        lookB = list(cfg.get("lookB") or [cx, cy])
        zA = float(camA[2]) if len(camA) > 2 else eye
        zB = float(camB[2]) if len(camB) > 2 else eye
        world = cfg.get("world") or clay.get("world") or [0.62, 0.64, 0.67]
        sc = bpy.context.scene

        # ---- ① 俯視施工圖（正交，+Y 上＝北，+X 右＝東；俯視圖左上角＝西北、右下角＝東南）
        sx = maxx - minx; sy = maxy - miny
        cam = _make_camera("WB_CLAY_PLAN")
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = max(sx, sy * width / float(height)) * 1.10
        cam.location = (cx, cy, maxz + 2.0)
        cam.rotation_euler = (0.0, 0.0, 0.0)
        setup_render(spec, {"world": world}, ARGS, 1, True, os.path.join(outdir, "tmp.png").replace("\\", "/"))
        sc.display.shading.show_shadows = False  # 施工圖/標注圖：平面圖不要大片投影，只留 cavity 讀牆線
        plan_png = os.path.join(outdir, "%s_PLAN_TOPDOWN.png" % name).replace("\\", "/")
        sc.render.filepath = plan_png
        bpy.ops.render.render(write_still=True)
        print("WB_CLAY_PLAN %s -> %s" % (name, plan_png))
        _drop_camera(cam)

        # ---- ② 俯視標注圖（CAM_A／CAM_B、視野楔線、角色站位 marks；疊在最上層）
        zov = maxz + 0.05
        lsize = max(0.22, max(sx, sy) * 0.05)
        lw = max(0.035, max(sx, sy) * 0.008)
        colA = (0.12, 0.35, 0.95); colB = (0.95, 0.42, 0.08)
        ann = []
        for tag, camxy, look, col in (("CAM_A", camA, lookA, colA), ("CAM_B", camB, lookB, colB)):
            cxp, cyp = float(camxy[0]), float(camxy[1])
            lx, ly = float(look[0]), float(look[1])
            vx, vy = lx - cxp, ly - cyp
            vl = math.hypot(vx, vy) or 1.0
            ux, uy = vx / vl, vy / vl
            ann.append(_add_disc("ANN_%s" % tag, cxp, cyp, zov, r=max(0.10, lw * 2.2), color=col))
            lxp, lyp = cxp + ux * lsize * 2.0, cyp + uy * lsize * 1.6
            ann.append(_add_label(tag, lxp, lyp, zov + 0.01, size=lsize, color=col))
            ang0 = math.atan2(uy, ux)
            half = math.radians(hfov) / 2.0
            wlen = max(sx, sy) * 0.55
            for sgn in (-1.0, 1.0):
                a2 = ang0 + sgn * half
                ann.append(_add_strip("ANN_%s_FOV%s" % (tag, "L" if sgn < 0 else "R"), (cxp, cyp), (cxp + math.cos(a2) * wlen, cyp + math.sin(a2) * wlen), zov, w=lw, color=col))
        marks = cfg.get("marks")
        if marks is None:
            marks = _auto_marks(shots, name, scenes_cfg)
        for mi, m in enumerate(marks):
            p = m.get("p") or [0.0, 0.0]
            px, py = float(p[0]), float(p[1])
            mc = m.get("c") or (0.10, 0.75, 0.25)
            ann.append(_add_disc("ANN_MARK_%s" % mi, px, py, zov, r=max(0.09, lw * 2.0), color=mc))
            if m.get("face") is not None:
                fa = math.radians(float(m.get("face") or 0.0))
                fdx, fdy = math.sin(fa), math.cos(fa)  # face 0=+Y、90=+X
                ann.append(_add_strip("ANN_MARK_ARR_%s" % mi, (px, py), (px + fdx * lsize * 1.8, py + fdy * lsize * 1.8), zov, w=lw, color=mc))
            lbl = m.get("label") or ("M%d" % (mi + 1))
            ann.append(_add_label(lbl, px, py + lsize * 1.35, zov + 0.01, size=lsize * 0.85, color=(0.05, 0.05, 0.05)))
        for wi, wl in enumerate(cfg.get("wallLabels") or []):
            wp = wl.get("p") or [0.0, 0.0]
            ann.append(_add_label(wl.get("label") or ("W%d" % (wi + 1)), float(wp[0]), float(wp[1]), zov + 0.01, size=lsize * 0.8, color=(0.35, 0.35, 0.35)))
        cam = _make_camera("WB_CLAY_ANNOT")
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = max(sx, sy * width / float(height)) * 1.10
        cam.location = (cx, cy, maxz + 2.0)
        cam.rotation_euler = (0.0, 0.0, 0.0)
        annot_png = os.path.join(outdir, "%s_PLAN_annot.png" % name).replace("\\", "/")
        sc.render.filepath = annot_png
        bpy.ops.render.render(write_still=True)
        print("WB_CLAY_ANNOT %s -> %s" % (name, annot_png))
        _drop_camera(cam)
        for obj in ann:  # 標注只在 annot 圖出現，不能出現在 clay 幾何真值圖
            if obj is None:
                continue
            data = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            try:
                if obj.type == "FONT" or isinstance(data, bpy.types.TextCurve):
                    bpy.data.curves.remove(data, do_unlink=True)
            except Exception:
                pass

        # ---- ③④ A／B clay 幾何真值（人眼高 1.5m、水平平視、HFOV≈84°、16:9）
        sc.display.shading.show_shadows = True  # 幾何真值圖保留投影讀空間深度
        files = {"plan": os.path.basename(plan_png), "annot": os.path.basename(annot_png)}
        for tag, camxy, look, zc in (("CAM_A", camA, lookA, zA), ("CAM_B", camB, lookB, zB)):
            cam = _make_camera("WB_CLAY_%s" % tag)
            cam.data.type = "PERSP"
            cam.data.lens = float(cfg.get("lens") or lens)
            _look_at(cam, (float(camxy[0]), float(camxy[1]), zc), (float(look[0]), float(look[1]), zc))  # 同高 → 水平平視
            clay_png = os.path.join(outdir, "%s_clay_%s.png" % (name, tag)).replace("\\", "/")
            sc.render.filepath = clay_png
            bpy.ops.render.render(write_still=True)
            print("WB_CLAY_%s %s -> %s" % (tag, name, clay_png))
            files["clayA" if tag == "CAM_A" else "clayB"] = os.path.basename(clay_png)
            _drop_camera(cam)
        summary = {"scene": name, "width": width, "height": height, "eyeHeight": eye, "hfov": hfov,
                   "lens": float(cfg.get("lens") or lens), "bbox": {"minX": round(minx, 3), "maxX": round(maxx, 3), "minY": round(miny, 3), "maxY": round(maxy, 3)},
                   "camA": [round(float(camA[0]), 3), round(float(camA[1]), 3)], "camB": [round(float(camB[0]), 3), round(float(camB[1]), 3)],
                   "lookA": [round(float(lookA[0]), 3), round(float(lookA[1]), 3)], "lookB": [round(float(lookB[0]), 3), round(float(lookB[1]), 3)],
                   "files": files}
        print("WB_CLAY_JSON " + json.dumps(summary, ensure_ascii=False))
    print("WB_CLAY_DONE scenes=%d sec=%.1f outdir=%s" % (len(names), time.time() - t0, outdir))


# ---------------------------------------------------------------- main
def main():
    t0 = time.time()
    if not ARGS.get("spec") or not os.path.exists(ARGS["spec"]):
        raise SystemExit("whiteboxPreviz.py: 缺少或找不到 --spec")
    spec = load_spec(ARGS["spec"])
    shots = spec.get("shots") or []
    if ARGS.get("list"):
        for s in shots:
            print("WB_SHOT %s %s frames=%s set=%s" % (s.get("code"), s.get("shotId", ""), s.get("frames"), s.get("set", "")))
        return
    if ARGS.get("clay"):
        run_clay(spec)
        return
    code = ARGS.get("shot")
    shot = next((s for s in shots if str(s.get("code")) == str(code)), None)
    if shot is None:
        raise SystemExit("whiteboxPreviz.py: spec 中找不到鏡號 %s" % code)
    frames = int(shot.get("frames") or 0)
    if frames < 1:
        raise SystemExit("whiteboxPreviz.py: 鏡 %s frames 必須 >= 1" % code)
    defaults = spec.get("defaults") or {}
    sets = spec.get("sets") or {}

    clear_scene()
    set_name = shot.get("set")
    if set_name:
        if set_name not in sets:
            raise SystemExit("whiteboxPreviz.py: 鏡 %s 的 set=%s 不在 spec.sets" % (code, set_name))
        build_set(sets[set_name])
    for inline in (shot.get("setItems") or []):
        build_set({"items": [inline]})
    for entry in (shot.get("cast") or []):
        build_figure(entry, defaults, frames)
    for idx, entry in enumerate(shot.get("props") or []):
        build_prop(entry, idx, frames)
    for idx, entry in enumerate(shot.get("fx") or []):
        build_fx(entry, idx, frames)
    build_camera(shot, defaults, frames)

    stills = ARGS.get("stills")
    if stills:
        outdir = ARGS.get("outdir") or os.path.dirname(os.path.abspath(ARGS["out"] or "."))
        os.makedirs(outdir, exist_ok=True)
        sc = bpy.context.scene
        setup_render(spec, shot, ARGS, frames, True, os.path.join(outdir, "tmp.png").replace("\\", "/"))
        for part in str(stills).split(","):
            part = part.strip()
            if not part:
                continue
            f = max(1, min(frames, int(part)))
            sc.frame_set(f)
            png = os.path.join(outdir, "%s_f%03d.png" % (code, f)).replace("\\", "/")
            sc.render.filepath = png
            bpy.ops.render.render(write_still=True)
            print("WB_STILL %s f=%d -> %s" % (code, f, png))
    else:
        out_file = (ARGS.get("out") or "").replace("\\", "/")
        if not out_file:
            raise SystemExit("whiteboxPreviz.py: 需要 --out 輸出 mp4 路徑")
        os.makedirs(os.path.dirname(os.path.abspath(out_file)), exist_ok=True)
        setup_render(spec, shot, ARGS, frames, False, out_file)
        bpy.ops.render.render(animation=True)
        print("WB_DONE shot=%s frames=%d out=%s sec=%.1f" % (code, frames, out_file, time.time() - t0))


if __name__ == "__main__":
    main()