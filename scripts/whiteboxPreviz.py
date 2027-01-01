# -*- coding: utf-8 -*-
"""
whiteboxPreviz.py — Blender 4.x 无头（--background）白模 previz 逐镜渲染器
schema: whitebox-previz.v1（由 whiteboxPreviz.mjs 校验后调用；也可单独用 blender -b -P 本脚本）

用法（在 `--` 之后传参）：
  blender -b --factory-startup -noaudio -P whiteboxPreviz.py -- --spec "<previz.json>" --shot A1 --out "<out>/clips/A1.mp4" [--samples 8] [--shade soft|classic]
  blender -b --factory-startup -noaudio -P whiteboxPreviz.py -- --spec "<previz.json>" --shot A1 --stills "1,28,56" --outdir "<out>/qa" [--look 3d|depth|silhouette|line]
  blender -b --factory-startup -noaudio -P whiteboxPreviz.py -- --spec "<previz.json>" --shot A1 --look depth --out "<out>/looks/A1_depth.mp4"
  blender -b --factory-startup -noaudio -P whiteboxPreviz.py -- --spec "<previz.json>" --jobsFile "<jobs.json>"
  blender -b --factory-startup -noaudio -P whiteboxPreviz.py -- --spec "<previz.json>" --list

坐标：右手系，Z 向上，单位米。face=0° 朝 +Y；90° 朝 +X；180° 朝 -Y；270° 朝 -X。
风格：Workbench（STUDIO 灯 + OBJECT 颜色 + cavity + shadow，无纹理、无 GI）——只做几何/机位/走位/时序的“白模预告”。
look（2027-01-02 同源多 look）：3d＝灰模人台（clips/<code>.mp4 主参考 <Video 1>，默认）；depth＝EEVEE View-Z 灰阶
（近白远黑、背景 0、每镜固定 near/far，sidecar 供 QA）；silhouette＝EEVEE 白剪影；line＝Workbench 平涂线稿（分镜/概念图用）。
shade（3d look 质感）：soft＝默认（WaveSpeed 3D 对齐：无 outline、柔 cavity、关节球更细、头十字线更幼）；classic＝旧观感。
"""
import bpy
import sys
import os
import json
import math
import copy
import time

# ---------------------------------------------------------------- args
def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    args = {"spec": None, "shot": None, "out": None, "mode": "ffmpeg", "stills": None,
            "outdir": None, "samples": None, "width": None, "height": None, "fps": None,
            "list": False, "verbose": False, "clay": False, "scene": None,
            "look": "3d", "shade": None, "jobsFile": None}
    i = 0
    while i < len(argv):
        token = argv[i]
        if token.startswith("--"):
            key = token[2:]
            if key in ("list", "verbose", "clay", "list-poses"):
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
LOOKS = ("3d", "depth", "silhouette", "line")
_T0 = time.time()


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
    try:
        _LOOK_MAT_BACKUP.clear()  # look 換材質 backup（depth／silhouette）不可帶到下一鏡
    except Exception:
        pass
    try:
        bpy.app.handlers.frame_change_pre.clear()  # 每人偶的逐幀姿勢 handler 不帶到下一鏡
    except Exception:
        pass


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


def add_ellipsoid(name, radii, loc=(0, 0, 0), color=None, rot=(0, 0, 0), segments=20, rings=12):
    """平滑橢球體（3D 雕塑人台的肌肉/軀幹/頭部體塊；radius=1 球再縮放）。"""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=int(segments), ring_count=int(rings), radius=1.0, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (max(0.001, float(radii[0])), max(0.001, float(radii[1])), max(0.001, float(radii[2])))
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    obj.rotation_euler = (math.radians(float(rot[0])), math.radians(float(rot[1])), math.radians(float(rot[2])))
    bpy.ops.object.shade_smooth()
    set_color(obj, color or (0.72, 0.72, 0.74))
    return obj


def _activate(obj):
    try:
        bpy.ops.object.select_all(action="DESELECT")
    except Exception:
        pass
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def _apply_scale(obj):
    _activate(obj)
    try:
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    except Exception:
        pass


def _finish_bevel(obj, bevel=0.0, seg=2, smooth_angle=35.0):
    """倒角 + 按角度平滑（Workbench 只需几何细节，不需要贴图）。"""
    if bevel and float(bevel) > 0.0:
        _apply_scale(obj)
        try:
            mod = obj.modifiers.new("WB_Bevel", "BEVEL")
            mod.width = float(bevel)
            mod.segments = max(1, int(seg))
            mod.limit_method = "ANGLE"
            mod.angle_limit = math.radians(40.0)
            try:
                mod.harden_normals = True
            except Exception:
                pass
        except Exception:
            pass
    _activate(obj)
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(float(smooth_angle)))
    except Exception:
        try:
            bpy.ops.object.shade_smooth()
        except Exception:
            pass
    return obj


def add_rounded_box(name, size, loc, rz=0.0, color=None, rx=0.0, ry=0.0, bevel=0.008, seg=2):
    """帶倒角的精細盒體（產品外殼／傢具板件／道具主體）。"""
    s = [max(0.001, float(size[0])), max(0.001, float(size[1])), max(0.001, float(size[2]))]
    bw = min(float(bevel), min(s) * 0.45)
    obj = add_box(name, s, loc, rz, color, rx, ry)
    return _finish_bevel(obj, bw, seg)


def add_rounded_cyl(name, radius, height, loc, rz=0.0, color=None, rx=0.0, ry=0.0, verts=32, bevel=0.004, seg=2):
    """帶倒角的精細圓柱（瓶身／杯身／充電器插腳座／鏡頭筒）。"""
    r = max(0.001, float(radius)); h = max(0.001, float(height))
    bw = min(float(bevel), r * 0.40, h * 0.40)
    obj = add_cyl(name, r, h, loc, rz, color, rx, ry, verts=max(8, int(verts)))
    return _finish_bevel(obj, bw, seg)


