import * as THREE from 'three';
import { CUP, GRILL, PURIFIER, getStationState, isStation, type BlockData } from '@drift/shared';

export function isSurvivalModel(id: string) {
  return isStation(id) || id === CUP.empty || id === CUP.salt || id === CUP.fresh || id === 'cooked_potato' || id === 'cooked_beet';
}

export function createSurvivalModel(id: string, block?: BlockData, woodTexture?: THREE.Texture) {
  const group = new THREE.Group();
  const parts: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
  function part(g: THREE.BufferGeometry, color: number, x: number, y: number, z: number,
    appearance: { map?: THREE.Texture; metalness?: number; emissive?: number; opacity?: number } = {}) {
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      color, roughness: .72, transparent: appearance.opacity !== undefined, ...appearance,
    }));
    mesh.position.set(x,y,z);
    mesh.castShadow = appearance.opacity === undefined;
    mesh.receiveShadow = true;
    group.add(mesh); parts.push(mesh);
    return mesh;
  }
  const box = (w:number,h:number,d:number,color:number,x:number,y:number,z:number,wood=false) =>
    part(new THREE.BoxGeometry(w,h,d),color,x,y,z,wood && woodTexture ? { map: woodTexture } : {});
  const food = (type: string, y:number) => {
    const beet = type.endsWith('beet');
    const cooked = type.startsWith('cooked');
    const mesh = part(new THREE.IcosahedronGeometry(.069,2), cooked ? (beet ? 0x995441 : 0xad7138)
      : (beet ? 0x8b4b59 : 0xc1a170),0,y,0);
    mesh.scale.set(beet ? .88 : 1.25,.75,.79);
    if (cooked) for (const x of [-.036,0,.036]) box(.004,.001,.065,0x654331,x,y+.048,0).rotation.y=.2;
    else if (beet) part(new THREE.CylinderGeometry(.011,.014,.033,7),0x64724a,0,y+.062,0).rotation.z=.2;
  };
  let tick: (time: number) => void = () => {};
  if (id === CUP.empty || id === CUP.salt || id === CUP.fresh) {
    const mat=0xaf936b;
    const profile=[new THREE.Vector2(0,0),new THREE.Vector2(.046,0),new THREE.Vector2(.060,.114),
      new THREE.Vector2(.055,.114),new THREE.Vector2(.042,.008),new THREE.Vector2(0,.008)];
    part(new THREE.LatheGeometry(profile,20),mat,0,-.058,0);
    part(new THREE.TorusGeometry(.057,.0045,7,20),0x947c59,0,.057,0).rotation.x=Math.PI/2;
    const handle=part(new THREE.TorusGeometry(.030,.006,7,14),mat,.062,0,0);handle.scale.y=1.2;
    if (id !== CUP.empty) part(new THREE.CylinderGeometry(.052,.052,.006,20),id === CUP.salt ? 0x48858a : 0x83c0c9,0,.034,0);
  } else if (isStation(id)) {
    const state=getStationState(block ?? {typeId:id,rotation:0,hp:80});
    for (const x of [-.26,.26]) for (const z of [-.23,.23]) box(.067,.22,.067,0x8f7056,x,.11,z,true);
    box(.62,.049,.54,0xa68a6c,0,.20,0,true);
    box(.56,.044,.46,0x615d52,0,.252,0);
    if (id===PURIFIER) {
      box(.43,.105,.37,0x8b9290,-.075,.304,0);
      box(.46,.027,.40,0xb0b1a8,-.075,.368,0).rotation.z=-.06;
      box(.042,.042,.22,0x9b9d92,.17,.322,.005);
      part(new THREE.CylinderGeometry(.105,.081,.099,16),0x9aa09b,.21,.305,-.15,{metalness:.20});
      if (state.water!=='empty') part(new THREE.CylinderGeometry(.091,.091,.008,16),
        state.water==='salt'?0x46848b:0x81bcc4,.21,.355,-.15);
    } else if (id===GRILL) {
      box(.52,.071,.43,0x514b43,0,.286,0);
      for (let i=0;i<8;i++) box(.021,.019,.388,0x7c7d72,(i-3.5)*.060,.326,0);
      if (state.food) food(state.food,.385);
    }
    if (state.burning) {
      for (const x of [-.077,.039,.115]) box(.20,.025,.035,0x705145,x,.225,0,true).rotation.y=x*7;
      const glow=part(new THREE.SphereGeometry(.07,9,6),0xb66d37,0,.239,0,{emissive:0xb6622c});glow.scale.y=.26;
      const puffs = [0,1,2].map(() => part(new THREE.SphereGeometry(.043,7,5),id===PURIFIER?0xd8dedb:0x9eaaa6,0,.39,0,{opacity:.25}));
      tick=(time)=>{
        glow.scale.x=1+Math.sin(time*11)*.14;
        for(const [i,puff] of puffs.entries()){
          const phase=(time*.55+i/3)%1;
          puff.position.set(.025*Math.sin(phase*5+i),.39+phase*.34,phase*.12);
          puff.scale.setScalar(.65+phase*1.6);
          puff.material.opacity=.24*(1-phase);
        }
      };
    }
  } else food(id,0);
  return { group, tick, halfHeight: isStation(id) ? .18 : .06, dispose: () => { for (const p of parts) { p.geometry.dispose(); p.material.dispose(); } } };
}
