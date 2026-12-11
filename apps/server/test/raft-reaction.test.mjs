import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStarterShipConstruct, GAME_CONFIG, RAFT_DECK_TOP_Y } from '@drift/shared';
import { detectRaftImpact, RaftReaction } from '../dist/systems/raft-reaction-system.js';

const requested = (p, hit) => ({ ...p, yaw: 0, pitch: 0, moving: true, sprinting: false, seq: 1, raftContact: hit });

test('jump presses the deck down, a head bump lifts it and remote/free-water reports are ignored', () => {
  const raft = createStarterShipConstruct();
  const feet = { x: 0, y: RAFT_DECK_TOP_Y, z: 0, posture:'stand' };
  const jump = { ...feet, y: feet.y + .23, posture:'jump' };
  const response = new RaftReaction();
  const hit = detectRaftImpact(raft, feet, jump, requested(jump), .05);
  assert.equal(hit.kind, 'jump');
  response.hit(raft, feet, hit, 0);
  const dip=response.step(raft,[],.05).motion;
  assert.ok(dip.heave < 0 && dip.heave >= -.07);
  assert.equal(dip.x, 0);
  const swimmer = { x: 0, y: -1.915, z: 0, posture:'swim' };
  const head = detectRaftImpact(raft, swimmer, swimmer, requested(swimmer, {x:0,y:2,z:0}), .05);
  assert.equal(head?.kind,'head');
  const lifted = new RaftReaction();
  lifted.hit(raft, swimmer, head, 0);
  assert.ok(lifted.step(raft,[],.05).motion.heave > 0);
  const far = { ...swimmer,x:4 };
  assert.equal(detectRaftImpact(raft, far, far, requested(far,{x:0,y:3,z:0}),.05),null);
});

test('a light raft moves centimeters, carries riders, and does not sail into another swimmer', () => {
  const raft=createStarterShipConstruct();
  const swimmer={x:-.831,y:-1.10,z:0,posture:'swim'};
  const rider={x:.5,y:.11,z:.5,posture:'stand'};
  const hit=detectRaftImpact(raft,swimmer,swimmer,requested(swimmer,{x:3,y:0,z:0}),.05);
  assert.equal(hit?.kind,'side');
  const response=new RaftReaction();
  response.hit(raft,swimmer,hit,1);
  const first=response.step(raft,[rider,swimmer],.05);
  assert.ok(first.dx>0);
  assert.deepEqual(first.riders,[rider]);
  for(let n=0;n<40;n++)response.step(raft,[],.05);
  assert.ok(raft.origin.x>0 && raft.origin.x<.14);
  const large=createStarterShipConstruct();
  for(let n=2;n<=15;n++)large.blocks[`${n},0,0`]={typeId:'foundation',hp:100,rotation:0};
  const rigid=new RaftReaction();
  rigid.hit(large,swimmer,hit,0);
  assert.equal(rigid.step(large,[],.05).dx,0);
  const blocked=createStarterShipConstruct();
  const other={...swimmer,x:1.5 + GAME_CONFIG.PLAYER_RADIUS + .006};
  const small=new RaftReaction();
  small.hit(blocked,swimmer,hit,0);
  assert.equal(small.step(blocked,[other],.05).dx,0);
});