def add_cone(name, r1, r2, height, loc, rz=0.0, color=None, rx=0.0, ry=0.0, verts=32, bevel=0.0, seg=2):
    bpy.ops.mesh.primitive_cone_add(vertices=max(8, int(verts)), radius1=max(0.001, float(r1)), radius2=max(0.0005, float(r2)),
                                    depth=max(0.001, float(height)), location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    obj.rotation_euler = (math.radians(float(rx)), math.radians(float(ry)), math.radians(float(rz)))
    set_color(obj, color or (0.62, 0.62, 0.64))
    return _finish_bevel(obj, min(float(bevel), float(r1) * 0.3, float(height) * 0.3) if bevel else 0.0, seg)


def add_torus(name, major_r, minor_r, loc, rz=0.0, color=None, rx=0.0, ry=0.0,
              major_seg=32, minor_seg=10, scale=(1.0, 1.0, 1.0)):
    bpy.ops.mesh.primitive_torus_add(major_segments=max(12, int(major_seg)), minor_segments=max(6, int(minor_seg)),
                                     major_radius=max(0.001, float(major_r)), minor_radius=max(0.001, float(minor_r)),
                                     location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    obj.rotation_euler = (math.radians(float(rx)), math.radians(float(ry)), math.radians(float(rz)))
    sc = scale if isinstance(scale, (list, tuple)) and len(scale) >= 3 else (1.0, 1.0, 1.0)
    obj.scale = (float(sc[0]), float(sc[1]), float(sc[2]))
    if abs(obj.scale.x - 1) > 1e-6 or abs(obj.scale.y - 1) > 1e-6 or abs(obj.scale.z - 1) > 1e-6:
        _apply_scale(obj)
    set_color(obj, color or (0.62, 0.62, 0.64))
    _activate(obj)
    try:
        bpy.ops.object.shade_smooth()
    except Exception:
        pass
    return obj


def add_tube(name, p1, p2, radius, color=None, verts=16):
    """兩點之間的圓管（扶手／支架／線纜／拉桿）。"""
    from mathutils import Vector
    a = Vector((float(p1[0]), float(p1[1]), float(p1[2])))
    b = Vector((float(p2[0]), float(p2[1]), float(p2[2])))
    vec = b - a
    length = max(0.001, vec.length)
    mid = (a + b) * 0.5
    bpy.ops.mesh.primitive_cylinder_add(vertices=max(8, int(verts)), radius=max(0.001, float(radius)), depth=length, location=(0, 0, 0))
    obj = bpy.context.active_object
    obj.name = name
    obj.location = (mid.x, mid.y, mid.z)
    obj.rotation_euler = vec.to_track_quat("Z", "Y").to_euler("XYZ")
    set_color(obj, color or (0.62, 0.62, 0.64))
    _activate(obj)
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    except Exception:
        try:
            bpy.ops.object.shade_smooth()
        except Exception:
            pass
    return obj


def add_empty(name, parent=None, loc=(0, 0, 0), display=0.08):
    """關節 Empty（root→pelvis→spine→… 層級；local location 為相對父關節的靜止偏移）。"""
    from mathutils import Matrix
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    obj.empty_display_size = float(display)
    if parent is not None:
        obj.parent = parent
        obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    obj.rotation_mode = "XYZ"
    return obj


def parent_local(obj, parent, loc=(0, 0, 0), rot=(0, 0, 0)):
    """把已建好的 mesh parent 到關節 Empty，使用關節 local 座標（矩陣父逆＝單位矩陣）。"""
    from mathutils import Matrix
    obj.parent = parent
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    obj.rotation_euler = (math.radians(float(rot[0])), math.radians(float(rot[1])), math.radians(float(rot[2])))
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


# ---------------------------------------------------------------- 精細產品／道具模型庫（model 預設 + parts 自訂）
# 2026-12-29 用戶定：除人物外，產品和道具也需要精細建模。
# 座標：X＝寬、Y＝深（+Y 為正面）、Z＝高；model 預設 parts 以「底部中心 z=0」定義，
# build_assembly 會自動量 bbox 並把 root 對齊到 bbox 中心（props 的 p 仍是中心；sets 無 z 時自動落地）。
MODEL_DEFAULTS = {
    "charger": (0.045, 0.028, 0.058),
    "powerbank": (0.068, 0.016, 0.140),
    "phone": (0.072, 0.009, 0.152),
    "laptop": (0.330, 0.230, 0.230),
    "tv": (0.620, 0.040, 0.420),
    "monitor": (0.620, 0.040, 0.420),
    "speaker": (0.200, 0.180, 0.320),
    "bottle": (0.072, 0.072, 0.230),
    "cup": (0.085, 0.085, 0.100),
    "can": (0.066, 0.066, 0.122),
    "table": (1.400, 0.800, 0.750),
    "desk": (1.600, 0.800, 0.750),
    "chair": (0.460, 0.500, 0.920),
    "sofa": (1.800, 0.850, 0.820),
    "lamp": (0.320, 0.320, 0.460),
    "crate": (0.500, 0.400, 0.350),
    "door": (0.900, 0.060, 2.050),
    "camera": (0.140, 0.085, 0.100),
}
MODEL_NAMES = tuple(sorted(MODEL_DEFAULTS.keys()))


def _shade(c, f):
    c = to_color(c)
    return tuple(max(0.0, min(1.0, float(x) * float(f))) for x in c)


def _model_palette(base):
    c = to_color(base or (0.62, 0.62, 0.64))
    return {"body": c, "mid": _shade(c, 0.78), "dark": _shade(c, 0.36), "dark2": _shade(c, 0.20),
            "light": _shade(c, 1.28), "metal": (0.76, 0.78, 0.81), "accent": _shade(c, 1.35)}


def _P(shape, **kw):
    d = {"shape": shape}
    d.update(kw)
    return d


def _model_dims(model, entry):
    dims = MODEL_DEFAULTS.get(model)
    if dims is None:
        raise RuntimeError("未知 model：%s（可用：%s）" % (model, "、".join(MODEL_NAMES)))
    w, d, h = dims
    s = entry.get("s") or entry.get("size")
    if isinstance(s, (list, tuple)):
        if len(s) > 0 and s[0] is not None:
            w = float(s[0])
        if len(s) > 1 and s[1] is not None:
            d = float(s[1])
        if len(s) > 2 and s[2] is not None:
            h = float(s[2])
    if entry.get("h") is not None:
        h = float(entry.get("h"))
    if model in ("bottle", "cup", "can", "lamp"):
        if entry.get("r") is not None:
            w = d = float(entry.get("r")) * 2.0
        elif isinstance(s, (list, tuple)) and s:
            w = float(s[0]); d = float(s[1]) if len(s) > 1 and s[1] is not None else w
    return max(0.005, w), max(0.005, d), max(0.005, h)


def _model_parts(model, entry):
    """回傳以底部中心 z=0 定義的 parts 列表（由 build_assembly 倒角、上色、置中）。"""
    w, d, h = _model_dims(model, entry)
    m = min(w, d, h)

    if model == "charger":
        # 2026-12-29 修正（酷飛鯊實物 45×28×58mm）：直立時插腳在 +Z 頂部（15mm），
        # USB-C 輸出孔在 -Z 底面中央；插牆時用 root rx=-90 令 +Z 指向牆內、-Z（輸出孔）朝外。
        bw, bd = w, d
        bh = h
        parts = [
            _P("rbox", p=(0, 0, bh * 0.5), s=(bw, bd, bh), bevel=m * 0.18, seg=3, role="body"),
        ]
        # USB-C 輸出孔在底面（z=0）中央：金屬圈 + 橙紅舌片；長軸沿 Y（實物底部視圖為豎長孔）
        if entry.get("port", True):
            parts.extend([
                _P("rbox", p=(0, 0, -0.0002), s=(0.0052, 0.0118, 0.0016), bevel=0.0007, role="metal"),
                _P("rbox", p=(0, 0, -0.0009), s=(0.0026, 0.0082, 0.0010), bevel=0.0004, c=(0.95, 0.32, 0.06)),
            ])
        # 兩片平行扁平插腳在 +Z 頂部（不是 -Y 背面）
        if entry.get("prongs", True):
            pl = float(entry.get("prongLen", 0.015))
            pt = max(0.0014, bd * 0.060)   # Y 方向厚度
            pw = max(0.0045, bw * 0.110)   # X 方向寬度（扁平金屬片）
            sp = float(entry.get("pinSpacing", bw * 0.19))
            for sign in (1.0, -1.0):
                parts.append(_P("rbox", p=(sign * sp, 0, bh + pl * 0.5),
                                s=(pw, pt, pl), bevel=pt * 0.35, role="metal"))
        return parts

    if model == "powerbank":
        t = min(0.003, d * 0.15)
        parts = [
            _P("rbox", p=(0, 0, h * 0.5), s=(w, d, h), bevel=m * 0.24, seg=3, role="body"),
            _P("rbox", p=(0, d * 0.5 + 0.0004, h * 0.52), s=(w * 0.88, 0.0012, h * 0.78), bevel=m * 0.12, role="mid"),
            # 頂端接口：USB-C + USB-A
            _P("rbox", p=(-w * 0.16, 0, h + 0.0002), s=(w * 0.24, d * 0.42, t * 1.6), bevel=t * 0.4, role="metal"),
            _P("rbox", p=(-w * 0.16, 0, h + 0.0010), s=(w * 0.18, d * 0.26, t), bevel=t * 0.2, role="dark2"),
            _P("rbox", p=(w * 0.18, 0, h + 0.0002), s=(w * 0.30, d * 0.55, t * 1.6), bevel=t * 0.4, role="metal"),
            _P("rbox", p=(w * 0.18, 0, h + 0.0010), s=(w * 0.23, d * 0.42, t), bevel=t * 0.2, role="dark2"),
            _P("rbox", p=(0, d * 0.5 + 0.0016, h * 0.14), s=(w * 0.10, 0.0012, h * 0.035), bevel=m * 0.05, role="metal"),  # 電源鍵
        ]
        # 4 顆 LED 指示燈
        for i in range(4):
            parts.append(_P("cyl", p=(-w * 0.24 + i * w * 0.075, d * 0.5 + 0.0014, h * 0.72),
                            r=min(0.0022, w * 0.018), h=0.0012, rx=90, role="light" if i < 3 else "dark"))
        return parts

    if model == "phone":
        bv = max(0.003, min(w, d) * 0.30)
        parts = [
            _P("rbox", p=(0, 0, h * 0.5), s=(w, d, h), bevel=bv, seg=3, role="body"),
            _P("rbox", p=(0, d * 0.5 + 0.0005, h * 0.5), s=(w * 0.91, 0.0012, h * 0.88), bevel=min(w, h) * 0.07, seg=3, role="dark2"),
            _P("rbox", p=(0, d * 0.5 + 0.0012, h * 0.5), s=(w * 0.86, 0.0010, h * 0.83), bevel=min(w, h) * 0.05, seg=2, role="dark"),
            # 背面鏡頭島
            _P("rbox", p=(-w * 0.24, -d * 0.5 - 0.0005, h * 0.80), s=(w * 0.38, 0.003, h * 0.17), bevel=min(w, h) * 0.06, seg=2, role="mid"),
        ]
        for (dx, dz, rr) in [(-w * 0.31, h * 0.83, w * 0.095), (-w * 0.31, h * 0.76, w * 0.095), (-w * 0.15, h * 0.80, w * 0.085)]:
            parts.append(_P("cyl", p=(dx, -d * 0.5 - 0.0025, dz), r=rr, h=0.004, rx=90, bevel=rr * 0.25, role="metal"))
            parts.append(_P("cyl", p=(dx, -d * 0.5 - 0.0038, dz), r=rr * 0.62, h=0.003, rx=90, bevel=rr * 0.15, role="dark2"))
        parts.append(_P("cyl", p=(0, d * 0.5 + 0.0015, h * 0.94), r=w * 0.032, h=0.0012, rx=90, role="dark2"))
        parts.append(_P("rbox", p=(w * 0.5 + 0.0004, 0, h * 0.66), s=(0.0022, d * 0.35, h * 0.095), bevel=0.0008, role="mid"))
        return parts

    if model == "laptop":
        t = min(0.018, h * 0.09)
        ang = math.radians(float(entry.get("openAngle", 12.0)))
        sh = max(0.08, h - t)
        hy = -d * 0.5 + 0.012
        hz = t + 0.004
        lc = (0.0, hy - math.sin(ang) * sh * 0.5, hz + math.cos(ang) * sh * 0.5)
        ny, nz = math.cos(ang), math.sin(ang)
        parts = [
            _P("rbox", p=(0, 0, t * 0.5), s=(w, d, t), bevel=min(w, d, t) * 0.28, seg=3, role="body"),
            _P("rbox", p=(0, -d * 0.06, t + 0.0005), s=(w * 0.84, d * 0.40, 0.0012), bevel=0.003, role="mid"),
            _P("rbox", p=(0, d * 0.31, t + 0.0005), s=(w * 0.30, d * 0.22, 0.0012), bevel=0.002, role="mid"),
            _P("cyl", p=(0, hy, t + 0.002), r=0.007, h=w * 0.92, ry=90, bevel=0.002, role="metal"),
            _P("rbox", p=lc, s=(w * 0.96, 0.007, sh), bevel=min(w, sh) * 0.035, seg=3, rx=math.degrees(ang), role="body"),
            _P("rbox", p=(lc[0], lc[1] + ny * 0.0045, lc[2] + nz * 0.0045), s=(w * 0.86, 0.0014, sh * 0.84),
               bevel=min(w, sh) * 0.02, rx=math.degrees(ang), role="dark2"),
            _P("cyl", p=(lc[0], lc[1] + ny * 0.0060, lc[2] + nz * 0.0060 + sh * 0.405), r=0.0022, h=0.0012, rx=90, role="mid"),
        ]
        # 鍵盤：5 行 × 12 鍵（精細小鍵帽）
        rows, cols = 5, 12
        kw = w * 0.74 / cols
        kd = d * 0.32 / rows
        y0 = -d * 0.06 - (rows - 1) * kd * 0.5
        for r in range(rows):
            for c in range(cols):
                if r == 4 and 4 <= c <= 7:
                    continue
                parts.append(_P("rbox", p=(-w * 0.37 + (c + 0.5) * kw, y0 + r * kd, t + 0.0020),
                                s=(kw * 0.80, kd * 0.72, 0.0020), bevel=0.0012, role="dark"))
        parts.append(_P("rbox", p=(0, y0 + 4 * kd, t + 0.0022), s=(kw * 3.6, kd * 0.72, 0.0022), bevel=0.0012, role="dark"))  # 空白鍵
        return parts

    if model in ("tv", "monitor"):
        has_stand = bool(entry.get("stand", True))
        base_h = h * 0.20 if has_stand else 0.0
        screen_h = max(0.05, h - base_h)
        pz = base_h + screen_h * 0.5
        bz = d * 0.06
        parts = [
            _P("rbox", p=(0, 0, pz), s=(w, d, screen_h), bevel=min(w, screen_h) * 0.025, seg=3, role="body"),
            _P("rbox", p=(0, d * 0.5 + 0.0005, pz), s=(w * 0.94, 0.0015, screen_h * 0.89), bevel=min(w, screen_h) * 0.012, role="dark2"),
            _P("rbox", p=(0, d * 0.5 + 0.0012, pz - screen_h * 0.47), s=(w * 0.10, 0.0025, screen_h * 0.025), bevel=0.001, role="metal"),
        ]
        if has_stand:
            nw = w * 0.11
            parts += [
                _P("rbox", p=(0, -d * 0.1, base_h * 0.55), s=(nw, bz, base_h * 0.95), bevel=nw * 0.18, role="mid"),
                _P("rbox", p=(0, -d * 0.05, base_h * 0.07), s=(w * 0.48, d * 2.6, base_h * 0.14), bevel=base_h * 0.06, role="body"),
            ]
        return parts

    if model == "speaker":
        fy = d * 0.5
        parts = [
            _P("rbox", p=(0, 0, h * 0.5), s=(w, d, h), bevel=m * 0.12, seg=3, role="body"),
            _P("rbox", p=(0, fy + 0.0015, h * 0.5), s=(w * 0.86, 0.004, h * 0.88), bevel=m * 0.06, seg=2, role="mid"),
        ]
        for (zz, rr) in [(h * 0.36, min(w, h) * 0.29), (h * 0.73, min(w, h) * 0.14)]:
            parts.append(_P("torus", p=(0, fy + 0.004, zz), r=rr, tube=rr * 0.13, rx=90, role="metal"))
            parts.append(_P("cyl", p=(0, fy + 0.002, zz), r=rr * 0.82, h=0.006, rx=90, bevel=rr * 0.12, role="dark"))
            parts.append(_P("sphere", p=(0, fy + 0.0045, zz), r=rr * 0.26, role="metal"))
        parts.append(_P("rbox", p=(0, fy + 0.004, h * 0.12), s=(w * 0.20, 0.004, h * 0.045), bevel=h * 0.02, role="dark2"))
        # 頂部提手 / 控制旋鈕
        parts.append(_P("cyl", p=(w * 0.28, 0, h + 0.002), r=w * 0.055, h=0.005, bevel=0.001, role="metal"))
        parts.append(_P("cyl", p=(-w * 0.28, 0, h + 0.002), r=w * 0.045, h=0.005, bevel=0.001, role="metal"))
        return parts

    if model == "bottle":
        r = min(w, d) * 0.5
        bh = h * 0.68
        parts = [
            _P("cyl", p=(0, 0, bh * 0.5), r=r * 0.93, h=bh, bevel=r * 0.16, seg=3, role="body"),
            _P("cone", p=(0, 0, bh + h * 0.065), r1=r * 0.93, r2=r * 0.40, h=h * 0.13, bevel=r * 0.08, seg=2, role="body"),
            _P("cyl", p=(0, 0, h * 0.872), r=r * 0.38, h=h * 0.14, bevel=r * 0.10, role="mid"),
            _P("cyl", p=(0, 0, h * 0.955), r=r * 0.46, h=h * 0.085, bevel=r * 0.12, seg=3, role="accent"),
            _P("torus", p=(0, 0, h * 0.915), r=r * 0.47, tube=r * 0.035, role="mid"),
            _P("cyl", p=(0, 0, bh * 0.55), r=r * 0.935 + 0.0008, h=bh * 0.42, bevel=0.0015, role="mid"),
        ]
        # 瓶底凹圈 + 標籤上下凸線
        parts.append(_P("torus", p=(0, 0, 0.0025), r=r * 0.76, tube=r * 0.03, role="mid"))
        parts.append(_P("torus", p=(0, 0, bh * 0.76), r=r * 0.935, tube=r * 0.018, role="light"))
        parts.append(_P("torus", p=(0, 0, bh * 0.34), r=r * 0.935, tube=r * 0.018, role="light"))
        return parts

    if model in ("cup", "mug"):
        r = min(w, d) * 0.5
        ch = h * 0.82
        parts = [
            _P("cyl", p=(0, 0, ch * 0.5), r=r * 0.94, h=ch, bevel=r * 0.13, seg=3, role="body"),
            _P("torus", p=(0, 0, ch), r=r * 0.90, tube=r * 0.075, role="light"),
            _P("cyl", p=(0, 0, ch - 0.003), r=r * 0.80, h=0.002, bevel=0.0008, role="dark2"),
            _P("cyl", p=(0, 0, ch * 0.10), r=r * 0.86, h=ch * 0.08, bevel=r * 0.05, role="mid"),
            # 杯柄：Torus 轉到 XZ 平面
            _P("torus", p=(r * 1.02, 0, ch * 0.52), r=r * 0.44, tube=r * 0.085, rx=90, role="body"),
        ]
        return parts

    if model == "can":
        r = min(w, d) * 0.5
        parts = [
            _P("cyl", p=(0, 0, h * 0.5), r=r * 0.94, h=h * 0.88, bevel=r * 0.10, seg=3, role="body"),
            _P("torus", p=(0, 0, h * 0.95), r=r * 0.90, tube=r * 0.06, role="metal"),
            _P("torus", p=(0, 0, h * 0.05), r=r * 0.90, tube=r * 0.06, role="metal"),
            _P("cyl", p=(0, 0, h * 0.946), r=r * 0.80, h=0.002, bevel=0.0005, role="dark"),
            _P("rbox", p=(r * 0.16, 0, h * 0.953), s=(r * 0.48, r * 0.20, 0.002), bevel=0.001, role="metal"),  # 拉環
            _P("cyl", p=(0, 0, h * 0.5), r=r * 0.948 + 0.0006, h=h * 0.56, bevel=0.001, role="accent"),
        ]
        return parts

    if model in ("table", "desk"):
        top_t = max(0.025, min(0.06, h * 0.055))
        leg = max(0.035, min(0.085, w * 0.055))
        ax = w * 0.5 - leg * 1.35
        ay = d * 0.5 - leg * 1.35
        parts = [
            _P("rbox", p=(0, 0, h - top_t * 0.5), s=(w, d, top_t), bevel=top_t * 0.22, seg=3, role="body"),
        ]
        # 圍板
        ah = h * 0.09
        az = h - top_t - ah * 0.5
        parts += [
            _P("rbox", p=(0, ay, az), s=(w - leg * 2.6, 0.025, ah), bevel=0.008, role="mid"),
            _P("rbox", p=(0, -ay, az), s=(w - leg * 2.6, 0.025, ah), bevel=0.008, role="mid"),
            _P("rbox", p=(ax, 0, az), s=(0.025, d - leg * 2.6, ah), bevel=0.008, role="mid"),
            _P("rbox", p=(-ax, 0, az), s=(0.025, d - leg * 2.6, ah), bevel=0.008, role="mid"),
        ]
        for sx in (-1, 1):
            for sy in (-1, 1):
                parts.append(_P("rbox", p=(sx * ax, sy * ay, (h - top_t) * 0.5),
                                s=(leg, leg, h - top_t), bevel=leg * 0.16, seg=3, role="body"))
        if model == "desk":
            # 抽屜面板 + 金屬拉手
            for i, zz in enumerate([h * 0.72, h * 0.52]):
                parts.append(_P("rbox", p=(w * 0.18, d * 0.5 - 0.055, zz), s=(w * 0.34, 0.022, h * 0.16), bevel=0.008, role="mid"))
                parts.append(_P("tube", a=(w * 0.18 - w * 0.06, d * 0.5 - 0.038, zz), b=(w * 0.18 + w * 0.06, d * 0.5 - 0.038, zz),
                                r=0.006, role="metal"))
            parts.append(_P("rbox", p=(-w * 0.18, d * 0.5 - 0.055, h * 0.62), s=(w * 0.34, 0.022, h * 0.36), bevel=0.008, role="mid"))
        return parts

    if model == "chair":
        seat_h = h * 0.48
        seat_t = max(0.035, h * 0.055)
        leg = max(0.032, w * 0.075)
        ax = w * 0.5 - leg * 1.1
        ay = d * 0.5 - leg * 1.1
        parts = [
            _P("rbox", p=(0, 0, seat_h + seat_t * 0.5), s=(w, d, seat_t), bevel=seat_t * 0.30, seg=3, role="body"),
            _P("rbox", p=(0, -d * 0.5 + 0.055, (seat_h + h) * 0.5 + seat_t * 0.3),
               s=(w * 0.88, 0.045, h - seat_h - seat_t * 0.6), bevel=0.018, seg=3, role="body"),
        ]
        for sx in (-1, 1):
            for sy in (-1, 1):
                parts.append(_P("rbox", p=(sx * ax, sy * ay, (seat_h + seat_t) * 0.5),
                                s=(leg, leg, seat_h + seat_t), bevel=leg * 0.16, seg=3, role="mid"))
            # 椅背後支柱
            parts.append(_P("rbox", p=(sx * w * 0.36, -d * 0.5 + 0.075, seat_h + (h - seat_h) * 0.52),
                            s=(leg * 0.62, 0.035, h - seat_h), bevel=leg * 0.10, role="mid"))
        if entry.get("arms", False):
            for sx in (-1, 1):
                parts.append(_P("rbox", p=(sx * (w * 0.5 + 0.025), 0.02, seat_h + h * 0.25),
                                s=(0.045, d * 0.78, 0.035), bevel=0.012, role="body"))
                parts.append(_P("rbox", p=(sx * (w * 0.5 + 0.025), -d * 0.30, seat_h + h * 0.11),
                                s=(0.032, 0.032, h * 0.22), bevel=0.010, role="mid"))
        return parts

    if model == "sofa":
        n = max(1, int(entry.get("seats", 2)))
        foot_h = h * 0.10
        arm_w = w * 0.10
        back_d = d * 0.22
        base_h = h * 0.20
        seat_h = h * 0.26
        cw = (w - 2 * arm_w) / n
        parts = [
            _P("rbox", p=(0, 0, foot_h + base_h * 0.5), s=(w, d, base_h), bevel=0.035, seg=3, role="body"),
            _P("rbox", p=(0, -d * 0.5 + back_d * 0.5, foot_h + base_h + (h - foot_h - base_h) * 0.50),
               s=(w - arm_w * 0.4, back_d, (h - foot_h - base_h) * 0.95), bevel=0.045, seg=3, role="body"),
        ]
        for sx in (-1, 1):
            parts.append(_P("rbox", p=(sx * (w * 0.5 - arm_w * 0.5), 0, foot_h + base_h + (h - foot_h - base_h) * 0.38),
                            s=(arm_w, d * 0.96, (h - foot_h - base_h) * 0.76), bevel=0.045, seg=3, role="body"))
        for i in range(n):
            x = -w * 0.5 + arm_w + cw * (i + 0.5)
            parts.append(_P("rbox", p=(x, d * 0.06, foot_h + base_h + seat_h * 0.5),
                            s=(cw * 0.94, d * 0.62, seat_h), bevel=0.035, seg=3, role="mid"))
            # 背墊
            parts.append(_P("rbox", p=(x, -d * 0.5 + back_d + d * 0.045, foot_h + base_h + seat_h + (h - foot_h - base_h - seat_h) * 0.40),
                            s=(cw * 0.86, d * 0.16, (h - foot_h - base_h - seat_h) * 0.72), bevel=0.035, seg=3, role="mid"))
        for sx in (-1, 1):
            for sy in (-1, 1):
                parts.append(_P("cyl", p=(sx * (w * 0.5 - arm_w * 0.5), sy * (d * 0.5 - 0.06), foot_h * 0.5),
                                r=foot_h * 0.34, h=foot_h, bevel=foot_h * 0.06, role="dark"))
        return parts

    if model == "lamp":
        r = min(w, d) * 0.5
        parts = [
            _P("cyl", p=(0, 0, h * 0.035), r=r * 0.62, h=h * 0.07, bevel=h * 0.015, seg=3, role="body"),
            _P("cyl", p=(0, 0, h * 0.42), r=r * 0.085, h=h * 0.74, bevel=0.002, role="metal"),
        ]
        if entry.get("shade", True):
            sr1 = r * 0.92; sr2 = r * 0.58
            parts += [
                _P("cone", p=(0, 0, h - h * 0.09), r1=sr1, r2=sr2, h=h * 0.18, bevel=r * 0.04, seg=2, role="light"),
                _P("torus", p=(0, 0, h - h * 0.09 - h * 0.09), r=sr1 * 0.98, tube=r * 0.035, role="mid"),
                _P("sphere", p=(0, 0, h - h * 0.14), r=r * 0.18, role="accent"),
            ]
        return parts

    if model == "crate":
        t = max(0.02, min(w, d, h) * 0.07)
        parts = [
            _P("rbox", p=(0, 0, h * 0.5), s=(w - t * 2, d - t * 2, h - t * 2), bevel=0.012, seg=2, role="body"),
            _P("rbox", p=(0, 0, h - t * 0.5), s=(w, d, t), bevel=0.012, seg=2, role="mid"),
        ]
        for sx in (-1, 1):
            for sy in (-1, 1):
                parts.append(_P("rbox", p=(sx * (w * 0.5 - t * 0.5), sy * (d * 0.5 - t * 0.5), h * 0.5),
                                s=(t, t, h), bevel=0.008, role="mid"))
        for sy in (-1, 1):
            parts.append(_P("rbox", p=(0, sy * (d * 0.5 + 0.002), h * 0.5), s=(w * 0.90, 0.012, t * 0.95), bevel=0.006, role="mid"))
            parts.append(_P("rbox", p=(0, sy * (d * 0.5 + 0.002), h * 0.14), s=(w * 0.90, 0.012, t * 0.95), bevel=0.006, role="mid"))
            parts.append(_P("rbox", p=(0, sy * (d * 0.5 + 0.002), h * 0.86), s=(w * 0.90, 0.012, t * 0.95), bevel=0.006, role="mid"))
        parts.append(_P("rbox", p=(0, d * 0.5 + 0.010, h * 0.66), s=(w * 0.13, 0.022, h * 0.16), bevel=0.008, role="metal"))
        return parts

    if model == "door":
        fw = w * 0.075
        parts = [
            _P("rbox", p=(-w * 0.5 + fw * 0.5, 0, h * 0.5), s=(fw, d, h), bevel=0.010, role="mid"),
            _P("rbox", p=(w * 0.5 - fw * 0.5, 0, h * 0.5), s=(fw, d, h), bevel=0.010, role="mid"),
            _P("rbox", p=(0, 0, h - fw * 0.5), s=(w, d, fw), bevel=0.010, role="mid"),
            _P("rbox", p=(0, 0, h * 0.5), s=(w - fw * 2, d * 0.62, h - fw), bevel=0.008, seg=3, role="body"),
        ]
        for zz, hh in [(h * 0.71, h * 0.34), (h * 0.29, h * 0.34)]:
            parts.append(_P("rbox", p=(0, d * 0.31 + 0.0015, zz), s=((w - fw * 2) * 0.78, 0.006, hh), bevel=0.012, seg=2, role="mid"))
        # 門把（+Y 面，靠右）
        hx = w * 0.5 - fw * 1.9
        hz = h * 0.46
        parts.append(_P("cyl", p=(hx, d * 0.31 + 0.005, hz), r=w * 0.028, h=0.012, rx=90, bevel=0.003, role="metal"))
        parts.append(_P("tube", a=(hx, d * 0.31 + 0.022, hz), b=(hx - w * 0.085, d * 0.31 + 0.022, hz), r=w * 0.012, role="metal"))
        return parts

    if model == "camera":
        parts = [
            _P("rbox", p=(0, 0, h * 0.48), s=(w, d, h * 0.78), bevel=m * 0.14, seg=3, role="body"),
            _P("rbox", p=(w * 0.30, 0, h * 0.43), s=(w * 0.22, d * 0.72, h * 0.74), bevel=m * 0.10, seg=3, role="mid"),  # 握把
            _P("rbox", p=(-w * 0.06, 0, h * 0.92), s=(w * 0.40, d * 0.62, h * 0.20), bevel=m * 0.08, role="body"),      # 觀景器
            _P("cyl", p=(w * 0.22, 0, h * 1.01), r=w * 0.055, h=0.008, bevel=0.002, role="metal"),                      # 快門
            _P("cyl", p=(-w * 0.22, 0, h * 0.99), r=w * 0.06, h=0.010, bevel=0.002, role="metal"),                      # 轉盤
            _P("rbox", p=(-w * 0.26, d * 0.32, h * 0.76), s=(w * 0.22, 0.006, h * 0.09), bevel=0.004, role="light"),  # 閃光燈
        ]
        # 鏡頭（朝 +Y）
        lr = min(w, h) * 0.30
        ly = d * 0.5
        parts += [
            _P("cyl", p=(0, ly + 0.020, h * 0.46), r=lr, h=0.040, rx=90, bevel=lr * 0.10, seg=3, role="metal"),
            _P("torus", p=(0, ly + 0.040, h * 0.46), r=lr * 0.90, tube=lr * 0.075, rx=90, role="mid"),
            _P("cyl", p=(0, ly + 0.041, h * 0.46), r=lr * 0.72, h=0.004, rx=90, bevel=lr * 0.05, role="dark2"),
            _P("cyl", p=(0, ly + 0.044, h * 0.46), r=lr * 0.45, h=0.003, rx=90, bevel=lr * 0.05, role="dark"),
        ]
        return parts

    raise RuntimeError("未知 model：%s（可用：%s）" % (model, "、".join(MODEL_NAMES)))


def _create_part_obj(root, name, part, default_color, palette):
    shape = str(part.get("shape") or part.get("t") or "rbox").lower()
    p = part.get("p") or [0.0, 0.0, 0.0]
    px, py, pz = float(p[0]), float(p[1]), float(p[2])
    rot = part.get("rot") or [0.0, 0.0, 0.0]
    rx = float(part.get("rx", rot[0])); ry = float(part.get("ry", rot[1])); rz = float(part.get("rz", rot[2]))
    c = part.get("c") or part.get("color")
    if not c:
        role = str(part.get("role") or "body")
        c = palette.get(role, palette.get("body", default_color))
    if shape in ("box", "rbox", "roundbox", "roundedbox"):
        s = part.get("s") or part.get("size") or [0.1, 0.1, 0.1]
        s = [float(s[0]), float(s[1]), float(s[2])]
        if shape == "box" and not part.get("bevel"):
            obj = add_box(name, s, (px, py, pz), rz, c, rx, ry)
        else:
            bevel = part.get("bevel")
            if bevel is None:
                bevel = min(s) * 0.10
            obj = add_rounded_box(name, s, (px, py, pz), rz, c, rx, ry, bevel=float(bevel), seg=int(part.get("seg", 2)))
    elif shape in ("cyl", "cylinder"):
        obj = add_rounded_cyl(name, float(part.get("r", 0.05)), float(part.get("h", 0.1)), (px, py, pz),
                              rz, c, rx, ry, verts=int(part.get("verts", 32)), bevel=float(part.get("bevel", 0.003)),
                              seg=int(part.get("seg", 2)))
    elif shape in ("cone", "frustum"):
        obj = add_cone(name, float(part.get("r1", 0.1)), float(part.get("r2", 0.02)), float(part.get("h", 0.1)),
                       (px, py, pz), rz, c, rx, ry, verts=int(part.get("verts", 32)),
                       bevel=float(part.get("bevel", 0.0)), seg=int(part.get("seg", 2)))
    elif shape in ("sphere", "sph"):
        if part.get("radii"):
            rr = part.get("radii")
            obj = add_ellipsoid(name, (float(rr[0]), float(rr[1]), float(rr[2])), (px, py, pz), c, (rx, ry, rz))
        else:
            obj = add_sphere(name, float(part.get("r", 0.05)), (px, py, pz), c, segments=int(part.get("segments", 20)),
                             rings=int(part.get("rings", 12)))
            obj.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))
    elif shape == "torus":
        obj = add_torus(name, float(part.get("r", 0.1)), float(part.get("tube", max(0.002, float(part.get("r", 0.1)) * 0.12))),
                        (px, py, pz), rz, c, rx, ry, major_seg=int(part.get("segments", 32)),
                        minor_seg=int(part.get("rings", 10)), scale=part.get("scale") or (1, 1, 1))
    elif shape == "tube":
        a = part.get("a"); b = part.get("b")
        if not a or not b:
            raise RuntimeError("tube part 需要 a:[x,y,z] 與 b:[x,y,z]")
        obj = add_tube(name, a, b, float(part.get("r", 0.01)), c, verts=int(part.get("verts", 16)))
    else:
        raise RuntimeError("未知 part shape：%s（可用 box/rbox/cyl/cone/sphere/torus/tube）" % shape)
    obj.name = name
    if root is not None:
        obj.parent = root
        obj.matrix_parent_inverse = root.matrix_world.inverted()
    return obj


