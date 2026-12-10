import * as THREE from 'three';
import type { OceanRenderer } from '../../../src/engine/ocean-renderer.js';

const FIELD_WIDTH = 96;
const FIELD_PIXELS = 192;
const FOAM_STEP = 1 / 30;

const UPDATE = /* glsl */ `
uniform sampler2D uPrevious;
uniform vec2 uOrigin,uPreviousOrigin;
uniform float uTime,uDt,uScale,uChop,uReset,uWidth;
varying vec2 vUv;

void squeeze(inout vec3 j, vec2 k, float phase, float amplitude, float lean) {
  vec2 d=normalize(k);
  float s=sin(phase),c=cos(phase);
  float q=lean*amplitude*length(k)*(-s+.44*s*c);
  j+=q*vec3(d.x*d.x,d.x*d.y,d.y*d.y);
}
float compression(vec2 p) {
  float t=uTime,sea=smoothstep(.10,.93,uChop);
  float lean=.12+.94*sea;
  vec3 j=vec3(1.,0.,1.);
  squeeze(j,vec2(.14,0.),.14*p.x+1.05*t,.22*uScale,lean);
  squeeze(j,vec2(0.,.11),.11*p.y-.82*t+1.5707963,.18*uScale,lean);
  squeeze(j,vec2(.08,.09),dot(p,vec2(.08,.09))+1.45*t,.09*uScale,.42*lean);
  squeeze(j,vec2(.21,-.17),dot(p,vec2(.21,-.17))+1.9*t+1.5707963,.04*uScale,.56*lean);
  float setShape=.70+.35*sin(dot(p,vec2(.066,-.036))+.24*t)+.13*cos(dot(p,vec2(.035,.071))-.31*t);
  float warp=.51*sin(dot(p,vec2(.13,-.23))+.78*t);
  float wind=(.02+.67*sea)*setShape;
  squeeze(j,vec2(.37,.24),dot(p,vec2(.37,.24))+2.01*t+warp,wind,1.03);
  squeeze(j,vec2(-.19,.48),dot(p,vec2(-.19,.48))+2.46*t-warp*.68,wind*.59,.73);
  squeeze(j,vec2(.59,-.17),dot(p,vec2(.59,-.17))+2.69*t+warp,wind*.42,.78);
  squeeze(j,vec2(.73,.54),dot(p,vec2(.73,.54))+3.02*t,wind*.20,.56);
  return j.x*j.z-j.y*j.y;
}
void main(){
  vec2 p=uOrigin+(vUv-.5)*uWidth;
  vec2 flow=vec2(-.53,-.33)*mix(.35,1.0,uChop);
  vec2 backUv=(p-flow*uDt-uPreviousOrigin)/uWidth+.5;
  vec2 inside=step(vec2(0.),backUv)*step(backUv,vec2(1.));
  float prior=texture2D(uPrevious,backUv).r*inside.x*inside.y*(1.-uReset);
  float j=compression(p);
  float threshold=mix(.79,.62,smoothstep(.12,1.,uChop));
  float birth=(1.-smoothstep(threshold-.23,threshold,j))*smoothstep(.08,.77,uChop);
  float survived=prior*exp(-uDt*(.64+.59*(1.-birth)));
  float history=clamp(survived+(1.-survived)*(1.-exp(-uDt*4.2*birth)),0.,1.);
  gl_FragColor=vec4(history,birth,clamp(j,0.,1.),1.);
}
`;

const MATERIAL_FOAM = /* glsl */ `
    vec2 historyUv=(p-uFoamFieldOrigin)/uFoamFieldWidth+.5;
    vec2 border=abs(historyUv-.5)*2.;
    float inField=1.-smoothstep(.73,1.,max(border.x,border.y));
    vec2 fieldFoam=texture2D(uFoamHistory,historyUv).rg;
    vec2 grain=texture2D(uSurfaceNoise,(p+.4*t)*vec2(.13,.21)).ba;
    float filament=1.-smoothstep(.02,.145,abs(grain.x*.69+grain.y*.31-.53));
    float foam=fieldFoam.r*(.19+.64*filament)
      +fieldFoam.g*smoothstep(.30,.70,grain.y)*.30;
    foam=clamp(foam*inField,0.,.92);
    vec3 foamColor=mix(vec3(.31,.45,.48),vec3(.69,.82,.85),fieldFoam.g)
      *mix(.22,1.,daylight)*mix(.79,1.,nl);
    color=mix(color,foamColor,foam);
`;

