import * as THREE from 'three';

const VERTEX = /* glsl */ `
uniform float uTime,uWaveScale,uChop,uPixelRatio;
attribute vec3 aSeed;
varying float vAlpha,vSeed;

void main() {
  vec3 base=(modelMatrix*vec4(position,1.)).xyz;
  float lifetime=mix(1.25,2.55,aSeed.y);
  float cycle=mix(3.7,6.5,aSeed.z);
  float age=mod(uTime+aSeed.x*21.,cycle);
  float emit=uTime-age;
  vec2 uv=base.xz;
  float wind=dot(uv,vec2(.37,.24))+2.01*emit+.51*sin(dot(uv,vec2(.13,-.23))+.78*emit);
  float swell=.22*sin(.14*uv.x+1.05*emit)+.18*cos(.11*uv.y-.82*emit)
       +.09*sin(dot(uv,vec2(.08,.09))+1.45*emit)+.04*cos(dot(uv,vec2(.21,-.17))+1.9*emit);
  float seaPower=smoothstep(.1,.93,uChop);
  float lift=swell*uWaveScale+(.02+.67*seaPower)
    *(.70+.28*sin(dot(uv,vec2(.066,-.036))+.24*emit)+.13*cos(dot(uv,vec2(.035,.071))-.31*emit))
    *(sin(wind)+.46*uChop*(sin(wind)*sin(wind)-.5));
  float lifetimeFade=1.-smoothstep(lifetime*.70,lifetime,age);
  float trigger=smoothstep(.48,.90,sin(wind))*smoothstep(.38,1.27,lift);
  vec2 blow=vec2(-1.12,-.72)+vec2(aSeed.x-.5,aSeed.y-.5)*1.8;
  base.xz+=blow*age;
  float launch=mix(.69,1.6,aSeed.z);
  base.y=lift+.14+max(0.,launch*age-.55*age*age);
  vec4 eye=viewMatrix*vec4(base,1.);
  float dist=-eye.z;
  gl_Position=projectionMatrix*eye;
  float size=mix(.22,.65,aSeed.z)+age*mix(.08,.25,aSeed.x);
  gl_PointSize=clamp(380.*uPixelRatio*size/max(5.,dist),1.,26.);
  vAlpha=lifetimeFade*trigger*smoothstep(.54,.95,uChop)*(1.-smoothstep(32.,97.,dist))
     *smoothstep(.015,.17,age)*mix(.24,.49,aSeed.y);
  if (dist < 0.2 || vAlpha < .003) gl_Position=vec4(2.,2.,2.,1.);
  vSeed=aSeed.y;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha,vSeed;
void main() {
  vec2 p=2.*gl_PointCoord-1.;
  float r=length(vec2(p.x,p.y*mix(1.0,1.52,vSeed)));
  float edge=1.-smoothstep(.04,.98,r);
  gl_FragColor=vec4(uColor,edge*edge*vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function sample(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

export class OceanSpray extends THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  public constructor() {
    const width = 27;
    const points = new Float32Array(width * width * 3);
    const seeds = new Float32Array(points.length);
    for (let i = 0; i < width * width; i++) {
      const p = i * 3;
      points[p] = (i % width - width * 0.5 + sample(i * 5 + 1)) * 6.5;
      points[p + 2] = (Math.floor(i / width) - width * 0.5 + sample(i * 5 + 2)) * 6.5;
      for (let c = 0; c < 3; c++) seeds[p + c] = sample(i * 5 + 3 + c);
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.BufferAttribute(points, 3));
    mesh.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    super(mesh, new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uWaveScale: { value: 1 }, uChop: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uColor: { value: new THREE.Color(0xdde9e4) },
      },
      vertexShader: VERTEX, fragmentShader: FRAGMENT, depthWrite: false, transparent: true,
    }));
    this.name = 'breaking-water-spray';
    this.frustumCulled = false;
    this.visible = false;
  }

  public update(time: number, waveScale: number, chop: number, night: number): void {
    this.visible = chop > 0.54;
    if (!this.visible) return;
    this.material.uniforms['uTime']!.value = time;
    this.material.uniforms['uWaveScale']!.value = waveScale;
    this.material.uniforms['uChop']!.value = chop;
    (this.material.uniforms['uColor']!.value as THREE.Color)
      .setRGB(.73 - .43 * night, .83 - .45 * night, .81 - .40 * night);
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
