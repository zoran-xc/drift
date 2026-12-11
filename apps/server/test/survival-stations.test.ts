import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CUP, createInitialWorldSnapshot, createInitialPlayerSave, getFlotsamLoot, getStationState, getSurvivalTarget,
  migrateWorldSnapshot, type BlockData } from '@drift/shared';
import { advanceStations, interactSurvival } from '../src/systems/station-system.js';
import { advancePlayerSurvival } from '../src/systems/player-survival-system.js';
import { advancePlayerLife, findReviveTarget, reviveOnSite } from '../src/systems/player-life-system.js';
import { PlayerRoomState } from '../src/rooms/world-state.js';

function setup(typeId: string) {
  const world = createInitialWorldSnapshot({ name: '[TEST] Phase 1', worldSeed: 11 });
  const ship = world.constructs[0]!;
  const block: BlockData = { typeId, rotation: 0, hp: 80, meta: { deckMounted: true } };
  ship.blocks['1,1,0'] = block;
  const save = createInitialPlayerSave('one', 'Tester', ship);
  world.players.one = save;
  const pose = { x: 1, y: .11, z: 1, yaw: 0, pitch: -1 };
  const select = (itemId: string, count = 1) => { save.inventory[0] = { itemId, count }; };
  const use = (action: string) => interactSurvival(ship, save, pose, { action, key: '1,1,0' });
  return { world, ship, block, save, pose, select, use };
}
test('cup scoops only open water within reach, never through the deck', () => {
  const { ship, save } = setup('simple_purifier');
  const open = { x: 4, y: .2, z: 2, yaw: 0, pitch: -1.3 };
  save.inventory[0] = { itemId: CUP.empty, count: 1 };
  assert.deepEqual(getSurvivalTarget(ship, open, CUP.empty), { action: 'scoop' });
  assert.equal(getSurvivalTarget(ship, { ...open, x: 1, z: 0, pitch: -Math.PI / 2 }, CUP.empty), null);
  assert.equal(getSurvivalTarget(ship, { ...open, y: 8 }, CUP.empty), null);
  assert.equal(interactSurvival(ship, save, open, { action: 'scoop' }), true);
  assert.equal(save.inventory[0]?.itemId, CUP.salt);
});
test('authoritative purifier: add water and one plank, save progress, then only one cup is served', () => {
  const r = setup('simple_purifier');
  r.select(CUP.salt);
  assert.equal(interactSurvival(r.ship, r.save, { ...r.pose, yaw: Math.PI }, { action: 'pour', key:'1,1,0' }), false);
  assert.equal(r.use('pour'), true);
  assert.equal(r.save.inventory[0]?.itemId, CUP.empty);
  for (let i=0;i<r.save.inventory.length;i++) if (r.save.inventory[i]?.itemId === 'plank') r.save.inventory[i]=null;
  assert.equal(r.use('fuel'), false);
  r.save.inventory[12] = { itemId:'plank',count:3 };
  assert.equal(r.use('fuel'), true);
  assert.equal(r.save.inventory[12]?.count, 2);
  assert.equal(r.save.inventory[0]?.itemId, CUP.empty);
  assert.equal(r.use('fuel'), false);
  assert.equal(advanceStations(r.ship, 17), false);
  r.select(CUP.empty);
  const restored = migrateWorldSnapshot(JSON.parse(JSON.stringify(r.world)));
  const ship = restored.constructs[0]!;
  assert.equal(getStationState(ship.blocks['1,1,0']!).progress, 17);
  assert.equal(restored.players.one?.inventory[0]?.itemId, CUP.empty);
  assert.equal(advanceStations(ship, 27.99), false);
  assert.equal(advanceStations(ship, .02), true);
  const use = (save: typeof r.save) => interactSurvival(ship, save, r.pose, { action:'fill', key:'1,1,0' });
  assert.equal(use(restored.players.one!), true);
  assert.equal(restored.players.one?.inventory[0]?.itemId, CUP.fresh);
  assert.equal(use(r.save), false);
  assert.equal(getStationState(ship.blocks['1,1,0']!).water, 'empty');
});
test('grill preserves residual fuel for the second food and refuses to swallow food if inventory is full', () => {
  const r=setup('simple_grill');
  r.select('plank',2); assert(r.use('fuel'));
  r.select('raw_potato',2); assert(r.use('load'));
  assert.equal(advanceStations(r.ship,24.9),false);
  assert.equal(advanceStations(r.ship,.1),true);
  assert.equal(getStationState(r.block).food,'cooked_potato');
  for (let i=0;i<r.save.inventory.length;i++) r.save.inventory[i]={itemId:'plastic',count:20};
  assert.equal(r.use('take'),false); assert.equal(getStationState(r.block).food,'cooked_potato');
  r.save.inventory[0]=null; assert(r.use('take'));
  assert.equal(r.save.inventory[0]?.itemId,'cooked_potato');
  assert.equal(advanceStations(r.ship,60),false);
  assert.equal(getStationState(r.block).fuel,25);
  r.select('raw_beet',1); assert(r.use('load'));
  assert(advanceStations(r.ship,25));
  assert.equal(getStationState(r.block).food,'cooked_beet');
  assert.equal(getStationState(r.block).fuel,0);
});
test('every large kind yields scrap over a seed set; sofa provides reclaimed wood and plastic', () => {
  for (const kind of ['barrel','cargo-crate','long-crate','drift-sofa','leafy-trunk'] as const) {
    const results=Array.from({length:80},(_,i)=>getFlotsamLoot(kind,i,'flotsam:7:'+i));
    assert(results.some(xs=>xs.some(x=>x.itemId==='scrap')), kind);
    if (kind==='drift-sofa') assert(results.every(xs=>['plank','plastic'].every(id=>xs.some(x=>x.itemId===id))));
  }
});
test('moving sprint increases metabolism; downed timer expires and ground rescue uses reduced vitals', () => {
  const brisk=Object.assign(new PlayerRoomState(), { moving:true, sprinting:true });
  advancePlayerSurvival(brisk,'standard',60,-50);
  assert.ok(Math.abs(brisk.thirst-(100-60/18*1.7))<1e-6);
  assert.ok(Math.abs(brisk.hunger-(100-60/27*1.5))<1e-6);
  const target=Object.assign(new PlayerRoomState(), { life:'downed' as const, hp:0, hunger:4, thirst:7, downedSeconds:60, userId:'a' });
  const partner=Object.assign(new PlayerRoomState(), { userId:'b' });
  assert.equal(findReviveTarget(partner,[target]),target);
  reviveOnSite(target);
  assert.deepEqual([target.hp,target.hunger,target.thirst,target.life],[35,20,20,'alive']);
  target.hp=0;
  const connected=new Set(['a','b']);
  advancePlayerLife([target,partner],connected,()=>{},.1);
  assert.equal(target.life,'downed');
  advancePlayerLife([target,partner],connected,()=>{},60);
  assert.equal(target.life,'dead');
});
