"""
构建写实修长二次元比例（头身比 ~1:6.65，总高 1.70m）通用素体与 18 根标准 Humanoid 骨骼。
采用自然下垂 45° A-Pose，肩颈/腰臀过渡圆润无接缝，正面人脸展开精准 UV 映射（mat_face）。
"""
import math
import bpy
from mathutils import Vector
from mesh_utils import (
    add_subsurf,
    bind_mesh_by_bone_distances,
    create_loft_mesh,
    create_shoe_last,
    create_tube_along_points,
    join_meshes,
    make_material,
    set_smooth,
)


def create_humanoid_armature():
    """创建 18 根标准 Humanoid 骨骼（自然 45° A-Pose，极佳肩袖变形）"""
    arm_data = bpy.data.armatures.new("DriftAvatarRig")
    arm_obj = bpy.data.objects.new("DriftAvatarRig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    # (head, tail, parent) — Blender Z-up, -Y forward, +X character left
    specs = {
        "Hips": ((0.0, 0.0, 0.87), (0.0, 0.0, 0.99), None),
        "Spine": ((0.0, 0.0, 0.99), (0.0, 0.0, 1.15), "Hips"),
        "Chest": ((0.0, 0.0, 1.15), (0.0, 0.0, 1.355), "Spine"),
        "Neck": ((0.0, 0.0, 1.355), (0.0, -0.004, 1.45), "Chest"),
        "Head": ((0.0, -0.004, 1.45), (0.0, -0.004, 1.705), "Neck"),
        # 左侧 (+X) — 45° 自然下垂 A-Pose
        "LeftShoulder": ((0.048, 0.0, 1.33), (0.154, 0.0, 1.326), "Chest"),
        "LeftUpperArm": ((0.154, 0.0, 1.326), (0.312, 0.014, 1.115), "LeftShoulder"),
        "LeftLowerArm": ((0.312, 0.014, 1.115), (0.445, -0.012, 0.905), "LeftUpperArm"),
        "LeftHand": ((0.445, -0.012, 0.905), (0.508, -0.024, 0.818), "LeftLowerArm"),
        # 右侧 (-X)
        "RightShoulder": ((-0.048, 0.0, 1.33), (-0.154, 0.0, 1.326), "Chest"),
        "RightUpperArm": ((-0.154, 0.0, 1.326), (-0.312, 0.014, 1.115), "RightShoulder"),
        "RightLowerArm": ((-0.312, 0.014, 1.115), (-0.445, -0.012, 0.905), "RightUpperArm"),
        "RightHand": ((-0.445, -0.012, 0.905), (-0.508, -0.024, 0.818), "RightLowerArm"),
        # 左腿 (+X)
        "LeftUpperLeg": ((0.082, 0.0, 0.855), (0.084, -0.006, 0.46), "Hips"),
        "LeftLowerLeg": ((0.084, -0.006, 0.46), (0.084, 0.010, 0.078), "LeftUpperLeg"),
        "LeftFoot": ((0.084, 0.010, 0.078), (0.084, -0.105, 0.022), "LeftLowerLeg"),
        # 右腿 (-X)
        "RightUpperLeg": ((-0.082, 0.0, 0.855), (-0.084, -0.006, 0.46), "Hips"),
        "RightLowerLeg": ((-0.084, -0.006, 0.46), (-0.084, 0.010, 0.078), "RightUpperLeg"),
        "RightFoot": ((-0.084, 0.010, 0.078), (-0.084, -0.105, 0.022), "RightLowerLeg"),
    }

    edit_bones = {}
    bone_defs = {}
    for bname, (head, tail, parent_name) in specs.items():
        eb = arm_data.edit_bones.new(bname)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        edit_bones[bname] = eb
        bone_defs[bname] = (Vector(head), Vector(tail))

    for bname, (_, _, parent_name) in specs.items():
        if parent_name:
            edit_bones[bname].parent = edit_bones[parent_name]

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj, bone_defs


def _build_anime_head_mesh(skin_mat, face_mat):
    """
    精致二次元头型（饱满颅顶 + 柔和 V 颌线 + 微微扁平正面面片 + 秀气鼻尖），
    正面区域分配 mat_face 并展开精准对称 UV，供客户端 2D Canvas 自由组合五官。
    """
    rings = [
        (1.448, 0.018, 0.016, 0.012, -0.050, 0.0),  # 柔和尖下巴
        (1.462, 0.042, 0.038, 0.026, -0.040, 0.0),  # 下颌尖
        (1.484, 0.066, 0.062, 0.046, -0.024, 0.0),  # 下颌弧线
        (1.512, 0.082, 0.082, 0.070, -0.010, 0.0),  # 脸颊下部
        (1.546, 0.090, 0.092, 0.090, -0.001, 0.0),  # 颧骨/中脸
        (1.582, 0.092, 0.094, 0.102, 0.005, 0.0),   # 眼眶平带
        (1.618, 0.092, 0.092, 0.106, 0.008, 0.0),   # 额头
        (1.654, 0.085, 0.084, 0.100, 0.008, 0.0),   # 额顶
        (1.684, 0.068, 0.066, 0.080, 0.007, 0.0),   # 头冠
        (1.704, 0.036, 0.036, 0.044, 0.005, 0.0),   # 头顶收口
    ]
    head = create_loft_mesh(
        "head_sculpt",
        rings,
        segments=32,
        cap_bottom=True,
        cap_top=True,
        material=skin_mat,
        front_flatten=0.65,
    )

    # 塑造小巧秀气鼻梁（不影响眼部平面贴图）
    for v in head.data.vertices:
        if v.co.y < -0.055 and abs(v.co.x) < 0.019 and 1.522 < v.co.z < 1.564:
            t_x = 1.0 - abs(v.co.x) / 0.019
            t_z = math.sin(((v.co.z - 1.522) / 0.042) * math.pi)
            v.co.y -= 0.011 * (t_x ** 1.7) * (t_z ** 1.4)

    add_subsurf(head, levels=1)

    head.data.materials.append(face_mat)
    uv_layer = head.data.uv_layers.new(name="UVMap")

    # 脸部 UV 边界：x in [-0.084, 0.084] -> u in [0, 1], z in [1.450, 1.636] -> v in [0, 1]
    u_half = 0.084
    z_min = 1.450
    z_max = 1.636

    for poly in head.data.polygons:
        c = poly.center
        is_front_face = c.y < -0.025 and abs(c.x) < u_half and z_min <= c.z <= z_max
        poly.material_index = 1 if is_front_face else 0
        for loop_idx in poly.loop_indices:
            vco = head.data.vertices[head.data.loops[loop_idx].vertex_index].co
            u = max(0.0, min(1.0, (vco.x + u_half) / (2.0 * u_half)))
            v = max(0.0, min(1.0, (vco.z - z_min) / (z_max - z_min)))
            uv_layer.data[loop_idx].uv = (u, v)

    # 贴合小巧双耳
    ears = []
    for side in (-1.0, 1.0):
        ear_pts = [
            (Vector((side * 0.088, 0.008, 1.526)), 0.010, 0.007),
            (Vector((side * 0.100, 0.014, 1.548)), 0.014, 0.009),
            (Vector((side * 0.095, 0.016, 1.572)), 0.012, 0.008),
        ]
        ears.append(create_tube_along_points(f"ear_{side}", ear_pts, segments=10, material=skin_mat))

    return head, ears


def build_base_body(armature_obj, bone_defs):
    """构建修长自然、肩腰臀流线优美的通用裸素体"""
    skin_mat = make_material("mat_skin", color=(0.98, 0.85, 0.76, 1.0), roughness=0.68, metallic=0.0)
    face_mat = make_material("mat_face", color=(0.98, 0.85, 0.76, 1.0), roughness=0.62, metallic=0.0)

    # 1. 躯干 + 纤细腰线 + 自然斜方肌肩颈
    torso_rings = [
        (0.795, 0.092, 0.068, 0.078, 0.005, 0.0),   # 盆底
        (0.845, 0.136, 0.086, 0.106, 0.005, 0.0),   # 臀部曲线
        (0.905, 0.138, 0.086, 0.100, 0.002, 0.0),   # 髋骨
        (0.975, 0.114, 0.076, 0.082, -0.001, 0.0),  # 下腰收束
        (1.045, 0.098, 0.070, 0.074, -0.002, 0.0),  # 纤细自然腰线
        (1.125, 0.114, 0.080, 0.082, -0.002, 0.0),  # 肋下
        (1.205, 0.134, 0.100, 0.090, -0.004, 0.0),  # 胸廓弧度
        (1.275, 0.146, 0.088, 0.088, -0.001, 0.0),  # 锁骨下
        (1.332, 0.154, 0.068, 0.074, 0.002, 0.0),   # 肩线
        (1.366, 0.092, 0.052, 0.056, 0.001, 0.0),   # 柔顺斜方肌
        (1.400, 0.044, 0.043, 0.046, -0.002, 0.0),  # 纤细脖颈
        (1.452, 0.042, 0.042, 0.044, -0.004, 0.0),  # 颈顶
        (1.495, 0.040, 0.040, 0.040, -0.005, 0.0),  # 嵌入头颅内部防转头露缝
    ]
    torso = create_loft_mesh("body_torso", torso_rings, segments=28, cap_bottom=True, cap_top=True, material=skin_mat)
    add_subsurf(torso, levels=1)

    # 2. 双臂与双腿（起点完全嵌入肩/髋内部，彻底消除接缝台阶）
    limbs = []
    for side in (-1.0, 1.0):
        arm_pts = [
            (Vector((side * 0.112, 0.002, 1.318)), 0.048, 0.050),  # 嵌入肩窝内部平滑过渡
            (Vector((side * 0.158, 0.003, 1.320)), 0.046, 0.047),  # 圆润三角肌
            (Vector((side * 0.238, 0.010, 1.215)), 0.039, 0.040),  # 上臂中段
            (Vector((side * 0.312, 0.014, 1.115)), 0.034, 0.035),  # 手肘
            (Vector((side * 0.382, 0.002, 1.008)), 0.033, 0.033),  # 前臂
            (Vector((side * 0.444, -0.012, 0.908)), 0.023, 0.020), # 纤细手腕
            (Vector((side * 0.478, -0.018, 0.862)), 0.028, 0.015), # 手掌
            (Vector((side * 0.514, -0.025, 0.812)), 0.020, 0.009), # 收拢指尖
        ]
        limbs.append(create_tube_along_points(f"body_arm_{side}", arm_pts, segments=16, material=skin_mat))

        thumb_pts = [
            (Vector((side * 0.456, -0.022, 0.888)), 0.010, 0.009),
            (Vector((side * 0.464, -0.044, 0.858)), 0.008, 0.008),
            (Vector((side * 0.470, -0.054, 0.838)), 0.006, 0.005),
        ]
        limbs.append(create_tube_along_points(f"body_thumb_{side}", thumb_pts, segments=8, material=skin_mat))

        # 修长流畅双腿
        leg_pts = [
            (Vector((side * 0.068, 0.002, 0.895)), 0.068, 0.072),  # 嵌入骨盆内部
            (Vector((side * 0.082, 0.0, 0.835)), 0.069, 0.074),    # 大腿根
            (Vector((side * 0.084, -0.004, 0.68)), 0.060, 0.064),  # 大腿中
            (Vector((side * 0.084, -0.006, 0.46)), 0.044, 0.048),  # 膝盖
            (Vector((side * 0.084, 0.008, 0.34)), 0.048, 0.052),   # 小腿肚弧度
            (Vector((side * 0.084, 0.010, 0.20)), 0.036, 0.039),   # 小腿下收
            (Vector((side * 0.084, 0.010, 0.078)), 0.030, 0.032),  # 纤细脚踝
            (Vector((side * 0.084, 0.006, 0.028)), 0.032, 0.034),
        ]
        limbs.append(create_tube_along_points(f"body_leg_{side}", leg_pts, segments=16, material=skin_mat))

        # 平底自然赤足
        foot_slices = [
            (0.034, 0.030, 0.004, 0.046),
            (-0.015, 0.034, 0.002, 0.046),
            (-0.075, 0.037, 0.002, 0.034),
            (-0.122, 0.032, 0.003, 0.024),
            (-0.138, 0.018, 0.006, 0.017),
        ]
        limbs.append(create_shoe_last(f"body_foot_{side}", side, side * 0.084, foot_slices, segments=14, material=skin_mat))

    head, ears = _build_anime_head_mesh(skin_mat, face_mat)
    body_obj = join_meshes([head, torso, *ears, *limbs], "body_base")
    set_smooth(body_obj)

    bind_mesh_by_bone_distances(body_obj, armature_obj, bone_defs, max_influences=3, softness=0.075)
    return body_obj
