// @drift/shared 统一导出入口
// 遵循 AGENTS.md：此包保持零外部运行时依赖，仅导出类型、数据注册表、协议与纯世界工具函数。

export * from './config/game-config.js';
export * from './config/version.js';
export * from './config/settings.js';
export * from './types/world.js';
export * from './types/auth.js';
export * from './types/avatar.js';
export * from './protocol/messages.js';
export * from './protocol/room-recovery.js';
export * from './registries/items.js';
export * from './registries/water-materials.js';
export * from './registries/blocks.js';
export * from './world/ocean.js';
export * from './world/ocean-calendar.js';
export * from './world/ocean-current.js';
export * from './world/survival.js';
export * from './world/room-clock.js';
export * from './world/buoyancy.js';
export * from './world/construct-buoyancy.js';
export * from './world/flotsam.js';
export * from './world/floating-salvage.js';
export * from './world/flotsam-spawn.js';
export * from './world/world-drop.js';
export * from './world/raft-collision.js';
export * from './world/raft-stand.js';
export * from './world/ship-core.js';
export * from './world/player-physics.js';
export * from './world/terrain.js';
export * from './world/factory.js';
export * from './world/raft-building.js';
export * from './world/raft-furniture.js';
export * from './registries/crafting-recipes.js';
export * from './registries/raft-build-catalog.js';
export * from './world/raft-construction-geometry.js';

export * from './types/account-character.js';
export * from './world/survival-stations.js';
