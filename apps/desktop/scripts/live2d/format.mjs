// MOC3 4.0 section order adapted from realwandering/live2d-autorig-claude
// 9c214235, src/moc3/_layout.py. Copyright (c) 2026 henceketh, MIT (LICENSE).
// Based on PurismCore, Copyright (c) 2026 Sakura Motion Project (MIT).
export const counts = [
  "parts",
  "deformers",
  "warps",
  "rotations",
  "art_meshes",
  "parameters",
  "part_keyforms",
  "warp_keyforms",
  "rotation_keyforms",
  "art_mesh_keyforms",
  "keyform_pos",
  "key_table_idx",
  "bindings",
  "key_tables",
  "keys",
  "uvs",
  "idx",
  "masks",
  "draw_groups",
  "draw_items",
  "glues",
  "glue_info",
  "glue_keyforms",
  "keyform_mul_colors",
  "keyform_scr_colors",
  "blend_key_tables",
  "blend_bindings",
  "bs_warps",
  "bs_art_meshes",
  "bs_constraint_idx",
  "bs_constraints",
  "bs_constraint_vals",
];
export const sections = `count_info STRUCT -
canvas_info STRUCT -
part_src.id_runtime RUNTIME_PTR parts
part_src.id STR64 parts
part_src.binding_idx I32 parts
part_src.keyform_off I32 parts
part_src.key_len I32 parts
part_src.visible I32 parts
part_src.enable I32 parts
part_src.parent_part_idx I32 parts
deformer_src.id_runtime RUNTIME_PTR deformers
deformer_src.id STR64 deformers
deformer_src.binding_idx I32 deformers
deformer_src.visible I32 deformers
deformer_src.enable I32 deformers
deformer_src.parent_part_idx I32 deformers
deformer_src.parent_deformer_idx I32 deformers
deformer_src.type I32 deformers
deformer_src.local_idx I32 deformers
warp_src.binding_idx I32 warps
warp_src.keyform_off I32 warps
warp_src.key_len I32 warps
warp_src.vertex_count I32 warps
warp_src.row I32 warps
warp_src.col I32 warps
rotation_src.binding_idx I32 rotations
rotation_src.keyform_off I32 rotations
rotation_src.key_len I32 rotations
rotation_src.base_angle F32 rotations
art_mesh_src.id_runtime RUNTIME_PTR art_meshes
art_mesh_src.uv_runtime RUNTIME_PTR art_meshes
art_mesh_src.pos_idx_runtime RUNTIME_PTR art_meshes
art_mesh_src.drawable_mask_runtime RUNTIME_PTR art_meshes
art_mesh_src.id STR64 art_meshes
art_mesh_src.binding_idx I32 art_meshes
art_mesh_src.keyform_off I32 art_meshes
art_mesh_src.key_len I32 art_meshes
art_mesh_src.visible I32 art_meshes
art_mesh_src.enable I32 art_meshes
art_mesh_src.parent_part_idx I32 art_meshes
art_mesh_src.parent_deformer_idx I32 art_meshes
art_mesh_src.texture_no I32 art_meshes
art_mesh_src.drawable_flag U8 art_meshes
art_mesh_src.vertex_count I32 art_meshes
art_mesh_src.uv_off I32 art_meshes
art_mesh_src.idx_off I32 art_meshes
art_mesh_src.idx_len I32 art_meshes
art_mesh_src.mask_off I32 art_meshes
art_mesh_src.mask_len I32 art_meshes
param_src.id_runtime RUNTIME_PTR parameters
param_src.id STR64 parameters
param_src.maximum_value F32 parameters
param_src.minimum_value F32 parameters
param_src.default_value F32 parameters
param_src.repeat I32 parameters
param_src.decimal_places I32 parameters
param_src.key_table_off I32 parameters
param_src.key_table_len I32 parameters
part_key_src.draw_order F32 part_keyforms
warp_key_src.opacity F32 warp_keyforms
warp_key_src.key_pos_off I32 warp_keyforms
rotation_key_src.opacity F32 rotation_keyforms
rotation_key_src.angle F32 rotation_keyforms
rotation_key_src.origin_x F32 rotation_keyforms
rotation_key_src.origin_y F32 rotation_keyforms
rotation_key_src.scale F32 rotation_keyforms
rotation_key_src.reflect_x I32 rotation_keyforms
rotation_key_src.reflect_y I32 rotation_keyforms
art_mesh_key_src.opacity F32 art_mesh_keyforms
art_mesh_key_src.draw_order F32 art_mesh_keyforms
art_mesh_key_src.key_pos_off I32 art_mesh_keyforms
key_pos_src.xy F32 keyform_pos
key_table_idx_src.idx I32 key_table_idx
binding_src.key_table_idx_off I32 bindings
binding_src.key_table_idx_len I32 bindings
key_table_src.keys_off I32 key_tables
key_table_src.keys_len I32 key_tables
keys_src.key F32 keys
uv_src.xy F32 uvs
idx_src.idx U16 idx
mask_src.art_mesh_idx I32 masks
draw_group_src.obj_off I32 draw_groups
draw_group_src.obj_len I32 draw_groups
draw_group_src.obj_total_count I32 draw_groups
draw_group_src.max_order I32 draw_groups
draw_group_src.min_order I32 draw_groups
draw_group_obj_src.type I32 draw_items
draw_group_obj_src.idx I32 draw_items
draw_group_obj_src.self_group_idx I32 draw_items
glue_src.id_runtime RUNTIME_PTR glues
glue_src.id STR64 glues
glue_src.binding_idx I32 glues
glue_src.keyform_off I32 glues
glue_src.key_len I32 glues
glue_src.art_mesh_idx_a I32 glues
glue_src.art_mesh_idx_b I32 glues
glue_src.info_off I32 glues
glue_src.info_len I32 glues
glue_info_src.weight F32 glue_info
glue_info_src.pos_idx U16 glue_info
glue_key_src.intensity F32 glue_keyforms
warp_src.quad_transform I32 warps`
  .split("\n")
  .map((line) => line.split(" "));