def build_assembly(root, entry, model_name, default_color):
    """把 model 預設 parts + entry.parts 自訂 parts 建成 root 下的精細組合，回傳總高度。"""
    palette = _model_palette(default_color)
    parts = []
    if model_name:
        parts.extend(_model_parts(model_name, entry))
    extra = entry.get("parts")
    if isinstance(extra, list):
        parts.extend([p for p in extra if isinstance(p, dict)])
    if not parts:
        raise RuntimeError("model／parts 沒有任何可建 geometry")
    created = []
    for i, part in enumerate(parts):
        nm = "PART_%s_%02d_%s" % (root.name, i, str(part.get("id") or part.get("shape") or "p"))
        obj = _create_part_obj(root, nm, part, default_color, palette)
        created.append(obj)
    from mathutils import Vector
    bpy.context.view_layer.update()
    zmin = 1e9; zmax = -1e9
    for obj in created:
        try:
            mw = obj.matrix_world
            for corner in obj.bound_box:
                v = mw @ Vector(corner)
                zmin = min(zmin, v.z); zmax = max(zmax, v.z)
        except Exception:
            continue
    if zmin > zmax:
        zmin, zmax = 0.0, 0.1
    cz = (zmin + zmax) * 0.5
    for obj in created:
        obj.location.z -= cz
    bpy.context.view_layer.update()
    return max(0.001, zmax - zmin), parts


def assembly_height(entry, model_name):
    """量 model（+ parts）的總高度，給 sets 自動落地用；不建立 scene 物件。"""
    w, d, h = _model_dims(model_name or "", entry) if model_name else (0.1, 0.1, 0.1)
    parts = _model_parts(model_name, entry) if model_name else []
    extra = entry.get("parts")
    if isinstance(extra, list):
        parts = parts + [p for p in extra if isinstance(p, dict)]
    if not parts:
        return h
    if model_name and not extra:
        # 預設模型 bbox 由 parts 決定（例如 charger 含插腳、laptop 打開後高度）
        return h if model_name in ("laptop",) else _estimate_parts_height(parts, h)
    return _estimate_parts_height(parts, h)


