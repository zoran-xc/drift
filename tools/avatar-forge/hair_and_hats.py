"""
使用扁梭形棱脊曲线发束构建 4 套层次饱满的二次元立体发型 + 2 款独立头饰，全部绑定到 Head 骨。
发冠完全贴合头顶无断层，刘海双层错落、鬓角柔和修颜，运行时可 0ms 切换与任意染色。
"""
import math
from mesh_utils import (
    add_subsurf,
    bind_mesh_to_single_bone,
    create_hair_strand,
    create_loft_mesh,
    join_meshes,
    make_material,
)


def _create_hair_skull_cap(name: str, mat):
    """饱满圆润的头顶与后脑基础发壳，确保发束与发际线自然衔接无漏缝"""
    rings = [
        (1.525, 0.086, 0.010, 0.106, 0.022, 0.0),
        (1.568, 0.098, 0.068, 0.116, 0.012, 0.0),
        (1.616, 0.103, 0.098, 0.120, 0.008, 0.0),
        (1.658, 0.097, 0.096, 0.114, 0.007, 0.0),
        (1.692, 0.078, 0.078, 0.092, 0.006, 0.0),
        (1.716, 0.044, 0.044, 0.052, 0.005, 0.0),
    ]
    cap = create_loft_mesh(name, rings, segments=26, cap_bottom=True, cap_top=True, material=mat)
    add_subsurf(cap, levels=1)
    return cap


def _build_bangs(prefix: str, mat, style: str = "layered"):
    """双层错落二次元前额刘海 + 蓬松太阳穴发簇 + 贴面修颜鬓角"""
    strands = []
    # 主层 7 束自然空气感刘海（从头顶旋涡自然顺滑包覆额头，完全消除头顶断层）
    main_bangs = [
        (-0.072, -0.082, 1.562, 0.024, -0.006),
        (-0.046, -0.096, 1.576, 0.026, 0.004),
        (-0.018, -0.102, 1.570, 0.026, -0.003),
        (0.006, -0.103, 1.580, 0.025, 0.005),
        (0.032, -0.100, 1.572, 0.026, -0.002),
        (0.058, -0.092, 1.576, 0.025, 0.004),
        (0.078, -0.078, 1.560, 0.023, 0.006),
    ]
    for idx, (ex, ey, ez, w, curve_x) in enumerate(main_bangs):
        z_tip = ez - (0.010 if style == "long" and idx in (0, 6) else 0.0)
        pts = [
            (ex * 0.14, 0.002, 1.718),
            (ex * 0.56, ey * 0.56, 1.692),
            (ex * 0.90, ey * 0.96, 1.644),
            (ex * 1.00 + curve_x * 0.5, ey * 1.03, 1.602),
            (ex * 1.04 + curve_x, ey * 0.99, z_tip),
        ]
        widths = [w * 0.72, w * 1.10, w * 1.02, w * 0.76, 0.0025]
        strands.append(create_hair_strand(f"{prefix}_bang_{idx}", pts, widths, 0.42, mat))

    # 左右侧贴面修饰脸颊的二次元长鬓角（各双束层次）
    side_z = 1.430 if style == "long" else 1.472
    for side in (-1.0, 1.0):
        pts_outer = [
            (side * 0.032, 0.004, 1.715),
            (side * 0.096, -0.028, 1.648),
            (side * 0.104, -0.044, 1.568),
            (side * 0.094, -0.048, side_z + 0.025),
            (side * 0.082, -0.044, side_z),
        ]
        strands.append(
            create_hair_strand(
                f"{prefix}_side_out_{side}",
                pts_outer,
                [0.022, 0.034, 0.030, 0.020, 0.003],
                0.44,
                mat,
            )
        )
        pts_inner = [
            (side * 0.026, -0.002, 1.712),
            (side * 0.088, -0.046, 1.638),
            (side * 0.090, -0.060, 1.560),
            (side * 0.076, -0.056, side_z + 0.045),
        ]
        strands.append(
            create_hair_strand(
                f"{prefix}_side_in_{side}",
                pts_inner,
                [0.016, 0.024, 0.020, 0.0025],
                0.40,
                mat,
            )
        )
    return strands


