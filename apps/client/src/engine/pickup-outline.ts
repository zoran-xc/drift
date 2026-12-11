import * as THREE from 'three';

type Point = readonly [number, number, number];
type RimEdge = { a: Point; b: Point; first: Point; second?: Point };
const MASK_REF = 1;
const MASK_ORDER = 23;
const HALO_RADIUS_PX = 8;

function meshRim(source: THREE.BufferGeometry): RimEdge[] {
  const position = source.getAttribute('position');
  const index = source.getIndex();
  if (!position) return [];
  // UV seams and flat shading duplicate vertices. Weld their positions for
  // adjacency only so a texture seam cannot turn into a luminous edge.
  const points: Point[] = [];
  const ids = new Map<string, number>();
  const vertices = Array.from({ length: position.count }, (_, i) => {
    const point: Point = [position.getX(i), position.getY(i), position.getZ(i)];
    const key = point.map(v => Math.round(v * 100000)).join(',');
    let id = ids.get(key);
    if (id === undefined) {
      id = points.length;
      points.push(point);
      ids.set(key, id);
    }
    return id;
  });
  const edges = new Map<number, RimEdge>();
  const triangles = new Set<string>();
  const count = index?.count ?? position.count;
  for (let i = 0; i + 2 < count; i += 3) {
    const face = [vertices[index?.getX(i) ?? i]!, vertices[index?.getX(i + 1) ?? i + 1]!,
      vertices[index?.getX(i + 2) ?? i + 2]!];
    if (face[0] === face[1] || face[1] === face[2] || face[2] === face[0]) continue;
    const triangle = [...face].sort((a, b) => a - b).join(',');
    if (triangles.has(triangle)) continue;
    triangles.add(triangle);
    for (let j = 0; j < 3; j++) {
      const a = face[j]!, b = face[(j + 1) % 3]!, opposite = points[face[(j + 2) % 3]!]!;
      const key = Math.min(a, b) * points.length + Math.max(a, b);
      const edge = edges.get(key);
      if (!edge) edges.set(key, { a: points[a]!, b: points[b]!, first: opposite });
      else edge.second ??= opposite;
    }
  }
  return [...edges.values()];
}

function cutoutRim(geometry: THREE.BufferGeometry, texture: THREE.Texture, threshold: number): RimEdge[] {
  const canvas = texture.image;
  if (typeof HTMLCanvasElement === 'undefined' || !(canvas instanceof HTMLCanvasElement)) return [];
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d', { willReadFrequently: true })?.getImageData(0, 0, width, height).data;
  if (!pixels) return [];
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const edges: RimEdge[] = [];
  const opaque = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height &&
    pixels[(y * width + x) * 4 + 3]! / 255 >= threshold;
  const point = (x: number, y: number): Point => [
    THREE.MathUtils.lerp(min.x, max.x, x / width), THREE.MathUtils.lerp(max.y, min.y, y / height), min.z,
  ];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!opaque(x, y)) continue;
    const first = point(x + .5, y + .5);
    if (!opaque(x, y - 1)) edges.push({ a: point(x, y), b: point(x + 1, y), first });
    if (!opaque(x, y + 1)) edges.push({ a: point(x, y + 1), b: point(x + 1, y + 1), first });
    if (!opaque(x - 1, y)) edges.push({ a: point(x, y), b: point(x, y + 1), first });
    if (!opaque(x + 1, y)) edges.push({ a: point(x + 1, y), b: point(x + 1, y + 1), first });
  }
  return edges;
}

function rimStrips(edges: RimEdge[]): THREE.BufferGeometry {
  const start: number[] = [], end: number[] = [], first: number[] = [], second: number[] = [], corner: number[] = [];
  const indices: number[] = [];
  for (const edge of edges) {
    const base = start.length / 3;
    for (let j = 0; j < 4; j++) {
      start.push(...edge.a); end.push(...edge.b);
      first.push(...edge.first); second.push(...(edge.second ?? edge.first));
      corner.push(j >= 2 ? 1 : 0, j % 2);
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(start, 3))
    .setAttribute('edgeEnd', new THREE.Float32BufferAttribute(end, 3))
    .setAttribute('faceA', new THREE.Float32BufferAttribute(first, 3))
    .setAttribute('faceB', new THREE.Float32BufferAttribute(second, 3))
    .setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2))
    .setIndex(indices);
}