def _estimate_parts_height(parts, fallback):
    lo = 1e9; hi = -1e9
    for part in parts:
        p = part.get("p") or [0, 0, 0]
        z = float(p[2]) if len(p) > 2 else 0.0
        shape = str(part.get("shape") or "rbox").lower()
        s = part.get("s") or part.get("size") or [0.1, 0.1, 0.1]
        if shape in ("box", "rbox", "roundbox", "roundedbox"):
            ext = float(s[2]) * 0.5
        elif shape in ("cyl", "cone"):
            ext = float(part.get("h", 0.1)) * 0.5
        elif shape in ("sphere", "sph"):
            rr = part.get("radii")
            ext = float(rr[2]) if rr else float(part.get("r", 0.05))
        elif shape == "torus":
            ext = float(part.get("tube", 0.01)) + (float(part.get("r", 0.1)) if abs(float(part.get("rx", 0.0))) > 45 else 0.0)
        elif shape == "tube":
            a = part.get("a") or [0, 0, 0]; b = part.get("b") or [0, 0, 0]
            r = float(part.get("r", 0.01))
            lo = min(lo, float(a[2]) - r, float(b[2]) - r); hi = max(hi, float(a[2]) + r, float(b[2]) + r)
            continue
        else:
            ext = 0.1
        lo = min(lo, z - ext); hi = max(hi, z + ext)
    if lo > hi:
        return fallback
    return max(0.001, hi - lo)


def make_model_root(name, entry, model_name, default_color, loc=(0, 0, 0), rz=0.0):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    root.empty_display_size = 0.12
    height, _parts = build_assembly(root, entry, model_name, default_color)
    root.location = (float(loc[0]), float(loc[1]), float(loc[2]))
    root.rotation_euler = (0.0, 0.0, math.radians(float(rz)))
    root["wb_model_height"] = height
    return root, height


# ---------------------------------------------------------------- set (静态布景)
def build_set(set_def):
    items = set_def.get("items") or []
    objs = []
    for idx, item in enumerate(items):
        t = str(item.get("t", "box")).lower()
        name = "SET_%s_%02d" % (item.get("id", item.get("model") or t), idx)
        color = item.get("c") or item.get("color")
        rz = float(item.get("rz", 0.0))
        p = item.get("p") or [0, 0, 0]
        model_name = item.get("model")
        if (not model_name) and t == "model":
            model_name = item.get("preset") or "crate"
        if model_name or isinstance(item.get("parts"), list):
            mn = str(model_name) if model_name else ""
            root, hgt = make_model_root(name, item, mn, color or (0.62, 0.62, 0.64), loc=(p[0], p[1], 0.0), rz=rz)
            z = float(p[2]) if len(p) > 2 and p[2] is not None else hgt * 0.5
            root.location = (float(p[0]), float(p[1]), z)
            root.rotation_euler = (math.radians(float(item.get("rx", 0.0))), math.radians(float(item.get("ry", 0.0))), math.radians(rz))
            objs.append(root)
            continue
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


# ---------------------------------------------------------------- mannequin v2（3D 雕塑人台：男／女體型＋可動關節＋手指腳趾＋姿勢庫）
# 2026-12-28 用戶定：白模人物用 3D 灰白雕塑人台（參考 AI Pose Gallery 的帶關節球素體），需男／女體型。
# 座標：角色面向 +Y、+X 為角色右側、+Z 向上；所有關節 local rotation 以「度」計，0＝手臂/腿垂直向下。
# 關節：pelvis, spine, chest, neck, head, shoulder_R/L, elbow_R/L, wrist_R/L, hip_R/L, knee_R/L, ankle_R/L
# 手：hand_R / hand_L = relaxed|open|fist|point|grip|pinch|palmUp（手指彎曲度）
JOINT_NAMES = ("pelvis", "spine", "chest", "neck", "head",
               "shoulder_R", "shoulder_L", "elbow_R", "elbow_L", "wrist_R", "wrist_L",
               "hip_R", "hip_L", "knee_R", "knee_L", "ankle_R", "ankle_L")
JOINT_ALIASES = {
    "hips": "pelvis", "upper_arm_R": "shoulder_R", "upper_arm_L": "shoulder_L",
    "forearm_R": "elbow_R", "forearm_L": "elbow_L", "thigh_R": "hip_R", "thigh_L": "hip_L",
    "shin_R": "knee_R", "shin_L": "knee_L", "foot_R": "ankle_R", "foot_L": "ankle_L",
}
HAND_SHAPES = {
    "relaxed": (18, 22, 25, 28), "open": (0, 0, 0, 0), "fist": (86, 88, 88, 88),
    "grip": (55, 58, 60, 62), "point": (0, 86, 88, 88), "pinch": (42, 55, 65, 70),
    "palmup": (10, 12, 14, 16),
}


def _base_pose():
    return {
        "pelvis": [0.0, 0.0, 0.0], "spine": [-2.0, 0.0, 0.0], "chest": [0.0, 0.0, 0.0],
        "neck": [0.0, 0.0, 0.0], "head": [0.0, 0.0, 0.0],
        "shoulder_R": [6.0, -7.0, 0.0], "shoulder_L": [6.0, 7.0, 0.0],
        "elbow_R": [10.0, 0.0, 0.0], "elbow_L": [10.0, 0.0, 0.0],
        "wrist_R": [0.0, 0.0, 0.0], "wrist_L": [0.0, 0.0, 0.0],
        "hip_R": [0.0, -2.0, 0.0], "hip_L": [0.0, 2.0, 0.0],
        "knee_R": [0.0, 0.0, 0.0], "knee_L": [0.0, 0.0, 0.0],
        "ankle_R": [0.0, 0.0, 0.0], "ankle_L": [0.0, 0.0, 0.0],
        "pelvisPos": [0.0, 0.0, 0.0], "hand_R": "relaxed", "hand_L": "relaxed",
        "ik": {},
    }


def _mkpose(**kw):
    p = _base_pose()
    for k, v in kw.items():
        p[k] = v
    return p


def _build_pose_library():
    lib = {}
    lib["stand"] = _base_pose()
    lib["relaxed"] = copy.deepcopy(lib["stand"])
    lib["idle"] = copy.deepcopy(lib["stand"])
    # 叉腰：手掌 IK 放髖側（root-local h 單位），肘向外後
    lib["hands_hips"] = _mkpose(
        ik={"hand_R": {"target": [0.128, 0.005, 0.615], "pole": [1.0, -0.7, 0.15],
                       "handDir": [0, 0, -1], "palm": [-1, 0, 0]},
            "hand_L": {"target": [-0.128, 0.005, 0.615], "pole": [-1.0, -0.7, 0.15],
                       "handDir": [0, 0, -1], "palm": [1, 0, 0]}},
        shoulder_R=[5, -25, 0], shoulder_L=[5, 25, 0], elbow_R=[55, 0, 0], elbow_L=[55, 0, 0],
        hand_R="relaxed", hand_L="relaxed")
    lib["akimbo"] = copy.deepcopy(lib["hands_hips"])
    # 坐：骨盆下降、髖屈 82°、膝屈 -82°、腳掌貼地、手放大腿
    lib["sit"] = _mkpose(
        pelvisPos=[0.0, -0.02, -0.255], spine=[-3, 0, 0],
        hip_R=[82, -5, 0], hip_L=[82, 5, 0], knee_R=[-82, 0, 0], knee_L=[-82, 0, 0],
        ankle_R=[0, 0, 0], ankle_L=[0, 0, 0],
        shoulder_R=[18, -10, 0], shoulder_L=[18, 10, 0], elbow_R=[58, 0, 0], elbow_L=[58, 0, 0],
        ik={"hand_R": {"target": [0.085, 0.100, 0.315], "pole": [0.8, -0.6, 0.1],
                       "handDir": [0, 0.75, -0.66], "palm": [0, -0.3, -0.95]},
            "hand_L": {"target": [-0.085, 0.100, 0.315], "pole": [-0.8, -0.6, 0.1],
                       "handDir": [0, 0.75, -0.66], "palm": [0, -0.3, -0.95]}})
    lib["sit_chair"] = copy.deepcopy(lib["sit"])
    # 蹲：骨盆下降 0.25h、髖 65°、膝 -115°、踝 +50°
    lib["crouch"] = _mkpose(
        pelvisPos=[0.0, 0.02, -0.25], spine=[-14, 0, 0], chest=[-4, 0, 0],
        hip_R=[65, -10, 0], hip_L=[65, 10, 0], knee_R=[-115, 0, 0], knee_L=[-115, 0, 0],
        ankle_R=[50, 0, 0], ankle_L=[50, 0, 0],
        shoulder_R=[35, -10, 0], shoulder_L=[35, 10, 0], elbow_R=[38, 0, 0], elbow_L=[38, 0, 0])
    lib["squat"] = copy.deepcopy(lib["crouch"])
    # 單膝跪（左膝跪地、右腳踏前）
    lib["kneel"] = _mkpose(
        pelvisPos=[0.0, -0.01, -0.20], spine=[-3, 0, 0],
        hip_L=[10, 4, 0], knee_L=[-95, 0, 0], ankle_L=[25, 0, 0],
        hip_R=[80, -5, 0], knee_R=[-85, 0, 0], ankle_R=[5, 0, 0],
        shoulder_R=[6, -9, 0], shoulder_L=[6, 9, 0], elbow_R=[12, 0, 0], elbow_L=[12, 0, 0])
    lib["kneel_right"] = copy.deepcopy(lib["kneel"])
    # 仰躺／俯躺：pelvis 旋轉 ±90°，整個人以髖為中心放平到地板（頭 -Y／腳 +Y）
    lib["lie"] = _mkpose(
        pelvis=[90, 0, 0], pelvisPos=[0.0, 0.0, -0.425], spine=[0, 0, 0],
        shoulder_R=[5, -8, 0], shoulder_L=[5, 8, 0], elbow_R=[8, 0, 0], elbow_L=[8, 0, 0],
        hip_R=[0, -2, 0], hip_L=[0, 2, 0], knee_R=[0, 0, 0], knee_L=[0, 0, 0])
    lib["lie_supine"] = copy.deepcopy(lib["lie"])
    lib["lie_prone"] = _mkpose(
        pelvis=[-90, 0, 0], pelvisPos=[0.0, 0.0, -0.425], spine=[0, 0, 0],
        shoulder_R=[5, -8, 0], shoulder_L=[5, 8, 0], elbow_R=[8, 0, 0], elbow_L=[8, 0, 0],
        hip_R=[0, -2, 0], hip_L=[0, 2, 0], knee_R=[0, 0, 0], knee_L=[0, 0, 0])
    # 彎腰
    lib["bow"] = _mkpose(
        pelvisPos=[0.0, -0.02, 0.0], spine=[-38, 0, 0], chest=[-12, 0, 0], neck=[10, 0, 0],
        shoulder_R=[8, -8, 0], shoulder_L=[8, 8, 0], elbow_R=[15, 0, 0], elbow_L=[15, 0, 0])
    # 前指（右手）、左指
    lib["point_right"] = _mkpose(
        shoulder_R=[84, -6, 0], elbow_R=[6, 0, 0], wrist_R=[0, 0, 0], hand_R="point",
        shoulder_L=[5, 8, 0], elbow_L=[12, 0, 0], chest=[0, -4, 0], spine=[-3, 0, 0])
    lib["point_left"] = _mkpose(
        shoulder_L=[84, 6, 0], elbow_L=[6, 0, 0], hand_L="point",
        shoulder_R=[5, -8, 0], elbow_R=[12, 0, 0], chest=[0, 4, 0])
    lib["point"] = copy.deepcopy(lib["point_right"])
    # 伸手／拿／推／拉／拋
    lib["reach"] = _mkpose(
        shoulder_R=[82, -8, 0], elbow_R=[12, 0, 0], hand_R="open",
        shoulder_L=[8, 8, 0], elbow_L=[20, 0, 0], spine=[-8, 0, 0])
    lib["grab"] = _mkpose(
        shoulder_R=[76, -8, 0], elbow_R=[28, 0, 0], hand_R="grip",
        shoulder_L=[8, 8, 0], elbow_L=[20, 0, 0], spine=[-10, 0, 0])
    lib["push"] = _mkpose(
        spine=[-10, 0, 0], chest=[-4, 0, 0],
        shoulder_R=[78, -10, 0], shoulder_L=[78, 10, 0], elbow_R=[18, 0, 0], elbow_L=[18, 0, 0],
        hand_R="open", hand_L="open")
    lib["pull"] = _mkpose(
        spine=[8, 0, 0], shoulder_R=[45, -16, 0], shoulder_L=[45, 16, 0],
        elbow_R=[95, 0, 0], elbow_L=[95, 0, 0], hand_R="grip", hand_L="grip")
    lib["throw"] = _mkpose(
        spine=[10, 0, 0], chest=[0, -8, 0],
        shoulder_R=[150, -18, 0], elbow_R=[25, 0, 0], hand_R="grip",
        shoulder_L=[55, 12, 0], elbow_L=[25, 0, 0])
    # 揮手／舉手
    lib["wave"] = _mkpose(
        shoulder_R=[0, -140, 0], elbow_R=[0, -25, 0], wrist_R=[0, 0, 0],
        shoulder_L=[6, 8, 0], elbow_L=[15, 0, 0], hand_R="open")
    lib["raise_hand"] = _mkpose(
        shoulder_R=[0, -165, 0], elbow_R=[0, 0, 0], hand_R="open",
        shoulder_L=[6, 8, 0], elbow_L=[15, 0, 0])
    # 防守／跌
    lib["guard"] = _mkpose(
        spine=[-8, 0, 0], shoulder_R=[48, -14, 0], shoulder_L=[48, 14, 0],
        elbow_R=[100, 0, 0], elbow_L=[100, 0, 0], hand_R="fist", hand_L="fist",
        hip_R=[15, -8, 0], hip_L=[15, 8, 0], knee_R=[-28, 0, 0], knee_L=[-28, 0, 0],
        pelvisPos=[0, 0.02, -0.06])
    lib["fall"] = _mkpose(
        pelvis=[-30, 0, 0], pelvisPos=[0, 0.08, -0.17], spine=[-10, 0, 0],
        shoulder_R=[110, -45, 0], shoulder_L=[110, 45, 0], elbow_R=[35, 0, 0], elbow_L=[35, 0, 0],
        hip_R=[45, -12, 0], hip_L=[25, 12, 0], knee_R=[-65, 0, 0], knee_L=[-45, 0, 0],
        hand_R="open", hand_L="open")
    return lib


