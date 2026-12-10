"""
构建 3 套风格鲜明的独立上衣、3 套无缝衔接下装、2 套真实平底鞋靴，全部绑定到 45° A-Pose Humanoid 骨架。
运行时可通过材质槽 mat_top_main / mat_top_accent / mat_bottom_main / mat_shoe_main 自由染色。
"""
import math
import bpy
import bmesh
from mathutils import Vector
from mesh_utils import (
    add_solidify,
    add_subsurf,
    bind_mesh_by_bone_distances,
    create_loft_mesh,
    create_open_front_loft,
    create_shoe_last,
    create_tube_along_points,
    join_meshes,
    make_material,
    set_smooth,
)


def _sleeve_tube(name, side, end_t, radius_extra, mat, add_cuff_mat=None):
    """沿 45° A-Pose 上臂生成无缝包肩袖筒（起点平滑融入肩窝，无阶梯断层）"""
    p_in = Vector((side * 0.118, 0.002, 1.320))
    p0 = Vector((side * 0.158, 0.003, 1.320))
    p1 = Vector((side * 0.312, 0.014, 1.115))
    p2 = Vector((side * 0.436, -0.010, 0.922))

    pts = [
        (p_in, 0.058 + radius_extra, 0.060 + radius_extra),
        (p0, 0.060 + radius_extra, 0.061 + radius_extra),
        (p0.lerp(p1, 0.50), 0.052 + radius_extra, 0.053 + radius_extra),
    ]
    if end_t >= 0.58:
        pts.append((p0.lerp(p1, 0.85), 0.047 + radius_extra, 0.048 + radius_extra))
    if end_t >= 0.78:
        pts.append((p1, 0.045 + radius_extra, 0.046 + radius_extra))
        pts.append((p1.lerp(p2, 0.55), 0.043 + radius_extra, 0.044 + radius_extra))
        pts.append((p2, 0.036 + radius_extra, 0.037 + radius_extra))

    sleeve = create_tube_along_points(name, pts, segments=16, cap_start=True, cap_end=False, material=mat)
    if not add_cuff_mat:
        return [sleeve]

    p_last = pts[-1][0]
    p_prev = pts[-2][0]
    dir_v = (p_last - p_prev).normalized()
    r_cuff = pts[-1][1] + 0.004
    cuff = create_tube_along_points(
        f"{name}_cuff",
        [(p_last - dir_v * 0.032, r_cuff, r_cuff), (p_last + dir_v * 0.005, r_cuff - 0.001, r_cuff - 0.001)],
        segments=16,
        cap_start=False,
        cap_end=False,
        material=add_cuff_mat,
    )
    return [sleeve, cuff]