def build_hair_short_layered(armature_obj, hair_mat):
    """清爽层次少年/少女短发 + 灵动呆毛"""
    parts = [_create_hair_skull_cap("hs_cap", hair_mat), *_build_bangs("hs", hair_mat, "layered")]
    for i in range(13):
        ang = -math.pi * 0.72 + (math.pi * 1.44 * i) / 12.0
        sx = math.sin(ang)
        sy = math.cos(ang)
        if sy < -0.25:
            continue
        tip_z = 1.445 + (0.024 if i % 2 == 0 else -0.006)
        pts = [
            (sx * 0.030, sy * 0.030 + 0.008, 1.718),
            (sx * 0.098, sy * 0.112 + 0.008, 1.652),
            (sx * 0.110, sy * 0.124 + 0.010, 1.565),
            (sx * 0.094, sy * 0.106 + 0.014, tip_z),
        ]
        widths = [0.026, 0.042, 0.036, 0.004]
        parts.append(create_hair_strand(f"hs_back_{i}", pts, widths, 0.44, hair_mat))

    # 头顶标志性小呆毛
    ahoge_pts = [
        (0.005, 0.004, 1.714),
        (0.018, -0.006, 1.752),
        (0.042, -0.016, 1.762),
        (0.058, -0.020, 1.744),
    ]
    parts.append(create_hair_strand("hs_ahoge", ahoge_pts, [0.012, 0.014, 0.010, 0.002], 0.45, hair_mat))

    obj = join_meshes(parts, "hair_short_layered", hair_mat)
    bind_mesh_to_single_bone(obj, armature_obj, "Head")
    return obj


def build_hair_long_straight(armature_obj, hair_mat):
    """海风飘逸长直发（自然避让双肩向后微扬）"""
    parts = [_create_hair_skull_cap("hl_cap", hair_mat), *_build_bangs("hl", hair_mat, "long")]
    for i in range(15):
        ang = -math.pi * 0.60 + (math.pi * 1.20 * i) / 14.0
        sx = math.sin(ang)
        sy = math.cos(ang)
        flared_z = 1.09 + abs(sx) * 0.08 + (0.028 if i % 2 == 0 else 0.0)
        pts = [
            (sx * 0.032, sy * 0.032 + 0.008, 1.718),
            (sx * 0.102, sy * 0.114 + 0.010, 1.628),
            (sx * 0.122, sy * 0.124 + 0.028, 1.465),
            (sx * 0.138, sy * 0.132 + 0.050, 1.285),
            (sx * 0.146, sy * 0.138 + 0.068, flared_z),
        ]
        widths = [0.026, 0.042, 0.044, 0.038, 0.005]
        parts.append(create_hair_strand(f"hl_back_{i}", pts, widths, 0.38, hair_mat))

    obj = join_meshes(parts, "hair_long_straight", hair_mat)
    bind_mesh_to_single_bone(obj, armature_obj, "Head")
    return obj


def build_hair_high_ponytail(armature_obj, hair_mat, tie_mat):
    """元气高马尾（饱满后扬弧线 + 双侧散落碎发 + 红色发圈）"""
    parts = [_create_hair_skull_cap("hp_cap", hair_mat), *_build_bangs("hp", hair_mat, "layered")]
    origin = (0.0, 0.112, 1.652)
    for i in range(11):
        ang = (2.0 * math.pi * i) / 11.0
        ox = math.cos(ang) * 0.026
        oz = math.sin(ang) * 0.020
        pts = [
            (origin[0] + ox * 0.35, origin[1], origin[2] + oz * 0.35),
            (origin[0] + ox * 1.45, origin[1] + 0.074, origin[2] + 0.048 + oz * 0.9),
            (origin[0] + ox * 2.15, origin[1] + 0.128, origin[2] - 0.075 + oz * 0.5),
            (origin[0] + ox * 1.95, origin[1] + 0.140, origin[2] - 0.255),
            (origin[0] + ox * 1.25, origin[1] + 0.126, origin[2] - 0.430 + (0.035 if i % 2 == 0 else 0.0)),
        ]
        widths = [0.020, 0.036, 0.038, 0.030, 0.004]
        parts.append(create_hair_strand(f"hp_tail_{i}", pts, widths, 0.45, hair_mat))

    hair_obj = join_meshes(parts, "hair_high_ponytail", hair_mat)
    tie_rings = [
        (1.634, 0.032, 0.032, 0.032, 0.115, 0.0),
        (1.652, 0.039, 0.039, 0.039, 0.118, 0.0),
        (1.670, 0.032, 0.032, 0.032, 0.115, 0.0),
    ]
    tie = create_loft_mesh("hp_tie", tie_rings, segments=16, material=tie_mat)
    hair_obj = join_meshes([hair_obj, tie], "hair_high_ponytail")
    bind_mesh_to_single_bone(hair_obj, armature_obj, "Head")
    return hair_obj