POSE_LIB = _build_pose_library()

# Pose preset 目錄（2027-01-02：參考 WaveSpeed Pose Gallery「每個 pose 帶 name＋英文描述」做法；`--list-poses` 可輸出供 prompt／分鏡引用）
# 只係名稱＋英文提示詞描述（唔影響原有 pose 幾何）；(category, description)
POSE_DESCRIPTIONS = {
    "stand": ("standing", "The figure stands upright in a relaxed neutral stance, feet hip-width apart, arms hanging loosely at the sides."),
    "relaxed": ("standing", "Same as stand: relaxed upright standing figure, arms loose at the sides."),
    "idle": ("standing", "Same as stand: neutral idle standing pose with a calm posture."),
    "hands_hips": ("standing", "The figure stands with both hands on the hips, elbows pushed out to the sides, feet apart."),
    "akimbo": ("standing", "Same as hands_hips: standing with arms akimbo, hands on hips, elbows out."),
    "sit": ("sitting", "The figure sits on a seat with hips lowered, knees bent about ninety degrees, feet flat on the floor, hands resting on the thighs."),
    "sit_chair": ("sitting-chair", "Same as sit: seated on a chair, thighs horizontal, feet flat, hands on thighs."),
    "crouch": ("crouching", "The figure crouches down low with knees deeply bent, torso leaning forward, arms forward for balance."),
    "squat": ("crouching", "Same as crouch: deep squat, knees bent, torso upright-leaning, arms resting forward."),
    "kneel": ("kneeling", "The figure kneels on one knee, the other foot planted in front, torso upright, arms relaxed."),
    "kneel_right": ("kneeling", "Same as kneel: one-knee kneeling pose, front foot planted."),
    "lie": ("lying", "The figure lies flat on the floor on its back, body straight, arms alongside the body."),
    "lie_supine": ("lying", "Same as lie: lying flat on the back, body extended, arms at the sides."),
    "lie_prone": ("lying", "The figure lies flat on the floor face down, body straight, arms alongside."),
    "bow": ("standing", "The figure bends forward at the waist in a bow, head lowered, arms hanging down."),
    "point_right": ("gesture", "The figure points forward with the right arm extended at shoulder height, index finger out, other arm relaxed."),
    "point_left": ("gesture", "The figure points forward with the left arm extended at shoulder height, index finger out."),
    "point": ("gesture", "Same as point_right: pointing forward with the right arm and index finger."),
    "reach": ("gesture", "The figure reaches forward with the right arm extended, open hand, leaning slightly in."),
    "grab": ("gesture", "The figure reaches forward with the right hand in a gripping shape, as if grabbing an object, leaning in."),
    "push": ("gesture", "The figure pushes forward with both arms extended, palms open, torso leaning in."),
    "pull": ("gesture", "The figure pulls toward itself with both arms bent and hands gripping, torso leaning back."),
    "throw": ("gesture", "The figure winds up and throws with the right arm raised high behind, gripping, the left arm forward."),
    "wave": ("gesture", "The figure waves with the right arm raised high, elbow bent, open palm facing out."),
    "raise_hand": ("gesture", "The figure raises the right arm straight up overhead with an open hand."),
    "guard": ("action", "The figure stands in a fighting guard, knees slightly bent, both fists raised in front of the chest."),
    "fall": ("action", "The figure falls backward off balance, torso tilted back, arms flung up and outward, knees bent."),
}


def _norm_joint_name(key):
    return JOINT_ALIASES.get(key, key)


def _merge_pose(dst, src):
    if not isinstance(src, dict):
        return dst
    for k, v in src.items():
        kk = _norm_joint_name(k)
        if kk in JOINT_NAMES:
            dst[kk] = [float(v[0]), float(v[1]), float(v[2])]
        elif kk == "pelvisPos":
            dst["pelvisPos"] = [float(v[0]), float(v[1]), float(v[2])]
        elif kk in ("hand_R", "hand_L"):
            dst[kk] = str(v).lower()
        elif kk == "ik" and isinstance(v, dict):
            dst["ik"] = copy.deepcopy(v)
        elif kk == "overrides" and isinstance(v, dict):
            _merge_pose(dst, v)
    return dst


def _resolve_pose(raw):
    """把 entry.pose（預設名字串／{preset,overrides,armRaise}/直接關節覆蓋）解析成完整姿勢。"""
    p = copy.deepcopy(POSE_LIB["stand"])
    if isinstance(raw, str) and raw.strip():
        name = raw.strip().lower()
        if name in POSE_LIB:
            p = copy.deepcopy(POSE_LIB[name])
        else:
            raise RuntimeError("未知 pose 預設：%s（可用：%s）" % (raw, "、".join(sorted(POSE_LIB.keys()))))
    elif isinstance(raw, dict):
        if "preset" in raw and raw.get("preset"):
            name = str(raw["preset"]).strip().lower()
            if name not in POSE_LIB:
                raise RuntimeError("未知 pose.preset：%s" % raw["preset"])
            p = copy.deepcopy(POSE_LIB[name])
            _merge_pose(p, raw.get("overrides") or {})
            _merge_pose(p, {k: v for k, v in raw.items() if k not in ("preset", "overrides")})
        elif "armRaise" in raw:
            # 舊 spec 相容：雙臂前抬角度（度）
            ar = float(raw.get("armRaise", 0.0))
            p["shoulder_R"][0] = ar
            p["shoulder_L"][0] = ar
            _merge_pose(p, {k: v for k, v in raw.items() if k != "armRaise"})
        else:
            _merge_pose(p, {k: v for k, v in raw.items() if k != "armRaise"})
    return p


def _apply_actions(joints, pelvis_pos, hands, actions, frame, frames):
    """程序化疊加動作：walk / run / wave / nod / shake_head / breathe / idle。"""
    for act in (actions or []):
        if not isinstance(act, dict):
            continue
        name = str(act.get("name") or act.get("type") or "").lower()
        f0 = float(act.get("f0", 1)); f1 = float(act.get("f1", frames))
        if frame < f0 or frame > f1 or not name:
            continue
        amp = float(act.get("amp", 1.0))
        cyc = max(2.0, float(act.get("cycleFrames", 24)))
        ph = 2.0 * math.pi * ((frame - f0) / cyc)
        s, c2 = math.sin(ph), math.cos(2.0 * ph)
        if name in ("walk", "run"):
            scale = 1.0 if name == "walk" else 1.55
            a = amp * scale
            joints["hip_R"][0] += 28.0 * a * s
            joints["hip_L"][0] -= 28.0 * a * s
            joints["knee_R"][0] -= 10.0 * a + 28.0 * a * max(0.0, math.sin(ph + 0.7))
            joints["knee_L"][0] -= 10.0 * a + 28.0 * a * max(0.0, math.sin(ph + math.pi + 0.7))
            joints["ankle_R"][0] += 8.0 * a * math.sin(ph + 1.2)
            joints["ankle_L"][0] -= 8.0 * a * math.sin(ph + 1.2)
            joints["shoulder_R"][0] -= 24.0 * a * s
            joints["shoulder_L"][0] += 24.0 * a * s
            joints["elbow_R"][0] += 12.0 * a + 10.0 * a * max(0.0, -s)
            joints["elbow_L"][0] += 12.0 * a + 10.0 * a * max(0.0, s)
            pelvis_pos[2] += (0.010 if name == "walk" else 0.022) * a * c2
            if name == "run":
                joints["spine"][0] -= 10.0 * a
        elif name == "wave":
            side = str(act.get("arm", "R")).upper()
            jn = "shoulder_" + ("R" if side == "R" else "L")
            sign = -1.0 if side == "R" else 1.0
            joints[jn][1] += sign * 16.0 * amp * math.sin(ph)
            en = "elbow_" + ("R" if side == "R" else "L")
            joints[en][1] += sign * 12.0 * amp * math.sin(ph + 0.6)
        elif name == "nod":
            joints["head"][0] += 9.0 * amp * math.sin(ph)
        elif name == "shake_head":
            joints["head"][2] += 13.0 * amp * math.sin(ph)
        elif name == "breathe":
            joints["chest"][0] += 1.5 * amp * math.sin(ph)
            pelvis_pos[2] += 0.002 * amp * math.sin(ph)
        elif name == "idle":
            joints["spine"][2] += 2.0 * amp * math.sin(ph)
            joints["shoulder_R"][0] += 1.5 * amp * math.sin(ph + 0.4)
            joints["shoulder_L"][0] -= 1.5 * amp * math.sin(ph + 0.4)


def _solve_two_bone(P, T, pole, L1, L2):
    from mathutils import Vector
    P = Vector(P); T = Vector(T); pole = Vector(pole)
    delta = T - P
    d = delta.length
    if d < 1e-6:
        delta = Vector((0.0, 0.0, -1.0)); d = 1.0
    maxd = max(1e-5, (L1 + L2) * 0.998)
    mind = max(1e-5, abs(L1 - L2) * 1.002)
    if d > maxd:
        T = P + delta.normalized() * maxd
        delta = T - P; d = maxd
    elif d < mind:
        T = P + delta.normalized() * mind
        delta = T - P; d = mind
    u = delta / d
    a = (L1 * L1 - L2 * L2 + d * d) / (2.0 * d)
    h2 = math.sqrt(max(0.0, L1 * L1 - a * a))
    C = P + u * a
    v = pole - u * pole.dot(u)
    if v.length < 1e-5:
        v = Vector((0.0, 0.0, 1.0)) - u * u.z
        if v.length < 1e-5:
            v = Vector((1.0, 0.0, 0.0)) - u * u.x
    v.normalize()
    E = C + v * h2
    return E, T


def _orient_two_bone(upper, lower, P, E, T):
    from mathutils import Matrix, Vector
    P = Vector(P); E = Vector(E); T = Vector(T)
    dir1 = (E - P).normalized()
    dir2 = (T - E).normalized()
    X = dir1.cross(dir2)
    if X.length < 1e-5:
        X = dir1.cross(Vector((0.0, 0.0, 1.0)))
        if X.length < 1e-5:
            X = dir1.cross(Vector((1.0, 0.0, 0.0)))
    X.normalize()
    Z = -dir1
    Y = Z.cross(X).normalized()
    X = Y.cross(Z).normalized()  # 右手系
    R = Matrix(((X.x, Y.x, Z.x), (X.y, Y.y, Z.y), (X.z, Y.z, Z.z)))
    rq = R.to_quaternion()
    parent = upper.parent
    if parent is not None:
        pq = parent.matrix_world.to_3x3().normalized().to_quaternion()
    else:
        pq = rq
    q_local = pq.inverted() @ rq
    upper.rotation_mode = "XYZ"
    upper.rotation_euler = q_local.to_euler("XYZ")
    dir2_local = rq.inverted() @ dir2
    theta = math.atan2(dir2_local.y, -dir2_local.z)
    lower.rotation_mode = "XYZ"
    lower.rotation_euler = (theta, 0.0, 0.0)


def _profile(build):
    """男／女／中性體型比例（相對身高 h）。"""
    b = str(build or "neutral").lower()
    if b in ("female", "f", "woman", "女", "女性"):
        return {"build": "female", "shoulder_x": 0.134, "hip_x": 0.066, "pelvis_rx": 0.110, "pelvis_ry": 0.096,
                "waist_rx": 0.070, "waist_ry": 0.074, "chest_rx": 0.092, "chest_ry": 0.093,
                "clav_rx": 0.128, "hip_sphere": 0.050, "limb": 0.92, "bust": True,
                "arm_upper_r": 0.033, "arm_fore_r": 0.028, "thigh_r": 0.050, "shin_r": 0.036}
    if b in ("male", "m", "man", "男", "男性"):
        return {"build": "male", "shoulder_x": 0.166, "hip_x": 0.060, "pelvis_rx": 0.097, "pelvis_ry": 0.094,
                "waist_rx": 0.084, "waist_ry": 0.080, "chest_rx": 0.113, "chest_ry": 0.099,
                "clav_rx": 0.155, "hip_sphere": 0.050, "limb": 1.06, "bust": False,
                "arm_upper_r": 0.038, "arm_fore_r": 0.032, "thigh_r": 0.054, "shin_r": 0.040}
    return {"build": "neutral", "shoulder_x": 0.150, "hip_x": 0.063, "pelvis_rx": 0.103, "pelvis_ry": 0.095,
            "waist_rx": 0.077, "waist_ry": 0.077, "chest_rx": 0.102, "chest_ry": 0.096,
            "clav_rx": 0.142, "hip_sphere": 0.050, "limb": 1.0, "bust": False,
            "arm_upper_r": 0.036, "arm_fore_r": 0.030, "thigh_r": 0.052, "shin_r": 0.038}


def _hand_shape_curls(shape):
    s = str(shape or "relaxed").lower()
    return HAND_SHAPES.get(s, HAND_SHAPES["relaxed"])


