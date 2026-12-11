/** Earth gravity for world bodies; the player jump keeps its separate gameplay tuning. */
export const WORLD_GRAVITY_MPS2 = 9.81;
/** Loose-item collision bounds are in world meters; positions refer to the center. */
export const WORLD_DROP_HALF_HEIGHT = 0.12;

/**
 * 浮木 (Drift) 全局可调基础参数
 * 所有数值集中在此处，方便在 Vibe Coding 迭代过程中按实际体感微调。
 */
export const GAME_CONFIG = {
  // 网格与木筏尺度（第一阶段纯木筏，无基地系统）
  BLOCK_SIZE: 1,
  LEGACY_BLOCK_SIZE: 1.5,
  SEA_LEVEL: 0,
  /** 第一阶段单木筏底盘格子上限（后续可通过科技升级解锁） */
  MAX_RAFT_TILES: 100,
  DEFAULT_SHIP_RADIUS: 8,
  DEFAULT_BASE_RADIUS: 14,

  // 角色物理与视角（随时可调）
  PLAYER_HEIGHT: 1.8,
  PLAYER_EYE_HEIGHT: 1.59,
  PLAYER_SWIM_EYE_HEIGHT: 1.22,
  PLAYER_RADIUS: 0.28,
  WALK_SPEED: 5.2,
  SPRINT_SPEED: 7.8,
  SWIM_SPEED: 3.6,
  FLY_SPEED: 11.0,
  JUMP_VELOCITY: 6.8,
  PLAYER_CONTROL_GRAVITY_MPS2: 18.0,

  // 联机与存档同步
  SERVER_TICK_RATE: 20,
  SNAPSHOT_SYNC_INTERVAL_MS: 30_000,
  MAX_SPEED_TOLERANCE: 14.0,

  // 背包骨架
  INVENTORY_SIZE: 27,
  HOTBAR_SIZE: 9,
} as const;