def build_hair_bob_cut(armature_obj, hair_mat):
    """温柔齐肩内扣波波头"""
    parts = [_create_hair_skull_cap("hb_cap", hair_mat), *_build_bangs("hb", hair_mat, "layered")]
    for i in range(15):
        ang = -math.pi * 0.68 + (math.pi * 1.36 * i) / 14.0
        sx = math.sin(ang)
        sy = math.cos(ang)
        pts = [
            (sx * 0.032, sy * 0.032 + 0.008, 1.718),
            (sx * 0.104, sy * 0.116 + 0.008, 1.634),
            (sx * 0.118, sy * 0.126 + 0.012, 1.535),
            (sx * 0.095, sy * 0.102 + 0.015, 1.430),
        ]
        widths = [0.026, 0.042, 0.042, 0.012]
        parts.append(create_hair_strand(f"hb_bob_{i}", pts, widths, 0.42, hair_mat))

    obj = join_meshes(parts, "hair_bob_cut", hair_mat)
    bind_mesh_to_single_bone(obj, armature_obj, "Head")
    return obj


def build_hats(armature_obj):
    straw_mat = make_material("mat_hat_straw", color=(0.92, 0.78, 0.44, 1.0), roughness=0.84)
    ribbon_mat = make_material("mat_hat_accent", color=(0.78, 0.27, 0.22, 1.0), roughness=0.72)
    cap_mat = make_material("mat_hat_navy", color=(0.17, 0.30, 0.46, 1.0), roughness=0.76)

    # 1. 航海宽檐流线草帽
    hat_rings = [
        (1.662, 0.220, 0.225, 0.220, 0.008, 0.0),
        (1.676, 0.172, 0.176, 0.172, 0.008, 0.0),
        (1.682, 0.114, 0.118, 0.122, 0.008, 0.0),
        (1.714, 0.108, 0.112, 0.116, 0.008, 0.0),
        (1.748, 0.096, 0.100, 0.104, 0.008, 0.0),
        (1.768, 0.066, 0.068, 0.072, 0.008, 0.0),
    ]
    straw = create_loft_mesh("hat_straw_main", hat_rings, segments=28, cap_bottom=False, cap_top=True, material=straw_mat)
    band_rings = [
        (1.684, 0.116, 0.120, 0.124, 0.008, 0.0),
        (1.706, 0.113, 0.117, 0.121, 0.008, 0.0),
    ]
    band = create_loft_mesh("hat_straw_band", band_rings, segments=28, cap_bottom=False, cap_top=False, material=ribbon_mat)
    straw_hat = join_meshes([straw, band], "hat_straw_hat")
    add_subsurf(straw_hat, levels=1)
    bind_mesh_to_single_bone(straw_hat, armature_obj, "Head")

    # 2. 水手贝雷/船长帽
    cap_rings = [
        (1.670, 0.106, 0.110, 0.116, 0.009, 0.0),
        (1.696, 0.126, 0.128, 0.136, 0.012, 0.010),
        (1.732, 0.134, 0.134, 0.142, 0.014, 0.014),
        (1.758, 0.094, 0.094, 0.100, 0.014, 0.012),
    ]
    cap_body = create_loft_mesh("hat_cap_main", cap_rings, segments=24, material=cap_mat)
    visor_rings = [
        (1.668, 0.094, 0.150, 0.020, -0.022, 0.0),
        (1.676, 0.090, 0.142, 0.020, -0.022, 0.0),
    ]
    visor = create_loft_mesh("hat_cap_visor", visor_rings, segments=20, material=ribbon_mat)
    captain_cap = join_meshes([cap_body, visor], "hat_captain_cap")
    add_subsurf(captain_cap, levels=1)
    bind_mesh_to_single_bone(captain_cap, armature_obj, "Head")

    return [straw_hat, captain_cap]


def build_all_hair_and_hats(armature_obj):
    hair_mat = make_material("mat_hair", color=(0.17, 0.21, 0.28, 1.0), roughness=0.56, metallic=0.04)
    tie_mat = make_material("mat_hair_tie", color=(0.82, 0.29, 0.24, 1.0), roughness=0.65)
    hairs = [
        build_hair_short_layered(armature_obj, hair_mat),
        build_hair_long_straight(armature_obj, hair_mat),
        build_hair_high_ponytail(armature_obj, hair_mat, tie_mat),
        build_hair_bob_cut(armature_obj, hair_mat),
    ]
    hats = build_hats(armature_obj)
    return hairs, hats