def build_mannequin(entry, defaults, frames):
    cid = str(entry.get("char") or entry.get("id") or "C")
    H = float(entry.get("h", 1.70))
    color = to_color(entry.get("c") or entry.get("color") or (0.78, 0.78, 0.80))
    prof = _profile(entry.get("build") or entry.get("gender") or "neutral")
    # shade: soft（預設；2027-01-02 WaveSpeed 3D 質感對齊：關節球色差更細、頭十字線更幼）／classic（舊觀感）
    shade = str(ARGS.get("shade") or defaults.get("shade") or entry.get("shade") or "soft").lower()
    if shade not in ("soft", "classic"):
        shade = "soft"
    soft = (shade == "soft")
    joint_col = tuple(max(0.0, min(1.0, c * (0.90 if soft else 0.82))) for c in color)
    line_col = tuple(max(0.0, min(1.0, c * (0.52 if soft else 0.38))) for c in color)

    # ---- 骨架 Empty 層級（所有 local offset 以 h 為單位）
    root = add_empty("FIG_%s_ROOT" % cid, None, (0, 0, 0), display=0.2)
    pelvis = add_empty("FIG_%s_pelvis" % cid, root, (0, 0, 0.535 * H))
    spine = add_empty("FIG_%s_spine" % cid, pelvis, (0, 0, 0.075 * H))
    chest = add_empty("FIG_%s_chest" % cid, spine, (0, 0, 0.090 * H))
    neck = add_empty("FIG_%s_neck" % cid, chest, (0, 0, 0.115 * H))
    head = add_empty("FIG_%s_head" % cid, neck, (0, 0, 0.050 * H))
    J = {"pelvis": pelvis, "spine": spine, "chest": chest, "neck": neck, "head": head}

    upper_len = 0.165 * H; fore_len = 0.155 * H
    thigh_len = 0.235 * H; shin_len = 0.235 * H
    sx = prof["shoulder_x"] * H; hx = prof["hip_x"] * H
    for side, sign in (("R", 1.0), ("L", -1.0)):
        sh = add_empty("FIG_%s_shoulder_%s" % (cid, side), chest, (sign * sx, 0, 0.080 * H))
        el = add_empty("FIG_%s_elbow_%s" % (cid, side), sh, (0, 0, -upper_len))
        wr = add_empty("FIG_%s_wrist_%s" % (cid, side), el, (0, 0, -fore_len))
        J["shoulder_" + side] = sh; J["elbow_" + side] = el; J["wrist_" + side] = wr
        hi = add_empty("FIG_%s_hip_%s" % (cid, side), pelvis, (sign * hx, 0, 0))
        kn = add_empty("FIG_%s_knee_%s" % (cid, side), hi, (0, 0, -thigh_len))
        an = add_empty("FIG_%s_ankle_%s" % (cid, side), kn, (0, 0, -shin_len))
        J["hip_" + side] = hi; J["knee_" + side] = kn; J["ankle_" + side] = an

    def ell(name, parent, loc, radii, col=None, rot=(0, 0, 0), seg=20, rings=12):
        o = add_ellipsoid("FIG_%s_%s" % (cid, name), radii, (0, 0, 0), col or color, rot=rot, segments=seg, rings=rings)
        return parent_local(o, parent, loc, rot)

    # ---- 軀幹（雕塑感分段：盆骨／腰腹／胸廓／肩帶／頸／頭）
    ell("pelvisMesh", pelvis, (0, 0, -0.004 * H), (prof["pelvis_rx"] * H, prof["pelvis_ry"] * H, 0.088 * H))
    ell("abdomen", spine, (0, 0, 0.024 * H), (prof["waist_rx"] * H, prof["waist_ry"] * H, 0.082 * H))
    ell("chest", chest, (0, 0, 0.048 * H), (prof["chest_rx"] * H, prof["chest_ry"] * H, 0.090 * H))
    ell("clavicle", chest, (0, 0, 0.077 * H), (prof["clav_rx"] * H, 0.062 * H, 0.034 * H))
    ell("neckMesh", neck, (0, 0, 0.028 * H), (0.030 * H, 0.032 * H, 0.048 * H))
    head_center = (0, 0, 0.050 * H)
    ell("headMesh", head, head_center, (0.073 * H, 0.083 * H, 0.095 * H), seg=24, rings=16)
    # 頭部十字參考線（稍微突出頭皮，唔離地浮線）+ 鼻楔朝向
    # soft：十字線更幼（0.0050h vs 0.0075h）、突出量更細，減「護具／縫線」觀感但保持可讀
    cv = 0.0050 if soft else 0.0075
    ell("faceV", head, head_center, (cv * H, (0.0852 if soft else 0.086) * H, (0.0975 if soft else 0.098) * H), line_col, seg=12, rings=8)
    ell("faceH", head, (0, 0, 0.056 * H), ((0.0752 if soft else 0.076) * H, (0.0852 if soft else 0.086) * H, cv * H), line_col, seg=12, rings=8)
    ell("nose", head, (0, 0.083 * H, 0.043 * H), (0.012 * H, 0.020 * H, 0.021 * H), joint_col, seg=12, rings=8)
    if prof["bust"]:
        for sign in (1.0, -1.0):
            ell("bust_%s" % ("R" if sign > 0 else "L"), chest, (sign * 0.041 * H, 0.058 * H, 0.038 * H),
                (0.031 * H, 0.036 * H, 0.034 * H), seg=16, rings=10)

    # ---- 四肢（關節到關節的紡錘體 + 關節球；肢體不得越過關節中心，否則彎曲時會穿模）
    for side, sign in (("R", 1.0), ("L", -1.0)):
        sh, el, wr = J["shoulder_" + side], J["elbow_" + side], J["wrist_" + side]
        sh_r = max(0.031, prof["arm_upper_r"] * 1.03) * H
        el_r = max(0.026, prof["arm_fore_r"] * 1.02) * H
        wr_r = max(0.021, prof["arm_fore_r"] * 0.80) * H
        hip_r = max(0.040, prof["thigh_r"] * 1.00) * H
        knee_r = max(0.036, max(prof["thigh_r"], prof["shin_r"]) * 0.98) * H
        ankle_r = max(0.028, prof["shin_r"] * 0.85) * H
        jb = 0.93 if soft else 1.0  # soft：關節球略收細（仍 ≥ 相接肢體半徑，彎曲時四肢只在球內相接）
        ell("shoulderBall_" + side, sh, (0, 0, 0), (sh_r * jb, sh_r * jb, sh_r * jb), joint_col, seg=16, rings=10)
        ell("upperArm_" + side, sh, (0, 0, -upper_len * 0.5), (prof["arm_upper_r"] * H, prof["arm_upper_r"] * 1.06 * H, upper_len * 0.50))
        ell("elbowBall_" + side, el, (0, 0, 0), (el_r * jb, el_r * jb, el_r * jb), joint_col, seg=16, rings=10)
        ell("foreArm_" + side, el, (0, 0, -fore_len * 0.5), (prof["arm_fore_r"] * H, prof["arm_fore_r"] * 1.08 * H, fore_len * 0.50))
        ell("wristBall_" + side, wr, (0, 0, 0), (wr_r * jb, wr_r * jb, wr_r * jb), joint_col, seg=14, rings=8)
        # 手掌（掌心朝內：厚度 X、掌寬 Y、掌長 Z）；手指根部放掌緣外，屈指時唔會插入掌心
        ell("palm_" + side, wr, (0, 0, -0.030 * H), (0.011 * H, 0.027 * H, 0.032 * H), color, seg=16, rings=10)
        ell("thumb_" + side, wr, (0, 0.027 * H, -0.032 * H), (0.0075 * H, 0.008 * H, 0.020 * H), color, rot=(38, 0, 0), seg=10, rings=6)
        # 四指：每指一個 knuckle Empty + 指節 ellipsoid，curl 繞 local Y（右掌內彎 +、左掌 -）
        finger_y = (0.020, 0.007, -0.007, -0.020)
        finger_len = (0.043, 0.047, 0.044, 0.035)
        fingers = []
        for fi in range(4):
            fe = add_empty("FIG_%s_finger_%s_%d" % (cid, side, fi), wr,
                           (0, finger_y[fi] * H, -0.058 * H), display=0.02)
            fo = add_ellipsoid("FIG_%s_finger_%s_%d" % (cid, side, fi),
                               (0.0065 * H, 0.0065 * H, finger_len[fi] * 0.5 * H), (0, 0, 0), color, segments=10, rings=6)
            parent_local(fo, fe, (0, 0, -finger_len[fi] * 0.5 * H))
            fingers.append(fe)
        J["fingers_" + side] = fingers
        # 腿
        hi, kn, an = J["hip_" + side], J["knee_" + side], J["ankle_" + side]
        ell("hipBall_" + side, hi, (0, 0, 0), (hip_r * jb, hip_r * jb, hip_r * jb), joint_col, seg=16, rings=10)
        ell("thigh_" + side, hi, (0, 0, -thigh_len * 0.5), (prof["thigh_r"] * H, prof["thigh_r"] * 1.05 * H, thigh_len * 0.50))
        ell("kneeBall_" + side, kn, (0, 0, 0), (knee_r * jb, knee_r * jb, knee_r * jb), joint_col, seg=16, rings=10)
        ell("shin_" + side, kn, (0, 0, -shin_len * 0.5), (prof["shin_r"] * H, prof["shin_r"] * 1.06 * H, shin_len * 0.50))
        ell("ankleBall_" + side, an, (0, 0, 0), (ankle_r * jb, ankle_r * jb, ankle_r * jb), joint_col, seg=14, rings=8)
        # 腳掌（腳跟＋腳背＋足弓）＋五趾；腳背唔高出腳踝關節，避免轉踝時插穿小腿
        ell("heel_" + side, an, (0, -0.006 * H, -0.030 * H), (0.033 * H, 0.038 * H, 0.032 * H), color, seg=16, rings=10)
        ell("footMid_" + side, an, (0, 0.050 * H, -0.032 * H), (0.035 * H, 0.066 * H, 0.030 * H), color, seg=16, rings=10)
        ell("instep_" + side, an, (0, 0.022 * H, -0.022 * H), (0.030 * H, 0.045 * H, 0.026 * H), color, seg=16, rings=10)
        inner = -sign  # 右腳大拇趾在內側 -X；左腳在 +X
        toe_x = [inner * 0.025, inner * 0.010, -inner * 0.004, -inner * 0.017, -inner * 0.028]
        toe_y = [0.121, 0.123, 0.120, 0.115, 0.108]
        toe_r = [(0.013, 0.021), (0.010, 0.020), (0.0095, 0.019), (0.009, 0.018), (0.0085, 0.016)]
        for ti in range(5):
            ell("toe_%s_%d" % (side, ti), an, (toe_x[ti] * H, toe_y[ti] * H, -0.040 * H),
                (toe_r[ti][0] * H, toe_r[ti][1] * H, 0.013 * H), color, seg=10, rings=6)

    # ---- 姿勢／動畫資料
    base_pose = _resolve_pose(entry.get("pose"))
    if entry.get("hand_R"):
        base_pose["hand_R"] = entry.get("hand_R")
    if entry.get("hand_L"):
        base_pose["hand_L"] = entry.get("hand_L")
    hand_shape = entry.get("handShape")
    if hand_shape:
        if isinstance(hand_shape, dict):
            base_pose["hand_R"] = hand_shape.get("R", base_pose.get("hand_R", "relaxed"))
            base_pose["hand_L"] = hand_shape.get("L", base_pose.get("hand_L", "relaxed"))
        else:
            base_pose["hand_R"] = hand_shape
            base_pose["hand_L"] = hand_shape
    base_ik = copy.deepcopy(base_pose.get("ik") or {})
    entry_ik = entry.get("ik") or {}
    if isinstance(entry_ik, dict):
        for limb, spec in entry_ik.items():
            if limb in ("hand_R", "hand_L", "foot_R", "foot_L") and isinstance(spec, dict):
                base_ik[limb] = copy.deepcopy(spec)

    rig_keys = []
    raw_anim = entry.get("rigAnim") or []
    if isinstance(raw_anim, list) and raw_anim:
        ordered = sorted([k for k in raw_anim if isinstance(k, dict)], key=lambda x: float(x.get("f", 1)))
        prev_kp = copy.deepcopy(base_pose)
        for k in ordered:
            f = float(k.get("f", 1))
            if k.get("pose"):
                kp = _resolve_pose(k.get("pose"))
                _merge_pose(kp, {kk: vv for kk, vv in k.items() if kk not in ("f", "pose")})
            else:
                kp = copy.deepcopy(prev_kp)
                _merge_pose(kp, {kk: vv for kk, vv in k.items() if kk != "f"})
            prev_kp = kp
            rig_keys.append([f, kp])

    # root 位置／朝向關鍵幀（同舊版：anim p / face / scale / rot / vis）
    base_p = entry.get("p") or [0.0, 0.0]
    base_face = float(entry.get("face", 0.0))
    base_scale = float(entry.get("scale", 1.0))
    base_rot = entry.get("rot") or [0.0, 0.0, 0.0]
    anim = entry.get("anim") or []
    if anim:
        pos_keys = [[float(k.get("f", 1)), [float((k.get("p") or base_p)[0]), float((k.get("p") or base_p)[1])]] for k in anim]
        face_keys = None
        if any("face" in k for k in anim):
            face_keys = []; lastf = base_face
            for k in anim:
                lastf = float(k.get("face", lastf)); face_keys.append([float(k.get("f", 1)), lastf])
        scale_keys = None
        if any(("scale" in k or "vis" in k or "s" in k) for k in anim):
            scale_keys = []; lasts = base_scale
            for k in anim:
                if k.get("vis") is False: lasts = 0.001
                elif "scale" in k or "s" in k: lasts = float(k.get("scale", k.get("s", lasts)))
                scale_keys.append([float(k.get("f", 1)), lasts])
        rot_keys = None
        if any("rot" in k for k in anim):
            rot_keys = []; lastr = list(base_rot)
            for k in anim:
                lastr = k.get("rot", lastr); rot_keys.append([float(k.get("f", 1)), [float(lastr[0]), float(lastr[1]), float(lastr[2])]])
    else:
        pos_keys = [[1, [float(base_p[0]), float(base_p[1])]]]
        face_keys = None; scale_keys = None; rot_keys = None

    actions = entry.get("actions") or []
    rtz = float(entry.get("z", 0.0))

    def root_state(f):
        xy = interp_keys(pos_keys, f, 2)
        face = interp_scalar(face_keys, f, base_face) if face_keys else base_face
        sc = interp_scalar(scale_keys, f, base_scale) if scale_keys else base_scale
        rot = interp_keys(rot_keys, f, 3) if rot_keys else [float(base_rot[0]), float(base_rot[1]), float(base_rot[2])]
        return xy, face, sc, rot

    def resolve_frame_pose(f):
        if rig_keys:
            if f <= rig_keys[0][0]:
                kp = copy.deepcopy(rig_keys[0][1])
            elif f >= rig_keys[-1][0]:
                kp = copy.deepcopy(rig_keys[-1][1])
            else:
                kp = None
                for i in range(len(rig_keys) - 1):
                    fa, pa = rig_keys[i]; fb, pb = rig_keys[i + 1]
                    if fa <= f <= fb:
                        u = smooth((f - fa) / max(1e-6, fb - fa))
                        kp = copy.deepcopy(pa)
                        for jn in JOINT_NAMES:
                            a = pa.get(jn, [0, 0, 0]); b = pb.get(jn, a)
                            kp[jn] = [lerp(a[k], b[k], u) for k in range(3)]
                        a = pa.get("pelvisPos", [0, 0, 0]); b = pb.get("pelvisPos", a)
                        kp["pelvisPos"] = [lerp(a[k], b[k], u) for k in range(3)]
                        # 手型／IK 取前一個 key（唔做數值插值）
                        kp["hand_R"] = pa.get("hand_R", kp.get("hand_R", "relaxed"))
                        kp["hand_L"] = pa.get("hand_L", kp.get("hand_L", "relaxed"))
                        break
        else:
            kp = copy.deepcopy(base_pose)
        joints = {jn: [float(x) for x in kp.get(jn, [0, 0, 0])] for jn in JOINT_NAMES}
        pelvis_pos = [float(x) for x in kp.get("pelvisPos", [0, 0, 0])]
        hands = {"R": kp.get("hand_R", "relaxed"), "L": kp.get("hand_L", "relaxed")}
        _apply_actions(joints, pelvis_pos, hands, actions, f, frames)
        return joints, pelvis_pos, hands

    def apply_frame(f):
        xy, face, sc, rot = root_state(f)
        root.location = (xy[0], xy[1], rtz)
        root.rotation_euler = (math.radians(rot[0]), math.radians(rot[1]), math.radians(rot[2]) - math.radians(face))
        root.scale = (sc, sc, sc)
        joints, pelvis_pos, hands = resolve_frame_pose(f)
        pelvis.location = (pelvis_pos[0] * H, pelvis_pos[1] * H, 0.535 * H + pelvis_pos[2] * H)
        for jn in JOINT_NAMES:
            ang = joints.get(jn, [0, 0, 0])
            J[jn].rotation_mode = "XYZ"
            J[jn].rotation_euler = (math.radians(ang[0]), math.radians(ang[1]), math.radians(ang[2]))
        # 手指手型
        for side, sign in (("R", 1.0), ("L", -1.0)):
            curls = _hand_shape_curls(hands.get(side, "relaxed"))
            for fi, fe in enumerate(J["fingers_" + side]):
                fe.rotation_mode = "XYZ"
                fe.rotation_euler = (0.0, math.radians(sign * curls[fi]), 0.0)
        # IK（手／腳）— 需要更新 view layer 讀關節世界座標
        if base_ik:
            from mathutils import Vector
            bpy.context.view_layer.update()
            for limb, spec in base_ik.items():
                if not isinstance(spec, dict):
                    continue
                limb_key = limb
                if limb_key not in ("hand_R", "hand_L", "foot_R", "foot_L"):
                    continue
                keys = spec.get("keys")
                target = spec.get("target") or [0, 0, 0.5]
                if keys:
                    tk = [[float(k[0]), [float(k[1][0]), float(k[1][1]), float(k[1][2])]] for k in keys]
                    target = interp_keys(tk, f, 3)
                space = str(spec.get("space", "h")).lower()
                if space == "world":
                    T = Vector((float(target[0]), float(target[1]), float(target[2])))
                else:
                    T = root.matrix_world @ Vector((float(target[0]) * H, float(target[1]) * H, float(target[2]) * H))
                root_rot = root.matrix_world.to_3x3().normalized()
                side = limb_key[-1]
                is_arm = limb_key.startswith("hand")
                if is_arm:
                    up, low = J["shoulder_" + side], J["elbow_" + side]
                    L1, L2 = upper_len * sc, fore_len * sc
                    def_pole = [1.0, -0.65, 0.15] if side == "R" else [-1.0, -0.65, 0.15]
                else:
                    up, low = J["hip_" + side], J["knee_" + side]
                    L1, L2 = thigh_len * sc, shin_len * sc
                    def_pole = [0.0, 1.0, 0.0]
                pole_l = spec.get("pole") or def_pole
                pole_w = root_rot @ Vector((float(pole_l[0]), float(pole_l[1]), float(pole_l[2])))
                P = up.matrix_world.translation.copy()
                E, TT = _solve_two_bone(P, T, pole_w, L1, L2)
                _orient_two_bone(up, low, P, E, TT)
                bpy.context.view_layer.update()
                if not is_arm and spec.get("flat", True):
                    # 腳掌保持水平、朝向角色面向：ankle 反向抵銷小腿世界旋轉
                    an = J["ankle_" + side]
                    pq = an.parent.matrix_world.to_3x3().normalized().to_quaternion()
                    rq = root.matrix_world.to_3x3().normalized().to_quaternion()
                    an.rotation_mode = "XYZ"
                    an.rotation_euler = (pq.inverted() @ rq).to_euler("XYZ")
                if is_arm and (spec.get("handDir") or spec.get("palm")):
                    # 指定手掌方向：handDir＝手指指向（root-local 向量），palm＝掌心法線（local X）
                    from mathutils import Matrix, Vector
                    wr = J["wrist_" + side]
                    hd = spec.get("handDir") or [0, 0, -1]
                    dir_w = (root_rot @ Vector((float(hd[0]), float(hd[1]), float(hd[2])))).normalized()
                    Z = -dir_w
                    pl = spec.get("palm") or [0, 0, -1]
                    pw = root_rot @ Vector((float(pl[0]), float(pl[1]), float(pl[2])))
                    X = pw - Z * pw.dot(Z)
                    if X.length < 1e-5:
                        X = Z.cross(Vector((0.0, 1.0, 0.0)))
                        if X.length < 1e-5:
                            X = Z.cross(Vector((1.0, 0.0, 0.0)))
                    X.normalize()
                    Y = Z.cross(X).normalized()
                    X = Y.cross(Z).normalized()
                    R = Matrix(((X.x, Y.x, Z.x), (X.y, Y.y, Z.y), (X.z, Y.z, Z.z)))
                    pq = wr.parent.matrix_world.to_3x3().normalized().to_quaternion()
                    wr.rotation_mode = "XYZ"
                    wr.rotation_euler = (pq.inverted() @ R.to_quaternion()).to_euler("XYZ")

    def _handler(scene, depsgraph=None):
        apply_frame(float(scene.frame_current))

    bpy.app.handlers.frame_change_pre.append(_handler)
    apply_frame(1)
    return root