def build_tops(armature_obj, bone_defs):
    top_main = make_material("mat_top_main", color=(0.96, 0.94, 0.89, 1.0), roughness=0.76)
    top_accent = make_material("mat_top_accent", color=(0.17, 0.37, 0.55, 1.0), roughness=0.74)

    # 共享修身内搭衬衫躯干轮廓
    shirt_rings = [
        (0.955, 0.132, 0.088, 0.096, 0.001, 0.0),
        (1.045, 0.112, 0.082, 0.086, -0.002, 0.0),
        (1.135, 0.126, 0.092, 0.092, -0.002, 0.0),
        (1.215, 0.146, 0.110, 0.100, -0.004, 0.0),
        (1.295, 0.156, 0.096, 0.096, 0.0, 0.0),
        (1.345, 0.158, 0.076, 0.082, 0.002, 0.0),
        (1.378, 0.084, 0.056, 0.060, 0.001, 0.0),
    ]

    # ------------------------------------------------------------------
    # 1. 水手翻领衫 (top_sailor_shirt): 立体 V 领水手披肩领 + 领结双飘带 + 撞色袖口
    # ------------------------------------------------------------------
    ts_body = create_loft_mesh("ts_body", shirt_rings, segments=26, cap_bottom=False, cap_top=False, material=top_main)
    # 披肩式水手翻领（正面 V 开口，背面宽领片）
    collar_rings = [
        (1.255, 0.168, 0.112, 0.126, 0.006, 0.0),
        (1.318, 0.172, 0.104, 0.118, 0.004, 0.0),
        (1.356, 0.164, 0.082, 0.092, 0.003, 0.0),
        (1.385, 0.086, 0.060, 0.066, 0.001, 0.0),
    ]
    ts_collar = create_open_front_loft("ts_collar", collar_rings, segments=24, open_half_angle_deg=26.0, material=top_accent)
    add_solidify(ts_collar, thickness=0.007, offset=1.0)

    # 精致水手丝巾结 + 左右双飘带
    knot = create_tube_along_points(
        "ts_knot",
        [(Vector((-0.022, -0.102, 1.292)), 0.015, 0.012), (Vector((0.022, -0.102, 1.292)), 0.015, 0.012)],
        segments=10,
        material=top_accent,
    )
    ribbons = []
    for side in (-1.0, 1.0):
        ribbons.append(
            create_tube_along_points(
                f"ts_rib_{side}",
                [
                    (Vector((side * 0.008, -0.105, 1.288)), 0.014, 0.006),
                    (Vector((side * 0.024, -0.114, 1.232)), 0.019, 0.005),
                    (Vector((side * 0.032, -0.110, 1.175)), 0.016, 0.004),
                ],
                segments=10,
                material=top_accent,
            )
        )
    ts_sl = _sleeve_tube("ts_sl", 1.0, 0.56, 0.004, top_main, add_cuff_mat=top_accent)
    ts_sr = _sleeve_tube("ts_sr", -1.0, 0.56, 0.004, top_main, add_cuff_mat=top_accent)
    sailor_shirt = join_meshes([ts_body, ts_collar, knot, *ribbons, *ts_sl, *ts_sr], "top_sailor_shirt")
    add_subsurf(sailor_shirt, levels=1)
    bind_mesh_by_bone_distances(sailor_shirt, armature_obj, bone_defs, max_influences=3, softness=0.08)

    # ------------------------------------------------------------------
    # 2. 探险开襟马甲 (top_adventure_vest): 长袖立领衬衫 + 开襟收腰马甲 + 腰际饰带
    # ------------------------------------------------------------------
    tv_inner = create_loft_mesh("tv_inner", shirt_rings, segments=26, cap_bottom=False, cap_top=False, material=top_main)
    vest_rings = [
        (0.955, 0.144, 0.098, 0.108, 0.002, 0.0),
        (1.045, 0.124, 0.092, 0.098, -0.002, 0.0),
        (1.145, 0.138, 0.104, 0.104, -0.002, 0.0),
        (1.225, 0.158, 0.120, 0.110, -0.004, 0.0),
        (1.335, 0.164, 0.088, 0.094, 0.002, 0.0),
        (1.398, 0.078, 0.064, 0.068, 0.0, 0.0),
    ]
    tv_vest = create_open_front_loft("tv_vest", vest_rings, segments=26, open_half_angle_deg=20.0, material=top_accent)
    add_solidify(tv_vest, thickness=0.009, offset=1.0)
    tv_sl = _sleeve_tube("tv_sl", 1.0, 0.90, 0.002, top_main, add_cuff_mat=top_accent)
    tv_sr = _sleeve_tube("tv_sr", -1.0, 0.90, 0.002, top_main, add_cuff_mat=top_accent)
    adventure_vest = join_meshes([tv_inner, tv_vest, *tv_sl, *tv_sr], "top_adventure_vest")
    add_subsurf(adventure_vest, levels=1)
    bind_mesh_by_bone_distances(adventure_vest, armature_obj, bone_defs, max_influences=3, softness=0.08)

    # ------------------------------------------------------------------
    # 3. 海风连帽短外套 (top_coastal_jacket): 内搭浅色 T 恤 + 开襟短外套 + 立体后兜帽 + 撞色袖口
    # ------------------------------------------------------------------
    tj_inner = create_loft_mesh("tj_inner", shirt_rings, segments=26, cap_bottom=False, cap_top=False, material=top_main)
    jacket_rings = [
        (0.935, 0.152, 0.106, 0.116, 0.003, 0.0),
        (1.045, 0.134, 0.100, 0.106, 0.0, 0.0),
        (1.215, 0.164, 0.122, 0.116, -0.002, 0.0),
        (1.342, 0.172, 0.090, 0.098, 0.002, 0.0),
        (1.406, 0.088, 0.070, 0.076, 0.002, 0.0),
    ]
    tj_body = create_open_front_loft("tj_body", jacket_rings, segments=26, open_half_angle_deg=17.0, material=top_accent)
    add_solidify(tj_body, thickness=0.010, offset=1.0)

    # 后背垂落的休闲兜帽轮廓
    hood_rings = [
        (1.275, 0.115, 0.030, 0.148, 0.032, 0.0),
        (1.335, 0.126, 0.045, 0.155, 0.025, 0.0),
        (1.392, 0.092, 0.068, 0.115, 0.010, 0.0),
    ]
    tj_hood = create_open_front_loft("tj_hood", hood_rings, segments=20, open_half_angle_deg=48.0, material=top_accent)
    add_solidify(tj_hood, thickness=0.008, offset=1.0)

    tj_sl = _sleeve_tube("tj_sl", 1.0, 0.94, 0.009, top_accent, add_cuff_mat=top_main)
    tj_sr = _sleeve_tube("tj_sr", -1.0, 0.94, 0.009, top_accent, add_cuff_mat=top_main)
    coastal_jacket = join_meshes([tj_inner, tj_body, tj_hood, *tj_sl, *tj_sr], "top_coastal_jacket")
    add_subsurf(coastal_jacket, levels=1)
    bind_mesh_by_bone_distances(coastal_jacket, armature_obj, bone_defs, max_influences=3, softness=0.08)

    return [sailor_shirt, adventure_vest, coastal_jacket]