const vertexShader = /* glsl */ `
  attribute vec3 edgeEnd;
  attribute vec3 faceA;
  attribute vec3 faceB;
  attribute vec2 corner;
  uniform vec2 uViewport;
  uniform float uRadius;
  varying vec2 vRim;
  varying float vLength;
  vec2 pixel(vec4 p) { return (p.xy / p.w) * .5 * uViewport; }
  float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
  void main() {
    mat4 mvp = projectionMatrix * modelViewMatrix;
    vec4 p0 = mvp * vec4(position, 1.);
    vec4 p1 = mvp * vec4(edgeEnd, 1.);
    vec4 pa = mvp * vec4(faceA, 1.);
    vec4 pb = mvp * vec4(faceB, 1.);
    vRim = vec2(0.);
    vLength = 0.;
    if (min(min(p0.w, p1.w), min(pa.w, pb.w)) <= 0.) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    vec2 a = pixel(p0);
    vec2 delta = pixel(p1) - a;
    float lengthPx = length(delta);
    float sideA = cross2(delta, pixel(pa) - a);
    float sideB = cross2(delta, pixel(pb) - a);
    // Screen-facing boundaries have both adjacent triangles on the same side.
    // Ordinary edges (even hard dihedrals) never draw inside the front surface.
    if (lengthPx < .06 || (sideA * sideB < -.000001)) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    vec2 along = delta / lengthPx;
    float side = abs(sideA) > abs(sideB) ? sideA : sideB;
    vec2 outward = vec2(along.y, -along.x) * (side >= 0. ? 1. : -1.);
    vec4 endpoint = mix(p0, p1, corner.x);
    float overhang = mix(-uRadius, uRadius, corner.x);
    vec2 feather = outward * uRadius * corner.y + along * overhang;
    gl_Position = vec4(endpoint.xy + feather * 2. / uViewport * endpoint.w, endpoint.zw);
    vRim = vec2(lengthPx * corner.x + overhang, uRadius * corner.y);
    vLength = lengthPx;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uRadius;
  uniform float uOpacity;
  varying vec2 vRim;
  varying float vLength;
  void main() {
    float cap = max(max(-vRim.x, vRim.x - vLength), 0.);
    float d = length(vec2(cap, vRim.y)) / uRadius;
    float alpha = smoothstep(0., .26, d) * (1. - smoothstep(.20, 1., d)) * uOpacity;
    if (alpha < .003) discard;
    gl_FragColor = vec4(vec3(1.), alpha);
  }
`;

type RimPart = { source: THREE.Mesh; mask: THREE.Mesh; glow?: THREE.Mesh };

function makeMask(texture?: THREE.Texture, alphaTest = 0) {
  return new THREE.MeshBasicMaterial({
    map: texture ?? null, alphaTest, side: THREE.DoubleSide, depthTest: true, depthWrite: false,
    colorWrite: false, transparent: true, blending: THREE.NoBlending,
    stencilWrite: true, stencilRef: MASK_REF, stencilWriteMask: MASK_REF,
    stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
    forceSinglePass: true,
  });
}

/** A selected-object rim. The stencil hides any glow inside the full joined silhouette. */
export class PickupOutline {
  private readonly group = new THREE.Group();
  private readonly solidMask = makeMask();
  private readonly material = new THREE.ShaderMaterial({
    uniforms: {
      uViewport: { value: new THREE.Vector2(1, 1) },
      uRadius: { value: HALO_RADIUS_PX },
      uOpacity: { value: .52 },
    },
    vertexShader, fragmentShader,
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
    depthTest: true, depthWrite: false, toneMapped: false,
    stencilWrite: true, stencilWriteMask: 0, stencilRef: MASK_REF, stencilFuncMask: MASK_REF,
    stencilFunc: THREE.NotEqualStencilFunc,
  });
  private readonly parts: RimPart[] = [];
  private readonly derived = new Set<THREE.BufferGeometry>();
  private readonly cutoutMasks = new Map<THREE.Texture, THREE.MeshBasicMaterial>();
  private readonly viewport = new THREE.Vector4();
  private readonly worldToTarget = new THREE.Matrix4();
  private readonly location = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private target: THREE.Object3D | null = null;