# ---------------------------------------------------------------- cast（legacy：圓柱身+球頭+鼻球朝向；rig:"legacy" 時用回舊版）
def build_figure_legacy(entry, defaults, frames):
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


def build_figure(entry, defaults, frames):
    """預設 3D 雕塑人台（rig:"mannequin"）；rig:"legacy"/"v1" 可退回舊版圓柱人。"""
    rig = str(entry.get("rig") or "mannequin").lower()
    if rig in ("legacy", "v1", "cylinder", "old"):
        return build_figure_legacy(entry, defaults, frames)
    return build_mannequin(entry, defaults, frames)


# ---------------------------------------------------------------- props（可动画的道具/产品）
def build_prop(entry, idx, frames):
    pid = str(entry.get("id") or ("PR%02d" % (idx + 1)))
    t = str(entry.get("t", "box")).lower()
    color = entry.get("c") or entry.get("color") or (0.30, 0.55, 0.85)
    base_p = entry.get("p") or [0, 0, 0.3]
    base_rz = float(entry.get("rz", 0.0))
    root = bpy.data.objects.new("PROP_%s_ROOT" % pid, None)
    bpy.context.scene.collection.objects.link(root)
    model_name = entry.get("model")
    if (not model_name) and t == "model":
        model_name = entry.get("preset") or "crate"
    if model_name or isinstance(entry.get("parts"), list):
        build_assembly(root, entry, str(model_name) if model_name else "", color)
    elif t == "cyl":
        r = float(entry.get("r", 0.12)); h = float(entry.get("h", 0.3))
        body = add_rounded_cyl("PROP_%s_BODY" % pid, r, h, (0, 0, 0), base_rz, color,
                               bevel=min(r * 0.12, h * 0.08, 0.012), seg=2)
        body.parent = root
        body.matrix_parent_inverse = root.matrix_world.inverted()
    elif t == "sph":
        body = add_sphere("PROP_%s_BODY" % pid, float(entry.get("r", 0.15)), (0, 0, 0), color)
        body.parent = root
        body.matrix_parent_inverse = root.matrix_world.inverted()
    else:
        s = entry.get("size") or entry.get("s") or [0.3, 0.2, 0.3]
        body = add_rounded_box("PROP_%s_BODY" % pid, s, (0, 0, 0), base_rz, color,
                               bevel=min(min(float(s[0]), float(s[1]), float(s[2])) * 0.10, 0.02), seg=2)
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

# column：單一連續接地粉柱（爆炸全吞用）。本地座標 z=0 為地面，root 放在地面（p.z=0、scale≈1），
# 底部球叢刻意低於地面由地板平面切平 → 保證雲底平貼地面、無懸空；上下球體大量重疊 → 無腰縮、無分層雙團。
COLUMN_CLUSTER = [
    (0, 0.035, 0.1, 0.33), (0.045, 0.009, 0.225, 0.349), (-0.011, -0.03, 0.35, 0.29), (-0.042, -0.025, 0.475, 0.309),
    (0.022, 0.016, 0.6, 0.327), (0.036, 0.034, 0.725, 0.268), (-0.031, 0.002, 0.85, 0.288), (-0.028, -0.033, 0.975, 0.305),
    (0.039, -0.02, 1.1, 0.246), (0.018, 0.023, 1.225, 0.267), (-0.043, 0.032, 1.35, 0.284), (-0.007, -0.006, 1.475, 0.225),
    (0.045, -0.035, 1.6, 0.246), (-0.005, -0.013, 1.725, 0.262), (-0.044, 0.028, 1.85, 0.203), (0.21, 0, 0.24, 0.235),
    (-0.177, 0.121, 0.375, 0.189), (0.018, -0.151, 0.51, 0.172), (0.111, 0.108, 0.645, 0.229), (-0.221, -0.029, 0.78, 0.209),
    (0.197, -0.094, 0.915, 0.165), (-0.049, 0.137, 1.05, 0.214), (-0.088, -0.127, 1.185, 0.226), (0.221, 0.061, 1.32, 0.169),
    (-0.205, 0.064, 1.455, 0.194), (0.077, -0.123, 1.59, 0.235), (0.062, 0.147, 1.725, 0.184),
]


def add_plume_column(name, color=None, segs=48, rings=44):
    """單一平滑連續粉柱（plume）：車削式連續曲面，底部貼地外擴、上身飽滿圓頂，無球堆接縫。"""
    ctrl = [(-0.10, 0.335), (0.02, 0.322), (0.30, 0.305), (0.62, 0.278), (0.95, 0.258),
            (1.25, 0.243), (1.55, 0.238), (1.78, 0.236), (1.92, 0.224), (2.04, 0.188),
            (2.12, 0.121), (2.18, 0.047), (2.20, 0.004)]
    def prof(z):
        for i in range(len(ctrl) - 1):
            z0, r0 = ctrl[i]; z1, r1 = ctrl[i + 1]
            if z <= z1:
                t = max(0.0, min(1.0, (z - z0) / max(1e-6, z1 - z0)))
                t = t * t * (3.0 - 2.0 * t)
                return r0 + (r1 - r0) * t
        return ctrl[-1][1]
    verts = []; faces = []
    zmin, zmax = -0.10, 2.20
    for j in range(rings):
        z = zmin + (zmax - zmin) * j / (rings - 1)
        base = prof(z)
        for k in range(segs):
            th = 2.0 * math.pi * k / segs
            lobe = 1.0 + 0.055 * math.cos(3.0 * th + 0.7 * math.sin(z * 1.1)) + 0.028 * math.sin(5.0 * th + z * 0.8)
            r = base * lobe
            verts.append((r * math.cos(th), r * math.sin(th) * 0.92, z))
    for j in range(rings - 1):
        for k in range(segs):
            a = j * segs + k; b = j * segs + (k + 1) % segs
            c = (j + 1) * segs + (k + 1) % segs; d = (j + 1) * segs + k
            faces.append((a, b, c, d))
    faces.append(tuple(reversed(range(segs))))
    faces.append(tuple((rings - 1) * segs + k for k in range(segs)))
    mesh = bpy.data.meshes.new(name + "_MESH")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth = True
    set_color(obj, color or (0.62, 0.62, 0.64))
    return obj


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
    elif kind == "column":  # 單一連續接地粉柱（z=0 地面、scale≈1；見 COLUMN_CLUSTER）
        for k, (cx, cy, cz, r) in enumerate(COLUMN_CLUSTER):
            blob = add_sphere("FX_%02d_C%02d" % (idx, k), max(0.05, r), (cx, cy, cz), color, ico=True)
            blob.parent = root
            blob.matrix_parent_inverse = root.matrix_world.inverted()
    elif kind in ("plume", "powder_column"):  # 2026-12-30：單一平滑連續粉柱曲面（取代球堆，避免 TELA 讀成毛絨玩偶）
        body = add_plume_column("FX_%02d_PLUME" % idx, color)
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
# ---------------------------------------------------------------- looks（2027-01-02 同源多 look：3d／depth／silhouette／line）
# 參考 WaveSpeed Pose Studio「同一個 3D 源出多個 look」：3d 主參考（clips/<code>.mp4，入 TELA <Video 1>）不變；
# depth／silhouette／line 只做 sidecar（looks/<code>_<look>.mp4），不入 <Video 1>／refs／master／manifest。
# depth：EEVEE Next + 全場景 emission material（Camera Data → View Z Depth → MapRange → Emission）；
#        每鏡固定 near/far（同鏡不逐幀 normalize，否則推鏡會成幅變光 flicker）、近白遠黑、背景純黑、Raw view transform 直出 0–255。
#        注意：EEVEE Next 不支援 view_layer.material_override（實測會全黑），所以逐個 mesh 換材質再還原。
_LOOK_MAT_BACKUP = {}


def _emit_material(name, color=None, depth_range=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    if depth_range is not None:
        near, far = float(depth_range[0]), float(depth_range[1])
        cd = nt.nodes.new("ShaderNodeCameraData")
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.clamp = True
        mr.inputs["From Min"].default_value = near
        mr.inputs["From Max"].default_value = max(far, near + 0.01)
        mr.inputs["To Min"].default_value = 1.0   # 近 = 白
        mr.inputs["To Max"].default_value = 0.0   # 遠 = 黑
        nt.links.new(cd.outputs["View Z Depth"], mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], emit.inputs["Color"])
    else:
        c = color or (1.0, 1.0, 1.0)
        emit.inputs["Color"].default_value = (c[0], c[1], c[2], 1.0)
    emit.inputs["Strength"].default_value = 1.0
    return mat


def _obj_is_subject(obj):
    """silhouette look：只計角色／道具／特效（FIG_*／PROP_*／FX_*，含零件 PART_* 經 parent 追溯），場景 SET_* 當黑底。"""
    o = obj
    while o is not None:
        nm = str(o.name)
        if nm.startswith("SET_"):
            return False
        if nm.startswith(("FIG_", "PROP_", "FX_")):
            return True
        o = o.parent
    return False


