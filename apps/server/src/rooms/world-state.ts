import { ArraySchema, MapSchema, Schema, defineTypes } from '@colyseus/schema';
import { RAFT_DECK_TOP_Y, type DropPhase, type FlotsamKind, type PlayerLife, type PlayerPosture } from '@drift/shared';

export class PlayerRoomState extends Schema {
  userId = '';
  username = '';
  isHost = false;
  joinedAt = 0;
  x = 0.75;
  y = RAFT_DECK_TOP_Y;
  z = 0.75;
  yaw = 0;
  pitch = 0;
  posture: PlayerPosture = 'stand';
  hp = 100;
  hunger = 100;
  thirst = 100;
  oxygen = 100;
  headUnderwater = false;
  life: PlayerLife = 'alive';
  carriedBy = '';
  downedSeconds = 0;
  reviveProgress = 0;
  lifeEpoch = 0;
  moving = false;
  sprinting = false;
  selectedHotbar = 0;
  avatarDnaJson = '';
  fov?: number;
  aspect?: number;
  eyeHeight?: number;
  hookPhase = '';
  hookX = 0;
  hookY = 0;
  hookZ = 0;
  hookHasCatch = false;
}

defineTypes(PlayerRoomState, {
  userId: 'string',
  username: 'string',
  isHost: 'boolean',
  joinedAt: 'number',
  x: 'number',
  y: 'number',
  z: 'number',
  yaw: 'number',
  pitch: 'number',
  posture: 'string',
  hp: 'number',
  life: 'string',
  carriedBy: 'string',
  lifeEpoch: 'number',
  moving: 'boolean',
  sprinting: 'boolean',
  selectedHotbar: 'number',
  avatarDnaJson: 'string',
  hunger: 'number',
  thirst: 'number',
  oxygen: 'number',
  hookPhase: 'string',
  hookX: 'number',
  hookY: 'number',
  hookZ: 'number',
  downedSeconds: 'number',
  reviveProgress: 'number',
  hookHasCatch: 'boolean',
});

export class FlotsamRoomState extends Schema {
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  kind: FlotsamKind = 'plank';
  active = true;
  generation = 0;
  surfaceOffset = 0;
  emerging = false;
  respawnAt = 0;
  outsideSince?: number;
  passingShipId?: string;
}

defineTypes(FlotsamRoomState, {
  x: 'number',
  z: 'number',
  kind: 'string',
  active: 'boolean',
  generation: 'number',
  surfaceOffset: 'number',
  emerging: 'boolean',
});

export class WorldDropState extends Schema {
  id = '';
  itemId = '';
  count = 1;
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vz = 0;
  vy = 0;
  phase: DropPhase = 'air';
  onRaft = false;
  createdAt = 0;
  waterImpactAt = 0;
  waterImpactSpeed = 0;
  boxed?: boolean;
  // Runtime-only owner for the post-release pickup grace; it is never sent to clients or saved.
  throwerId?: string;
  // Private server metadata, delivered only with the next owner's inventory sync.
  durability?: number;
}

defineTypes(WorldDropState, {
  id: 'string',
  itemId: 'string',
  count: 'number',
  x: 'number',
  y: 'number',
  z: 'number',
  onRaft: 'boolean',
  createdAt: 'number',
  phase: 'string',
  waterImpactAt: 'number',
  waterImpactSpeed: 'number',
  boxed: 'boolean',
});

export class WorldRoomState extends Schema {
  roomCode = '';
  worldId = '';
  worldName = '';
  worldSeed = 0;
  hostUserId = '';
  players = new MapSchema<PlayerRoomState>();
  drops = new MapSchema<WorldDropState>();
  flotsam = new ArraySchema<FlotsamRoomState>();
}

defineTypes(WorldRoomState, {
  roomCode: 'string',
  worldId: 'string',
  worldName: 'string',
  worldSeed: 'number',
  hostUserId: 'string',
  players: { map: PlayerRoomState },
  drops: { map: WorldDropState },
  flotsam: [FlotsamRoomState],
});