  public get mesh(): THREE.Group { return this.group; }

  public update(target: THREE.Object3D | null, camera: THREE.Camera): void {
    if (target !== this.target) {
      this.detach();
      this.target = target;
      if (target) this.attach(target);
    }
    if (!target) return;
    const distance = target.getWorldPosition(this.location).distanceTo(camera.getWorldPosition(this.eye));
    this.material.uniforms.uOpacity!.value = THREE.MathUtils.lerp(.58, .31, THREE.MathUtils.smoothstep(distance, .85, 4.2));
    this.worldToTarget.copy(target.matrixWorld).invert();
    for (const { source, mask, glow } of this.parts) {
      source.updateWorldMatrix(false, false);
      let visible = source.visible;
      for (let parent = source.parent; parent && parent !== target; parent = parent.parent) visible &&= parent.visible;
      mask.visible = visible;
      mask.matrix.multiplyMatrices(this.worldToTarget, source.matrixWorld);
      mask.matrixWorldNeedsUpdate = true;
      if (glow) {
        glow.visible = visible;
        glow.matrix.copy(mask.matrix);
        glow.matrixWorldNeedsUpdate = true;
      }
    }
  }

  private attach(target: THREE.Object3D): void {
    const outlines = new Map<THREE.BufferGeometry | THREE.Texture, THREE.BufferGeometry>();
    const seenSprites = new Set<THREE.Texture>();
    target.updateWorldMatrix(true, true);
    target.traverse(object => {
      if (!(object instanceof THREE.Mesh) || object.userData['pickupOutline'] === false) return;
      const material = object.material;
      const alphaTest = Array.isArray(material) ? 0 : material.alphaTest;
      const sprite: THREE.Texture | undefined = alphaTest > 0 && !Array.isArray(material) ? material.map ?? undefined : undefined;
      let maskMaterial = this.solidMask;
      if (sprite) {
        maskMaterial = this.cutoutMasks.get(sprite) ?? makeMask(sprite, alphaTest);
        this.cutoutMasks.set(sprite, maskMaterial);
      }
      const mask = new THREE.Mesh(object.geometry, maskMaterial);
      mask.name = 'pickup-silhouette-mask';
      mask.renderOrder = MASK_ORDER;
      mask.matrixAutoUpdate = false;
      this.group.add(mask);
      const part: RimPart = { source: object, mask };
      this.parts.push(part);

      // Several identical depths give a 2D inventory sprite thickness, not
      // several competing bright edges. Mask all, feather one representative.
      if (sprite && seenSprites.has(sprite)) return;
      if (sprite) seenSprites.add(sprite);
      const key = sprite ?? object.geometry;
      let strips = outlines.get(key);
      if (!strips) {
        const edges = sprite ? cutoutRim(object.geometry, sprite, alphaTest) : meshRim(object.geometry);
        if (!edges.length) return;
        strips = rimStrips(edges);
        outlines.set(key, strips);
        this.derived.add(strips);
      }
      const glow = new THREE.Mesh(strips, this.material);
      glow.name = 'pickup-feathered-rim';
      glow.renderOrder = MASK_ORDER + 1;
      glow.frustumCulled = false;
      glow.matrixAutoUpdate = false;
      glow.onBeforeRender = renderer => {
        const view = renderer.getCurrentViewport(this.viewport);
        this.material.uniforms.uViewport!.value.set(view.z, view.w);
        this.material.uniforms.uRadius!.value = HALO_RADIUS_PX * renderer.getPixelRatio();
      };
      part.glow = glow;
      this.group.add(glow);
    });
    target.add(this.group);
  }

  private detach(): void {
    this.group.removeFromParent();
    this.group.clear();
    this.parts.length = 0;
    for (const geometry of this.derived) geometry.dispose();
    this.derived.clear();
    for (const mask of this.cutoutMasks.values()) mask.dispose();
    this.cutoutMasks.clear();
  }

  public dispose(): void {
    this.detach();
    this.solidMask.dispose();
    this.material.dispose();
    this.target = null;
  }
}