def _set_look_materials(look, depth_range=None):
    """把全場景 mesh 換成 emission material（depth＝全幾何 Z；silhouette＝主體白、場景黑）；restore_look_materials() 還原。"""
    if look == "depth":
        mat = _emit_material("WB_DEPTH", depth_range=depth_range)
        bg_mat = mat
    elif look == "silhouette":
        mat = _emit_material("WB_SILHOUETTE_SUBJECT", color=(1.0, 1.0, 1.0))
        bg_mat = _emit_material("WB_SILHOUETTE_BG", color=(0.0, 0.0, 0.0))
    elif look == "line":
        mat = _emit_material("WB_LINE_WHITE", color=(1.0, 1.0, 1.0))
        bg_mat = mat
    else:
        return
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH" or obj.data is None:
            continue
        key = obj.data.name
        if key not in _LOOK_MAT_BACKUP:
            _LOOK_MAT_BACKUP[key] = [m for m in obj.data.materials if m is not None]
        use = mat if (look != "silhouette" or _obj_is_subject(obj)) else bg_mat
        obj.data.materials.clear()
        obj.data.materials.append(use)


def restore_look_materials():
    for mesh_name, mats in list(_LOOK_MAT_BACKUP.items()):
        mesh = bpy.data.meshes.get(mesh_name)
        if mesh is None:
            continue
        mesh.materials.clear()
        for m in mats:
            if m is not None:
                try:
                    mesh.materials.append(m)
                except Exception:
                    pass
    _LOOK_MAT_BACKUP.clear()


def compute_depth_range(spec, shot, frames, max_samples=18):
    """同鏡固定 near／far（米）：沿相機 View Z 量全 scene 所有 mesh bbox（首／尾＋最多 max_samples 個取樣格）。"""
    from mathutils import Vector
    sc = bpy.context.scene
    cam = sc.camera
    if cam is None:
        return (0.1, 50.0)
    if frames <= max_samples:
        sample_frames = list(range(1, frames + 1))
    else:
        sample_frames = sorted(set([1] + [int(round(1 + i * (frames - 1) / float(max_samples - 1))) for i in range(max_samples)] + [frames]))
    zmin = None
    zmax = None
    for f in sample_frames:
        sc.frame_set(f)
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        cw = cam.matrix_world
        cam_pos = cw.translation.copy()
        fwd = (cw.to_3x3() @ Vector((0.0, 0.0, -1.0))).normalized()
        for obj in sc.objects:
            if obj.type != "MESH":
                continue
            ev = obj.evaluated_get(dg)
            try:
                bb = ev.bound_box
            except Exception:
                continue
            mw = ev.matrix_world
            for corner in bb:
                w = mw @ Vector(corner)
                z = (w.x - cam_pos.x) * fwd.x + (w.y - cam_pos.y) * fwd.y + (w.z - cam_pos.z) * fwd.z
                if z <= 0.02:
                    continue
                if zmin is None or z < zmin:
                    zmin = z
                if zmax is None or z > zmax:
                    zmax = z
    if zmin is None:
        return (0.1, 50.0)
    near = max(0.05, round(zmin * 0.92 - 0.05, 2))
    far = round(max(zmax * 1.08 + 0.25, near + 0.5), 2)
    return (near, far)


def apply_view_color(look):
    """view transform：3d＝AgX（Blender 4.5 出廠預設，同舊觀感一致）；depth／silhouette＝Raw（灰階直出）；line＝Standard。"""
    vs = bpy.context.scene.view_settings
    try:
        if look in ("depth", "silhouette"):
            vs.view_transform = "Raw"
            vs.look = "None"
        elif look == "line":
            vs.view_transform = "Standard"
            vs.look = "None"
        else:
            vs.view_transform = "AgX"
            vs.look = "None"
    except Exception:
        pass


def setup_render(spec, shot, args, frames, still_mode, out_file, look=None, depth_range=None):
    sc = bpy.context.scene
    r = sc.render
    look = str(look or args.get("look") or "3d").lower()
    if look not in LOOKS:
        raise SystemExit("whiteboxPreviz.py: 未知 look %s（可用：%s）" % (look, "、".join(LOOKS)))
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
    if look in ("depth", "silhouette"):
        world = bpy.data.worlds.new("WB_WORLD_BLACK")
        world.use_nodes = True
        try:
            bg = world.node_tree.nodes.get("Background")
            bg.inputs[0].default_value = (0.0, 0.0, 0.0, 1.0)
            bg.inputs[1].default_value = 0.0
        except Exception:
            pass
        world.color = (0.0, 0.0, 0.0)
        sc.world = world
    elif look == "line":
        world = bpy.data.worlds.new("WB_WORLD_WHITE")
        world.use_nodes = True
        try:
            bg = world.node_tree.nodes.get("Background")
            bg.inputs[0].default_value = (1.0, 1.0, 1.0, 1.0)
            bg.inputs[1].default_value = 1.0
        except Exception:
            pass
        world.color = (1.0, 1.0, 1.0)
        sc.world = world
    else:
        world = bpy.data.worlds.new("WB_WORLD")
        world.use_nodes = False
        world.color = to_color(world_color)[:3]
        sc.world = world
    apply_view_color(look)
    samples = str(args.get("samples") or shot.get("samples") or defaults.get("samples") or 8)
    # Freestyle 只用於 line look；其餘 look 明確關閉（同進程切 look 時唔會殘留）
    try:
        r.use_freestyle = (look == "line")
        bpy.context.view_layer.use_freestyle = (look == "line")
    except Exception:
        pass
    if look in ("depth", "silhouette"):
        restore_look_materials()
        _set_look_materials(look, depth_range=depth_range)
        try:
            r.engine = "BLENDER_EEVEE_NEXT"
        except Exception:
            r.engine = "BLENDER_EEVEE"
        try:
            sc.eevee.taa_render_samples = max(4, int(float(samples)))
        except Exception:
            pass
        try:
            sc.eevee.use_shadows = False
        except Exception:
            pass
    elif look == "line":
        # line＝EEVEE 白 emission ＋ Freestyle 黑線稿（2027-01-02 實測：EEVEE Next 支援 Freestyle；白底輪廓＋內部摺線）
        restore_look_materials()
        _set_look_materials("line")
        try:
            r.engine = "BLENDER_EEVEE_NEXT"
        except Exception:
            r.engine = "BLENDER_EEVEE"
        try:
            sc.eevee.taa_render_samples = max(4, int(float(samples)))
            sc.eevee.use_shadows = False
        except Exception:
            pass
        try:
            r.line_thickness_mode = "ABSOLUTE"
            r.line_thickness = 1.0
            vl = bpy.context.view_layer
            vl.use_freestyle = True
            fs = vl.freestyle_settings
            ls = fs.linesets[0] if len(fs.linesets) else fs.linesets.new("WB_LINE")
            ls.select_silhouette = True
            ls.select_border = True
            ls.select_crease = True
            ls.select_contour = True
            ls.select_external_contour = True
            ls.linestyle.color = (0.02, 0.02, 0.02)
            ls.linestyle.thickness = 2.4
        except Exception:
            pass
    else:
        restore_look_materials()
        r.engine = "BLENDER_WORKBENCH"
        shade = str(args.get("shade") or defaults.get("shade") or "soft").lower()
        if shade not in ("soft", "classic"):
            shade = "soft"
        sh = sc.display.shading
        sh.light = "STUDIO"
        sh.color_type = "OBJECT"
        sh.show_shadows = True
        sh.show_cavity = True
        sh.cavity_type = "BOTH"
        sh.show_specular_highlight = False
        if shade == "classic":
            sh.show_object_outline = True
            try:
                sh.shadow_intensity = 0.5
                sh.cavity_ridge_factor = 1.0
                sh.cavity_valley_factor = 1.0
                sh.curvature_ridge_factor = 1.0
                sh.curvature_valley_factor = 1.0
            except Exception:
                pass
        else:
            # soft（預設，2027-01-02）＝WaveSpeed 3D look 對齊：無 object outline、cavity 只留柔和接觸影、投影更淡
            sh.show_object_outline = False
            try:
                sh.shadow_intensity = 0.34
                sh.cavity_ridge_factor = 0.35
                sh.cavity_valley_factor = 0.72
                sh.curvature_ridge_factor = 0.40
                sh.curvature_valley_factor = 0.62
            except Exception:
                pass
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
        clay_args = dict(ARGS)
        clay_args["shade"] = "classic"   # 場景母版（施工圖／clay 幾何真值）保持舊觀感，唔食 3d clip 的 soft shade
        clay_args["look"] = "3d"
        setup_render(spec, {"world": world}, clay_args, 1, True, os.path.join(outdir, "tmp.png").replace("\\", "/"), look="3d")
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
def build_shot_scene(spec, shot, defaults, frames):
    """清場並按 shot 建 set／cast／props／fx／camera（main 單鏡與 --jobsFile 批次共用）。"""
    code = shot.get("code")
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


def _render_shot_look(spec, shot, defaults, frames, look, still_mode, out_file, still_frames=None, outdir=None):
    """單一 look 渲染（3d／depth／silhouette／line；動畫 mp4 或靜格 PNG），回傳 meta（depth 有 near／far）。"""
    code = shot.get("code")
    look = str(look or "3d").lower()
    if look not in LOOKS:
        raise SystemExit("whiteboxPreviz.py: 未知 look %s（可用：%s）" % (look, "、".join(LOOKS)))
    meta = {"look": look}
    depth_range = None
    if look == "depth":
        depth_range = compute_depth_range(spec, shot, frames)
        meta["near"], meta["far"] = depth_range
    try:
        if still_mode:
            sc = bpy.context.scene
            setup_render(spec, shot, ARGS, frames, True, os.path.join(outdir, "tmp.png").replace("\\", "/"), look=look, depth_range=depth_range)
            suffix = "" if look == "3d" else ("_" + look)
            for f in still_frames:
                sc.frame_set(f)
                png = os.path.join(outdir, "%s_f%03d%s.png" % (code, f, suffix)).replace("\\", "/")
                sc.render.filepath = png
                bpy.ops.render.render(write_still=True)
                print("WB_STILL %s f=%d look=%s -> %s" % (code, f, look, png), flush=True)
        else:
            os.makedirs(os.path.dirname(os.path.abspath(out_file)), exist_ok=True)
            setup_render(spec, shot, ARGS, frames, False, out_file, look=look, depth_range=depth_range)
            bpy.ops.render.render(animation=True)
            print("WB_DONE shot=%s look=%s frames=%d out=%s sec=%.1f" % (code, look, frames, out_file, time.time() - _T0), flush=True)
    finally:
        restore_look_materials()
    if look == "depth":
        print("WB_LOOK_META " + json.dumps({"shot": code, "look": look, "near": meta["near"], "far": meta["far"]}), flush=True)
    return meta


def run_jobs(spec):
    """--jobsFile：同一個 Blender 進程連續處理多個 {shot, look, out} job（省逐鏡 7–15s 進程啟動；
    同一鏡連續多個 look 只建一次場景）。每個 job 印 WB_JOB_DONE {...}；失敗印 WB_JOB_FAIL {...}。"""
    jf = ARGS.get("jobsFile")
    with open(jf, "r", encoding="utf-8-sig") as fh:
        data = json.load(fh)
    jobs = data.get("jobs") or []
    defaults = spec.get("defaults") or {}
    shot_map = {str(s.get("code")): s for s in (spec.get("shots") or [])}
    cur_code = None
    for i, job in enumerate(jobs):
        code = str(job.get("shot"))
        look = str(job.get("look") or "3d").lower()
        shot = shot_map.get(code)
        if shot is None:
            print("WB_JOB_FAIL " + json.dumps({"i": i, "shot": code, "look": look, "error": "shot not in spec"}), flush=True)
            continue
        frames = int(shot.get("frames") or 0)
        out_file = str(job.get("out") or "").replace("\\", "/")
        if not out_file:
            print("WB_JOB_FAIL " + json.dumps({"i": i, "shot": code, "look": look, "error": "missing out"}), flush=True)
            continue
        try:
            if code != cur_code:
                build_shot_scene(spec, shot, defaults, frames)
                cur_code = code
            jt0 = time.time()
            meta = _render_shot_look(spec, shot, defaults, frames, look, False, out_file)
            sec = round(time.time() - jt0, 1)
            print("WB_JOB_DONE " + json.dumps({"i": i, "shot": code, "look": look, "out": out_file, "frames": frames, "sec": sec, "meta": meta}), flush=True)
        except Exception as ex:
            cur_code = None
            print("WB_JOB_FAIL " + json.dumps({"i": i, "shot": code, "look": look, "error": str(ex)}), flush=True)
    print("WB_BATCH_DONE jobs=%d sec=%.1f" % (len(jobs), time.time() - _T0), flush=True)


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
    if ARGS.get("list-poses"):
        for name in POSE_LIB.keys():
            cat, desc = POSE_DESCRIPTIONS.get(name, ("misc", ""))
            print("WB_POSE %s\t%s\t%s" % (name, cat, desc))
        return
    if ARGS.get("clay"):
        run_clay(spec)
        return
    if ARGS.get("jobsFile"):
        run_jobs(spec)
        return
    code = ARGS.get("shot")
    shot = next((s for s in shots if str(s.get("code")) == str(code)), None)
    if shot is None:
        raise SystemExit("whiteboxPreviz.py: spec 中找不到鏡號 %s" % code)
    frames = int(shot.get("frames") or 0)
    if frames < 1:
        raise SystemExit("whiteboxPreviz.py: 鏡 %s frames 必須 >= 1" % code)
    defaults = spec.get("defaults") or {}
    look = str(ARGS.get("look") or "3d").lower()
    if look not in LOOKS:
        raise SystemExit("whiteboxPreviz.py: 未知 look %s（可用：%s）" % (look, "、".join(LOOKS)))

    build_shot_scene(spec, shot, defaults, frames)

    stills = ARGS.get("stills")
    if stills:
        outdir = ARGS.get("outdir") or os.path.dirname(os.path.abspath(ARGS["out"] or "."))
        os.makedirs(outdir, exist_ok=True)
        still_frames = []
        for part in str(stills).split(","):
            part = part.strip()
            if not part:
                continue
            still_frames.append(max(1, min(frames, int(part))))
        _render_shot_look(spec, shot, defaults, frames, look, True, None, still_frames=still_frames, outdir=outdir)
    else:
        out_file = (ARGS.get("out") or "").replace("\\", "/")
        if not out_file:
            raise SystemExit("whiteboxPreviz.py: 需要 --out 輸出 mp4 路徑")
        _render_shot_look(spec, shot, defaults, frames, look, False, out_file)


if __name__ == "__main__":
    main()