/** Development comparison: analytical compression + one low-resolution persistent foam field. */
export function createJacobianWater(ocean: OceanRenderer, renderer: THREE.WebGLRenderer) {
  const material=ocean.mesh.material;
  const original=material.fragmentShader;
  const start=original.indexOf('    // Bright, torn caps');
  const end=original.indexOf('    if (!gl_FrontFacing)',start);
  if(start<0||end<0)throw new Error('Ocean foam hook not found');
  const makeTarget=()=>new THREE.WebGLRenderTarget(FIELD_PIXELS,FIELD_PIXELS,
    {type:THREE.HalfFloatType,depthBuffer:false,stencilBuffer:false,minFilter:THREE.LinearFilter,
      magFilter:THREE.LinearFilter,generateMipmaps:false});
  let read=makeTarget(),write=makeTarget();
  const origin=new THREE.Vector2(), previousOrigin=new THREE.Vector2();
  const geom=new THREE.PlaneGeometry(2,2);
  const shader=new THREE.ShaderMaterial({
    uniforms:{uPrevious:{value:read.texture},uOrigin:{value:origin},uPreviousOrigin:{value:previousOrigin},
      uTime:{value:0},uDt:{value:0},uScale:{value:1},uChop:{value:0},uWidth:{value:FIELD_WIDTH},uReset:{value:1}},
    vertexShader:'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:UPDATE,depthWrite:false,depthTest:false,
  });
  const scene=new THREE.Scene();
  const camera=new THREE.Camera();
  const quad=new THREE.Mesh(geom,shader);
  quad.frustumCulled=false;
  scene.add(quad);
  material.fragmentShader='uniform sampler2D uFoamHistory; uniform vec2 uFoamFieldOrigin; uniform float uFoamFieldWidth;\n'
    +original.slice(0,start)+MATERIAL_FOAM+original.slice(end);
  const output={value:read.texture};
  material.uniforms['uFoamHistory']=output;
  material.uniforms['uFoamFieldOrigin']={value:origin};
  material.uniforms['uFoamFieldWidth']={value:FIELD_WIDTH};
  material.needsUpdate=true;
  let lastTime=NaN,lastScale=NaN,lastChop=NaN;

  function step(time:number,dt:number,reset:boolean){
    shader.uniforms['uPrevious']!.value=read.texture;
    shader.uniforms['uTime']!.value=time;
    shader.uniforms['uDt']!.value=dt;
    shader.uniforms['uReset']!.value=reset?1:0;
    renderer.setRenderTarget(write);
    renderer.render(scene,camera);
    [read,write]=[write,read];
    previousOrigin.copy(origin);
    output.value=read.texture;
  }

  return {
    update(dt:number,time:number,sea:{waveScale:number;chop:number},_environment:unknown,view:THREE.Camera){
      const x=Math.round(view.position.x/8)*8,z=Math.round(view.position.z/8)*8;
      const moved=x!==origin.x||z!==origin.y;
      if(time===lastTime&&lastScale===sea.waveScale&&lastChop===sea.chop&&!moved)return;
      const reset=!Number.isFinite(lastTime)||Math.abs(time-lastTime)>.21
        ||Math.abs(sea.waveScale-lastScale)>.8||Math.abs(sea.chop-lastChop)>.19;
      if(!reset&&dt>0&&time-lastTime<FOAM_STEP&&!moved)return;
      origin.set(x,z);
      shader.uniforms['uScale']!.value=sea.waveScale;
      shader.uniforms['uChop']!.value=sea.chop;
      const saved=renderer.getRenderTarget();
      try{
        if(reset){
          const warm=12, interval=.105;
          for(let i=0;i<warm;i++)step(time-(warm-1-i)*interval,interval,i===0);
        }else step(time,Math.max(.001,Math.min(.10,time-lastTime)),false);
      }finally{ renderer.setRenderTarget(saved); }
      lastTime=time;lastScale=sea.waveScale;lastChop=sea.chop;
    },
    dispose(){
      material.fragmentShader=original;
      delete material.uniforms['uFoamHistory'];
      delete material.uniforms['uFoamFieldOrigin'];
      delete material.uniforms['uFoamFieldWidth'];
      material.needsUpdate=true;
      read.dispose();write.dispose();geom.dispose();shader.dispose();
    },
  };
}
