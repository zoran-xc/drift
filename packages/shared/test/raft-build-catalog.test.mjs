import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RAFT_BUILD_CATALOG,RAFT_BUILD_CATEGORIES,createStarterShipConstruct,getRaftBuildPlan,getRaftConstructionKey,
  getRaftBuildEntry,getRaftBlockMaxHp,getRaftStructureVolumes,isPositionOverRaft,isSupportedByRaft,normalizePontoonSupport} from '../dist/index.js';

test('every displayed construct has a real recipe, a valid mount and a snap plan',()=>{
  const ids=new Set(RAFT_BUILD_CATALOG.map(e=>e.id));
  assert.equal(ids.size,86);
  assert.equal(RAFT_BUILD_CATEGORIES.length,7);
  for(const e of RAFT_BUILD_CATALOG){
    const ship=createStarterShipConstruct();
    const tile={gx:1,gz:1,gy:0};
    if(e.shape==='deck'||e.shape==='tri-deck')tile.gx=2;
    if(e.category==='roof'||e.shape==='floor'||e.shape==='tri-floor'||e.shape.includes('beam')){
      tile.gy=2;
      ship.blocks['1,0,1,post']={typeId:'build_post_wood',rotation:0,hp:100};
    }
    const target={...tile,kind:'construct',blockId:e.id,rotation:0};
    const player={x:2.2,y:.11,z:2.08};
    const plan=getRaftBuildPlan(ship,target,player,'tool_hammer');
    assert.ok(plan,e.id);
    assert.equal(plan.key,getRaftConstructionKey(e,tile.gx,tile.gy,tile.gz,0));
    assert.deepEqual(plan.costs,e.costs);
    ship.blocks[plan.key]={typeId:plan.blockId,rotation:0,hp:100};
    assert.equal(getRaftBuildPlan(ship,target,player,'tool_hammer'),null);
  }
});
test('anchoring, edge occupancy, triangle cut, and reinforcement are independent',()=>{
  const ship=createStarterShipConstruct();
  const player={x:2,y:.11,z:1};
  const floatingFloor={kind:'construct',gx:2,gy:2,gz:1,rotation:0,blockId:'build_floor_wood'};
  assert.equal(getRaftBuildPlan(ship,floatingFloor,player,'tool_hammer'),null);
  assert.equal(getRaftConstructionKey(getRaftBuildEntry('build_wall_wood'),1,0,1,2),'1,0,2,edge-x');
  const start={typeId:'build_tri-deck_wood',rotation:0,hp:100};
  ship.blocks['2,0,1']=start;
  assert.equal(isPositionOverRaft(ship,2.3,1.30,0),false);
  assert.equal(isPositionOverRaft(ship,1.7,.70,0),true);
  assert.equal(getRaftBlockMaxHp({...start,meta:{reinforced:true}}),130);
  const door={typeId:'build_door_wood',rotation:0,hp:100};
  assert.equal(getRaftStructureVolumes('1,0,2,edge-x',door,1).length,1);
  assert.equal(getRaftStructureVolumes('1,0,2,edge-x',{...door,meta:{open:true}},1).length,3);
  ship.blocks['1,2,1,surface']={typeId:'build_floor_wood',rotation:0,hp:100};
  assert.equal(isSupportedByRaft(ship,{x:1,y:2.11,z:1}),true);
});
test('legacy starter support migrates once without reinstalling deliberately removed pontoons',()=>{
  const ship=createStarterShipConstruct();
  delete ship.pontoonSupportVersion;
  for(const b of Object.values(ship.blocks)) delete b.pontoons;
  const saved=normalizePontoonSupport(ship);
  assert.equal(Object.values(saved.blocks).filter(b=>b.pontoons===3).length,2);
  for(const b of Object.values(saved.blocks)) delete b.pontoons;
  assert.equal(normalizePontoonSupport(saved),saved);
  assert.equal(Object.values(saved.blocks).some(b=>b.pontoons),false);
});
