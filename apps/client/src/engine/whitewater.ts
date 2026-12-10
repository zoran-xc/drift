export const WHITEWATER = /* glsl */ `
float foamHash(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * vec3(.1031, .11369, .13787));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

float foamNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(foamHash(i), foamHash(i+vec2(1,0)), f.x),
             mix(foamHash(i+vec2(0,1)), foamHash(i+vec2(1,1)), f.x), f.y);
}

vec2 foamLayers(vec2 p, float t, vec2 current, float detail) {
  // Two scales of drifting foam, with a third scale only visible from nearby.
  p -= (.42*current + vec2(.18,-.11))*t;
  float body = foamNoise(p*.38 + vec2(.033,-.021)*t);
  vec2 q = mat2(.83,.56,-.56,.83)*p;
  float tears = foamNoise(q*1.31 + vec2(2.3*body,.12*t));
  float grains = .5;
  if (detail > .01) {
    grains = mix(.5, foamNoise(q*4.5 + vec2(3.4*tears,-.24*t)), detail);
  }
  return vec2(body, .67*tears + .33*grains);
}
`;

export const SPRAY_VERTEX_INPUT = /* glsl */ `
#ifdef DRIFT_BREAKING_SPRAY
attribute float aLane;
uniform float uSprayPixels, uFoamClock;
varying float vDroplet;
${WHITEWATER}
vec3 spraySeeds(vec2 cell) {
  return vec3(foamHash(cell+vec2(aLane*1.71,1.2)),
    foamHash(cell+vec2(9.8,aLane*2.43)),foamHash(cell+vec2(16.4,aLane*3.17)));
}
vec2 spraySeedPoint(vec2 cell, vec3 seeds) {
  vec2 anchor = vec2(foamHash(cell + 2.9),foamHash(cell.yx - 7.1));
  return (cell + .15 + .70*anchor + .22*(seeds.xy-.5))*2.8;
}
void launchSpray(vec3 origin, float breaking, float clock, vec2 current, float chop, vec2 cell, vec3 seeds) {
  vec4 eye = viewMatrix * vec4(origin, 1.0);
  float dist = -eye.z;
  float rate = .61 + .46*foamHash(cell-14.0);
  float beat = clock*rate + 19.0*foamHash(cell+9.0);
  float burst = foamHash(cell + vec2(floor(beat),-floor(beat)));
  float age = fract(beat) / rate;
  age -= seeds.y * .24;
  float force = clamp(breaking,0.0,1.0);
  float gate = smoothstep(.08,.43,force) * smoothstep(.10,.64,burst);
  float up = mix(1.55,3.45,seeds.z) * mix(.75,1.35,force);
  float life = 2.0*up/9.81;
  float travel = max(0.0, age);
  vec2 gust = vec2(.34,.27)+current*.3+vec2(.27*(seeds.x-.5),.21*(seeds.y-.5));
  gust /= max(.04,length(gust));
  origin.xz += (current*.48 + gust*(.56+2.25*seeds.y))*travel;
  origin.y += .046 + max(0.0, up*travel - 4.905*travel*travel);
  vDroplet = gate * smoothstep(0.0,.028,age) * (1.0-smoothstep(life*.62,life,age))
    * (1.0-smoothstep(17.0,47.0,dist)) * smoothstep(.38,.73,chop);
  gl_Position = projectionMatrix * viewMatrix * vec4(origin, 1.0);
  gl_PointSize = clamp(uSprayPixels * mix(.016,.057,seeds.y) / max(1.0,dist), 1.2, 13.0);
  if (dist < .18 || vDroplet < .012) gl_Position = vec4(2.0,2.0,2.0,1.0);
}
#endif
`;
