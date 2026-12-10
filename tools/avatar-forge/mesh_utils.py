"""
浮木 (Drift) 自研 Blender 参数化建模底层工具集。
支持：截面放样曲面 (Loft)、开口衣襟放样 (Open Loft)、平底鞋楦、二次元立体发束、
Catmull-Clark 细分、标准材质（含 Workbench 预览色）与平滑多骨蒙皮。
"""
import math
import bpy
import bmesh
from mathutils import Vector


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name: str, color=(0.8, 0.8, 0.8, 1.0), roughness=0.72, metallic=0.02):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.diffuse_color = color  # 让 Workbench 视图也能准确显示材质色彩
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def set_smooth(obj):
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def add_subsurf(obj, levels=1):
    mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)
    set_smooth(obj)


def add_solidify(obj, thickness=0.005, offset=1.0):
    mod = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
    mod.thickness = thickness
    mod.offset = offset
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)
    set_smooth(obj)


def create_loft_mesh(
    name: str,
    rings,
    segments: int = 24,
    cap_bottom: bool = True,
    cap_top: bool = True,
    material=None,
    front_flatten: float = 0.0,
):
    """
    rings: list of (z, rx, ry_front, ry_back, y_offset, x_offset)
    Blender 坐标系：+Z 向上，-Y 朝前，+Y 朝后，+X 为角色左侧，-X 为角色右侧。
    front_flatten > 0 时，正面 (c > 0) 微微扁平化以呈现二次元清秀面部或平面前胸。
    """
    bm = bmesh.new()
    vert_rings = []

    for ring in rings:
        z, rx, ry_front, ry_back, y_off, x_off = ring
        ring_verts = []
        for i in range(segments):
            theta = (2.0 * math.pi * i) / segments
            s = math.sin(theta)
            c = math.cos(theta)
            x = x_off + s * rx
            if c >= 0.0:
                c_mod = c * (1.0 - front_flatten * (c ** 2) * 0.22)
                y = y_off - c_mod * ry_front
            else:
                y = y_off - c * ry_back
            ring_verts.append(bm.verts.new((x, y, z)))
        vert_rings.append(ring_verts)

    for r in range(len(vert_rings) - 1):
        r0 = vert_rings[r]
        r1 = vert_rings[r + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if cap_bottom and len(vert_rings) > 0:
        b_ring = vert_rings[0]
        cx = sum(v.co.x for v in b_ring) / segments
        cy = sum(v.co.y for v in b_ring) / segments
        cz = b_ring[0].co.z - 0.002
        center = bm.verts.new((cx, cy, cz))
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((center, b_ring[ni], b_ring[i]))

    if cap_top and len(vert_rings) > 0:
        t_ring = vert_rings[-1]
        cx = sum(v.co.x for v in t_ring) / segments
        cy = sum(v.co.y for v in t_ring) / segments
        cz = t_ring[0].co.z + 0.002
        center = bm.verts.new((cx, cy, cz))
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((center, t_ring[i], t_ring[ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material:
        obj.data.materials.append(material)
    set_smooth(obj)
    return obj


def create_open_front_loft(
    name: str,
    rings,
    segments: int = 24,
    open_half_angle_deg: float = 18.0,
    material=None,
):
    """
    生成前襟开口的服装外壳（用于探险马甲、开襟风衣外套、翻领水手领等）。
    open_half_angle_deg 控制正面 -Y 两侧的开口半角。
    """
    bm = bmesh.new()
    vert_rings = []
    start_ang = math.radians(open_half_angle_deg)
    end_ang = 2.0 * math.pi - start_ang

    for ring in rings:
        z, rx, ry_front, ry_back, y_off, x_off = ring
        ring_verts = []
        for i in range(segments + 1):
            t = i / segments
            theta = start_ang + (end_ang - start_ang) * t
            s = math.sin(theta)
            c = math.cos(theta)
            x = x_off + s * rx
            ry = ry_front if c >= 0.0 else ry_back
            y = y_off - c * ry
            ring_verts.append(bm.verts.new((x, y, z)))
        vert_rings.append(ring_verts)

    for r in range(len(vert_rings) - 1):
        r0 = vert_rings[r]
        r1 = vert_rings[r + 1]
        for i in range(segments):
            bm.faces.new((r0[i], r0[i + 1], r1[i + 1], r1[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material:
        obj.data.materials.append(material)
    set_smooth(obj)
    return obj


def create_tube_along_points(
    name: str,
    points_and_radii,
    segments: int = 14,
    cap_start: bool = True,
    cap_end: bool = True,
    material=None,
):
    """沿任意 3D 骨架路径放样平滑变径管道（用于自然手臂、大腿、小腿等）"""
    bm = bmesh.new()
    rings = []
    n = len(points_and_radii)

    for idx, (pt, rx, ry) in enumerate(points_and_radii):
        if idx == 0:
            tangent = (points_and_radii[1][0] - pt).normalized()
        elif idx == n - 1:
            tangent = (pt - points_and_radii[idx - 1][0]).normalized()
        else:
            tangent = (points_and_radii[idx + 1][0] - points_and_radii[idx - 1][0]).normalized()

        ref = Vector((0.0, -1.0, 0.0))
        if abs(tangent.dot(ref)) > 0.92:
            ref = Vector((1.0, 0.0, 0.0))
        right = tangent.cross(ref).normalized()
        fwd = right.cross(tangent).normalized()

        ring_v = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            offset = right * (math.cos(ang) * rx) + fwd * (math.sin(ang) * ry)
            ring_v.append(bm.verts.new(pt + offset))
        rings.append(ring_v)

    for r in range(n - 1):
        r0 = rings[r]
        r1 = rings[r + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if cap_start:
        c = bm.verts.new(points_and_radii[0][0])
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((c, rings[0][ni], rings[0][i]))

    if cap_end:
        c = bm.verts.new(points_and_radii[-1][0])
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((c, rings[-1][i], rings[-1][ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material:
        obj.data.materials.append(material)
    set_smooth(obj)
    return obj


def create_shoe_last(
    name: str,
    side: float,
    x_center: float,
    slices,
    segments: int = 16,
    material=None,
):
    """
    沿前后 Y 方向放样真实平底鞋楦（底部贴地平滑，鞋背圆润自然）。
    slices: list of (y, half_width, z_bottom, z_top)
    """
    bm = bmesh.new()
    rings = []
    for y, hw, zb, zt in slices:
        h = max(0.004, zt - zb)
        ring = []
        for i in range(segments):
            # ang: 0 = 外侧底部, pi/2 = 鞋背最高点, pi = 内侧底部, 3pi/2 = 鞋底中心
            ang = (2.0 * math.pi * i) / segments
            ca = math.cos(ang)
            sa = math.sin(ang)
            x = x_center + side * (ca * hw)
            if sa >= 0.0:
                # 圆润拱起鞋背
                z = zb + h * (0.28 + 0.72 * (sa ** 0.78))
            else:
                # 扁平结实鞋底
                z = zb + h * 0.28 * (1.0 + sa * 0.92)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for r in range(len(rings) - 1):
        r0 = rings[r]
        r1 = rings[r + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    # 封后跟与鞋头
    for r_idx, flip in ((0, True), (-1, False)):
        ring = rings[r_idx]
        cx = sum(v.co.x for v in ring) / segments
        cy = ring[0].co.y + (0.005 if flip else -0.006)
        cz = sum(v.co.z for v in ring) / segments
        center = bm.verts.new((cx, cy, cz))
        for i in range(segments):
            ni = (i + 1) % segments
            if flip:
                bm.faces.new((center, ring[ni], ring[i]))
            else:
                bm.faces.new((center, ring[i], ring[ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material:
        obj.data.materials.append(material)
    set_smooth(obj)
    return obj


def create_hair_strand(
    name: str,
    control_points,
    widths,
    thickness_ratio: float = 0.44,
    material=None,
    head_center=(0.0, 0.006, 1.58),
):
    """生成二次元立体棱脊发束（扁梭形 6 边截面 + 柔顺收尖）"""
    bm = bmesh.new()
    rings = []
    pts = [Vector(p) for p in control_points]
    hc = Vector(head_center)
    n = len(pts)

    profile = [
        (1.0, 0.0),
        (0.42, 0.92),
        (-0.42, 0.92),
        (-1.0, 0.0),
        (-0.45, -0.68),
        (0.45, -0.68),
    ]
    seg = len(profile)

    for idx, pt in enumerate(pts):
        if idx == 0:
            tangent = (pts[1] - pt).normalized()
        elif idx == n - 1:
            tangent = (pt - pts[idx - 1]).normalized()
        else:
            tangent = (pts[idx + 1] - pts[idx - 1]).normalized()

        radial = pt - hc
        if radial.length < 1e-4:
            radial = Vector((0.0, -1.0, 0.0))
        radial.normalize()
        side = tangent.cross(radial)
        if side.length < 1e-4:
            side = Vector((1.0, 0.0, 0.0))
        side.normalize()
        out = side.cross(tangent).normalized()

        w = widths[idx]
        t = max(0.0018, w * thickness_ratio)
        ring = []
        for px, py in profile:
            ring.append(bm.verts.new(pt + side * (px * w) + out * (py * t)))
        rings.append(ring)

    for r in range(n - 1):
        r0 = rings[r]
        r1 = rings[r + 1]
        for i in range(seg):
            ni = (i + 1) % seg
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    # 顶部与底部封口
    root = bm.verts.new(pts[0] - (pts[1] - pts[0]).normalized() * 0.004)
    for i in range(seg):
        ni = (i + 1) % seg
        bm.faces.new((root, rings[0][ni], rings[0][i]))

    tip = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * 0.010)
    for i in range(seg):
        ni = (i + 1) % seg
        bm.faces.new((tip, rings[-1][i], rings[-1][ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material:
        obj.data.materials.append(material)
    set_smooth(obj)
    return obj


def join_meshes(objs, name: str, material=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    res = bpy.context.view_layer.objects.active
    res.name = name
    res.data.name = name
    if material:
        res.data.materials.clear()
        res.data.materials.append(material)
    res.select_set(False)
    return res


def bind_mesh_to_single_bone(mesh_obj, armature_obj, bone_name: str):
    vg = mesh_obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(mesh_obj.data.vertices))), 1.0, "REPLACE")
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = armature_obj
    mesh_obj.parent = armature_obj


def bind_mesh_by_bone_distances(mesh_obj, armature_obj, bone_defs, max_influences=3, softness=0.085):
    """基于顶点到各骨骼线段最近距离的平滑多骨蒙皮权重"""
    mesh_obj.vertex_groups.clear()
    groups = {bname: mesh_obj.vertex_groups.new(name=bname) for bname in bone_defs.keys()}

    def dist_point_to_segment(p: Vector, a: Vector, b: Vector) -> float:
        ab = b - a
        ab_len_sq = ab.length_squared
        if ab_len_sq < 1e-8:
            return (p - a).length
        t = max(0.0, min(1.0, (p - a).dot(ab) / ab_len_sq))
        closest = a + ab * t
        return (p - closest).length

    for v in mesh_obj.data.vertices:
        p = v.co
        dists = []
        for bname, (h, t) in bone_defs.items():
            if bname.startswith("Left") and p.x < -0.02:
                continue
            if bname.startswith("Right") and p.x > 0.02:
                continue
            if ("Arm" in bname or "Hand" in bname) and (p.z < 0.72 or abs(p.x) < 0.13):
                continue
            if "Leg" in bname or "Foot" in bname:
                if p.z > 0.94:
                    continue
            d = dist_point_to_segment(p, h, t)
            dists.append((d, bname))

        dists.sort(key=lambda item: item[0])
        top = dists[:max_influences]
        min_d = top[0][0]
        raw_weights = []
        for d, bname in top:
            w = math.exp(-((d - min_d) / softness) ** 2)
            raw_weights.append((bname, w))

        total = sum(w for _, w in raw_weights) or 1.0
        for bname, w in raw_weights:
            norm = w / total
            if norm > 0.01:
                groups[bname].add([v.index], norm, "REPLACE")

    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = armature_obj
    mesh_obj.parent = armature_obj
