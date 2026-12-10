"""
浮木 (Drift) 自研 Blender 角色建模与多视角（含测试五官 UV）预览渲染总入口。
用法：
  /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/avatar-forge/build_avatar.py
"""
import math
import os
import sys
import tempfile
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from body_and_rig import build_base_body, create_humanoid_armature
from hair_and_hats import build_all_hair_and_hats
from mesh_utils import clear_scene
from outfits import build_bottoms, build_shoes, build_tops

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_GLB = os.path.join(REPO_ROOT, "apps", "client", "public", "assets", "models", "drift-modular-avatar.glb")
PREVIEW_DIR = os.environ.get(
    "AVATAR_PREVIEW_DIR",
    os.path.join(tempfile.gettempdir(), "drift-avatar-preview"),
)


def _attach_preview_face_texture():
    """仅用于导出 GLB 之后的本地预览渲染：绘制合成二次元五官检验 mat_face UV 精确度"""
    size = 256
    img = bpy.data.images.new("PreviewAnimeFace", width=size, height=size)
    pixels = [0.0] * (size * size * 4)

    skin = (0.98, 0.85, 0.76, 1.0)
    iris = (0.16, 0.44, 0.68, 1.0)
    pupil = (0.06, 0.14, 0.25, 1.0)
    lash = (0.12, 0.09, 0.10, 1.0)
    blush = (0.95, 0.64, 0.60, 1.0)
    mouth = (0.78, 0.36, 0.34, 1.0)

    for y in range(size):
        v = y / (size - 1)  # 0=下巴, 1=额头
        for x in range(size):
            u = x / (size - 1)  # 0=右脸颊, 1=左脸颊
            r, g, b, a = skin

            # 柔和双颊腮红
            for cx in (0.27, 0.73):
                dx = (u - cx) / 0.10
                dy = (v - 0.44) / 0.045
                d2 = dx * dx + dy * dy
                if d2 < 1.0:
                    w = (1.0 - d2) * 0.35
                    r = r * (1.0 - w) + blush[0] * w
                    g = g * (1.0 - w) + blush[1] * w
                    b = b * (1.0 - w) + blush[2] * w

            # 双眼（居中位于 v≈0.58，左右对称 u=0.32 & 0.68）
            for cx in (0.31, 0.69):
                ex = (u - cx) / 0.105
                ey = (v - 0.58) / 0.082
                # 眼白
                if ex * ex + ey * ey < 1.0:
                    r, g, b = 0.99, 0.99, 1.0
                    # 虹膜
                    ix = (u - cx) / 0.062
                    iy = (v - 0.575) / 0.068
                    if ix * ix + iy * iy < 1.0:
                        r, g, b = iris[0], iris[1], iris[2]
                        # 瞳孔
                        px = (u - cx) / 0.028
                        py = (v - 0.575) / 0.032
                        if px * px + py * py < 1.0:
                            r, g, b = pupil[0], pupil[1], pupil[2]
                        # 动漫高光点
                        hx = (u - (cx - 0.024)) / 0.018
                        hy = (v - 0.605) / 0.018
                        if hx * hx + hy * hy < 1.0:
                            r, g, b = 1.0, 1.0, 1.0
                # 上眼线/睫毛弧线
                lash_y = 0.655 - 0.032 * (ex * ex)
                if abs(ex) < 1.15 and abs(v - lash_y) < 0.013:
                    r, g, b = lash[0], lash[1], lash[2]
                # 眉毛弧线
                brow_y = 0.725 - 0.022 * (ex * ex)
                if abs(ex) < 1.05 and abs(v - brow_y) < 0.008:
                    r, g, b = 0.22, 0.19, 0.20

            # 微笑樱桃小嘴 (v≈0.31)
            mx = (u - 0.50) / 0.09
            if abs(mx) < 1.0:
                my = 0.305 + 0.018 * (mx * mx)
                if abs(v - my) < 0.009:
                    r, g, b = mouth[0], mouth[1], mouth[2]

            idx = (y * size + x) * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    img.pixels.foreach_set(pixels)
    img.pack()

    face_mat = bpy.data.materials.get("mat_face")
    if face_mat and face_mat.use_nodes:
        nt = face_mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])


def setup_preview_lighting():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.studio_light = "studio.sl"
    scene.display.shading.color_type = "TEXTURE"
    scene.render.film_transparent = False
    world = bpy.data.worlds.new("PreviewWorld")
    world.color = (0.18, 0.25, 0.33)
    scene.world = world


def render_preview(visible_names, filename, cam_loc, target_loc, lens=58, res=(768, 960)):
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            show = obj.name in visible_names
            obj.hide_viewport = not show
            obj.hide_render = not show

    scene = bpy.context.scene
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = lens
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    cam_obj.location = Vector(cam_loc)
    direction = Vector(target_loc) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    out_path = os.path.join(PREVIEW_DIR, filename)
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data)
    print(f"[avatar-forge] Rendered preview: {out_path}")


def main():
    clear_scene()

    armature, bone_defs = create_humanoid_armature()
    build_base_body(armature, bone_defs)
    build_all_hair_and_hats(armature)
    build_tops(armature, bone_defs)
    build_bottoms(armature, bone_defs)
    build_shoes(armature, bone_defs)

    for obj in bpy.data.objects:
        obj.hide_viewport = False
        obj.hide_render = False

    # 先导出干净的无内置贴图模块化 GLB（客户端按 AvatarDNA 实时贴合 Canvas 五官与染色）
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_materials="EXPORT",
        export_normals=True,
        export_texcoords=True,
    )
    size_kb = os.path.getsize(OUT_GLB) // 1024
    print(f"[avatar-forge] Exported modular GLB: {OUT_GLB} ({size_kb} KB)")

    # 挂载测试二次元五官贴图，渲染 3 套全身+特写预览图用于自检比对
    _attach_preview_face_texture()
    setup_preview_lighting()

    render_preview(
        {"body_base", "hair_short_layered", "top_sailor_shirt", "bottom_cargo_pants", "shoes_leather_boots"},
        "avatar_preview_a_sailor.png",
        cam_loc=(0.68, -2.90, 1.02),
        target_loc=(0.0, 0.0, 0.88),
    )
    render_preview(
        {"body_base", "hair_high_ponytail", "top_coastal_jacket", "bottom_pleated_skirt", "shoes_deck_sneakers"},
        "avatar_preview_b_ponytail.png",
        cam_loc=(-0.74, -2.85, 1.00),
        target_loc=(0.0, 0.0, 0.88),
    )
    render_preview(
        {"body_base", "hair_long_straight", "hat_straw_hat", "top_adventure_vest", "bottom_sailor_shorts", "shoes_deck_sneakers"},
        "avatar_preview_c_closeup.png",
        cam_loc=(0.24, -1.12, 1.56),
        target_loc=(0.0, 0.0, 1.48),
        lens=72,
        res=(768, 768),
    )


if __name__ == "__main__":
    main()