def build_bottoms(armature_obj, bone_defs):
    bottom_mat = make_material("mat_bottom_main", color=(0.22, 0.28, 0.36, 1.0), roughness=0.80)
    belt_mat = make_material("mat_shoe_sole", color=(0.18, 0.15, 0.13, 1.0), roughness=0.84)

    # 完整包覆臀胯的裤腰主体（彻底消除与裤腿之间的台阶缝）
    pelvis_rings = [
        (0.775, 0.116, 0.082, 0.094, 0.005, 0.0),
        (0.835, 0.154, 0.098, 0.116, 0.005, 0.0),
        (0.905, 0.152, 0.096, 0.112, 0.003, 0.0),
        (0.968, 0.134, 0.090, 0.098, 0.0, 0.0),
        (1.010, 0.122, 0.086, 0.090, -0.001, 0.0),
    ]
    belt_rings = [
        (0.972, 0.138, 0.094, 0.102, 0.0, 0.0),
        (1.008, 0.128, 0.090, 0.094, -0.001, 0.0),
    ]

    # ------------------------------------------------------------------
    # 1. 修身工装长裤 (bottom_cargo_pants): 平滑融胯 + 腰带 + 大腿侧袋
    # ------------------------------------------------------------------
    p_waist = create_loft_mesh("bp_w", pelvis_rings, segments=26, cap_bottom=True, cap_top=True, material=bottom_mat)
    p_belt = create_loft_mesh("bp_belt", belt_rings, segments=26, cap_bottom=False, cap_top=False, material=belt_mat)
    add_solidify(p_belt, thickness=0.005, offset=1.0)
    p_parts = [p_waist, p_belt]
    for side in (-1.0, 1.0):
        # 裤腿顶部内收嵌入盆骨内部，加宽外廓彻底杜绝大腿皮肤穿模
        pts = [
            (Vector((side * 0.072, 0.002, 0.905)), 0.084, 0.088),
            (Vector((side * 0.083, 0.0, 0.815)), 0.084, 0.088),
            (Vector((side * 0.084, -0.004, 0.65)), 0.072, 0.076),
            (Vector((side * 0.084, -0.005, 0.46)), 0.058, 0.062),
            (Vector((side * 0.084, 0.006, 0.28)), 0.056, 0.060),
            (Vector((side * 0.084, 0.009, 0.115)), 0.046, 0.049),
        ]
        p_parts.append(create_tube_along_points(f"bp_l_{side}", pts, segments=16, cap_start=True, cap_end=False, material=bottom_mat))
        # 工装侧袋
        pocket = create_tube_along_points(
            f"bp_pk_{side}",
            [
                (Vector((side * 0.146, 0.002, 0.72)), 0.018, 0.036),
                (Vector((side * 0.144, 0.002, 0.61)), 0.018, 0.034),
            ],
            segments=10,
            material=bottom_mat,
        )
        p_parts.append(pocket)

    cargo_pants = join_meshes(p_parts, "bottom_cargo_pants")
    add_subsurf(cargo_pants, levels=1)
    bind_mesh_by_bone_distances(cargo_pants, armature_obj, bone_defs, max_influences=3, softness=0.08)

    # ------------------------------------------------------------------
    # 2. 海滨短裤 (bottom_sailor_shorts): 平滑融胯 + 翻边裤口 + 腰带
    # ------------------------------------------------------------------
    s_waist = create_loft_mesh("bs_w", pelvis_rings, segments=26, cap_bottom=True, cap_top=True, material=bottom_mat)
    s_belt = create_loft_mesh("bs_belt", belt_rings, segments=26, cap_bottom=False, cap_top=False, material=belt_mat)
    add_solidify(s_belt, thickness=0.005, offset=1.0)
    s_parts = [s_waist, s_belt]
    for side in (-1.0, 1.0):
        pts = [
            (Vector((side * 0.072, 0.002, 0.905)), 0.084, 0.088),
            (Vector((side * 0.083, 0.0, 0.815)), 0.084, 0.088),
            (Vector((side * 0.084, -0.004, 0.69)), 0.078, 0.082),
            (Vector((side * 0.084, -0.005, 0.615)), 0.078, 0.082),
        ]
        s_parts.append(create_tube_along_points(f"bs_l_{side}", pts, segments=16, cap_start=True, cap_end=False, material=bottom_mat))
    sailor_shorts = join_meshes(s_parts, "bottom_sailor_shorts")
    add_subsurf(sailor_shorts, levels=1)
    bind_mesh_by_bone_distances(sailor_shorts, armature_obj, bone_defs, max_influences=3, softness=0.08)

    # ------------------------------------------------------------------
    # 3. 二次元立体百褶短裙 (bottom_pleated_skirt): 利落平滑高腰头 + 清晰折褶 + 实体厚度
    # ------------------------------------------------------------------
    sk_waist_rings = [
        (0.955, 0.146, 0.098, 0.108, 0.002, 0.0),
        (1.015, 0.130, 0.092, 0.098, -0.001, 0.0),
    ]
    sk_waist = create_loft_mesh("bsk_w", sk_waist_rings, segments=32, cap_bottom=False, cap_top=False, material=bottom_mat)
    add_solidify(sk_waist, thickness=0.007, offset=1.0)

    bm = bmesh.new()
    segs = 48
    z_levels = [
        (0.962, 0.144, 0.098, 0.000),
        (0.905, 0.164, 0.120, 0.007),
        (0.775, 0.204, 0.160, 0.016),
        (0.635, 0.236, 0.192, 0.022),
    ]
    rings = []
    for z, rx, ry, pleat_amp in z_levels:
        rv = []
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs
            pleat = math.sin(ang * 12.0) * pleat_amp
            x = math.sin(ang) * (rx + pleat)
            y = -math.cos(ang) * (ry + pleat) + 0.004
            rv.append(bm.verts.new((x, y, z)))
        rings.append(rv)
    for r in range(len(rings) - 1):
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rings[r][i], rings[r][ni], rings[r + 1][ni], rings[r + 1][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    sk_mesh = bpy.data.meshes.new("bsk_pleats")
    bm.to_mesh(sk_mesh)
    bm.free()
    sk_pleats = bpy.data.objects.new("bsk_pleats", sk_mesh)
    bpy.context.collection.objects.link(sk_pleats)
    sk_pleats.data.materials.append(bottom_mat)
    add_solidify(sk_pleats, thickness=0.006, offset=0.0)

    skirt = join_meshes([sk_waist, sk_pleats], "bottom_pleated_skirt", bottom_mat)
    set_smooth(skirt)
    bind_mesh_by_bone_distances(skirt, armature_obj, bone_defs, max_influences=3, softness=0.11)

    return [cargo_pants, sailor_shorts, skirt]


def build_shoes(armature_obj, bone_defs):
    shoe_mat = make_material("mat_shoe_main", color=(0.38, 0.24, 0.15, 1.0), roughness=0.70)
    sole_mat = make_material("mat_shoe_sole", color=(0.18, 0.15, 0.13, 1.0), roughness=0.86)
    white_sole_mat = make_material("mat_shoe_white_sole", color=(0.94, 0.93, 0.90, 1.0), roughness=0.80)

    # 1. 中筒航海皮靴 (shoes_leather_boots): 结实厚平底 + 圆头鞋面 + 中筒靴筒 + 翻边靴口
    b_parts = []
    for side in (-1.0, 1.0):
        cx = side * 0.084
        shaft = create_tube_along_points(
            f"sh_b_s_{side}",
            [
                (Vector((cx, 0.009, 0.245)), 0.052, 0.055),
                (Vector((cx, 0.010, 0.155)), 0.044, 0.047),
                (Vector((cx, 0.010, 0.065)), 0.042, 0.046),
            ],
            segments=16,
            cap_start=False,
            material=shoe_mat,
        )
        cuff = create_tube_along_points(
            f"sh_b_c_{side}",
            [
                (Vector((cx, 0.009, 0.255)), 0.056, 0.059),
                (Vector((cx, 0.009, 0.222)), 0.055, 0.058),
            ],
            segments=16,
            material=sole_mat,
        )
        upper_slices = [
            (0.044, 0.039, 0.016, 0.072),
            (-0.010, 0.043, 0.016, 0.070),
            (-0.078, 0.046, 0.016, 0.055),
            (-0.128, 0.040, 0.016, 0.042),
            (-0.148, 0.024, 0.018, 0.032),
        ]
        upper = create_shoe_last(f"sh_b_u_{side}", side, cx, upper_slices, segments=16, material=shoe_mat)
        sole_slices = [
            (0.048, 0.042, 0.000, 0.020),
            (-0.012, 0.045, 0.000, 0.019),
            (-0.080, 0.049, 0.000, 0.019),
            (-0.132, 0.043, 0.000, 0.019),
            (-0.152, 0.026, 0.002, 0.018),
        ]
        sole = create_shoe_last(f"sh_b_b_{side}", side, cx, sole_slices, segments=16, material=sole_mat)
        b_parts.extend([shaft, cuff, upper, sole])

    boots = join_meshes(b_parts, "shoes_leather_boots")
    add_subsurf(boots, levels=1)
    bind_mesh_by_bone_distances(boots, armature_obj, bone_defs, max_influences=2, softness=0.07)

    # 2. 轻便帆布甲板鞋 (shoes_deck_sneakers): 撞色白厚胶底 + 圆润帆布鞋帮 + 脚踝衬口
    s_parts = []
    for side in (-1.0, 1.0):
        cx = side * 0.084
        ankle = create_tube_along_points(
            f"sh_s_a_{side}",
            [
                (Vector((cx, 0.010, 0.095)), 0.043, 0.046),
                (Vector((cx, 0.008, 0.055)), 0.042, 0.046),
            ],
            segments=16,
            cap_start=False,
            material=shoe_mat,
        )
        upper_slices = [
            (0.042, 0.040, 0.016, 0.076),
            (-0.012, 0.044, 0.016, 0.070),
            (-0.078, 0.047, 0.016, 0.052),
            (-0.128, 0.041, 0.016, 0.040),
            (-0.148, 0.025, 0.018, 0.030),
        ]
        upper = create_shoe_last(f"sh_s_u_{side}", side, cx, upper_slices, segments=16, material=shoe_mat)
        sole_slices = [
            (0.046, 0.043, 0.000, 0.021),
            (-0.012, 0.046, 0.000, 0.021),
            (-0.080, 0.049, 0.000, 0.021),
            (-0.132, 0.043, 0.000, 0.021),
            (-0.152, 0.027, 0.002, 0.020),
        ]
        sole = create_shoe_last(f"sh_s_b_{side}", side, cx, sole_slices, segments=16, material=white_sole_mat)
        s_parts.extend([ankle, upper, sole])

    sneakers = join_meshes(s_parts, "shoes_deck_sneakers")
    add_subsurf(sneakers, levels=1)
    bind_mesh_by_bone_distances(sneakers, armature_obj, bone_defs, max_influences=2, softness=0.07)

    return [boots, sneakers]
