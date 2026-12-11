import * as THREE from 'three';
import type { GraphicsQuality, ResolvedGraphicsProfile } from '@drift/shared';

interface CasterShadowOptions {
  quality: GraphicsQuality;
  shadowQuality: ResolvedGraphicsProfile['shadowQuality'];
  raftShadows: boolean;
  entityShadows: boolean;
}

const VERTEX = /* glsl */ `
  in vec3 position;
  void main() { gl_Position = vec4(position, 1.0); }
`;
const FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D raftDepth, entityDepth;
  out vec4 merged;
  void main() {
    ivec2 pixel = ivec2(gl_FragCoord.xy);
    vec4 raft = texelFetch(raftDepth, pixel, 0);
    vec4 entity = texelFetch(entityDepth, pixel, 0);
    // r172 RGBA depth packing stores the most significant byte first. Keep
    // the original bytes of the near sample (including clear white).
    bvec4 nearer = lessThan(raft, entity);
    bvec4 same = equal(raft, entity);
    merged = nearer.r || (same.r && (nearer.g || (same.g && (nearer.b || (same.b && nearer.a)))))
      ? raft : entity;
  }
`;

function target(size: number, depthBuffer = true): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(size, size, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer,
  });
}

/** Two caster groups, one directional sun and one PCF lookup path on receivers. */
export class CasterShadows {
  private readonly shadowMap: THREE.WebGLRenderer['shadowMap'];
  private readonly original: THREE.WebGLRenderer['shadowMap']['render'];
  private readonly structures: THREE.Object3D[] = [];
  private readonly entities: THREE.Object3D[] = [];
  private readonly mergeScene = new THREE.Scene();
  private readonly mergeCamera = new THREE.Camera();
  private readonly mergeGeometry = new THREE.BufferGeometry();
  private readonly mergeMaterial = new THREE.RawShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, glslVersion: THREE.GLSL3,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { raftDepth: { value: null }, entityDepth: { value: null } },
  });
  private raftMap: THREE.WebGLRenderTarget | null = null;
  private entityMap: THREE.WebGLRenderTarget | null = null;
  private combinedMap: THREE.WebGLRenderTarget | null = null;
  private size = 1024;
  private both = false;
  private raft = true;
  private entity = true;

  public constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly sun: THREE.DirectionalLight,
    private readonly constructRoots: readonly THREE.Object3D[],
    private readonly entityRoots: readonly THREE.Object3D[],
  ) {
    this.shadowMap = renderer.shadowMap;
    this.original = this.shadowMap.render;
    this.shadowMap.render = this.renderShadows;
    this.mergeGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const triangle = new THREE.Mesh(this.mergeGeometry, this.mergeMaterial);
    triangle.frustumCulled = false;
    this.mergeScene.add(triangle);
  }

  public configure({ quality, shadowQuality, raftShadows, entityShadows }: CasterShadowOptions): void {
    this.raft = shadowQuality !== 'off' && raftShadows;
    this.entity = shadowQuality !== 'off' && entityShadows;
    this.both = this.raft && this.entity;
    const resolution = { off: 1, low: 512, medium: 1024, high: quality === 'ultra' ? 2048 : 1536 }[shadowQuality];
    this.size = Math.min(this.renderer.capabilities.maxTextureSize, resolution);
    this.sun.castShadow = this.raft || this.entity;
    this.sun.shadow.mapSize.set(this.size, this.size);
    this.sun.shadow.needsUpdate = this.sun.castShadow;
    if (this.sun.castShadow) this.shadowMap.needsUpdate = true;
  }

  private classify(node: THREE.Object3D, structure: boolean): void {
    if (!node.visible) return;
    if (this.constructRoots.includes(node)) structure = true;
    if (this.entityRoots.includes(node)) structure = false;
    if (node.castShadow && ((node as THREE.Mesh).isMesh || (node as THREE.Line).isLine || (node as THREE.Points).isPoints)) {
      (structure ? this.structures : this.entities).push(node);
    }
    for (const child of node.children) this.classify(child, structure);
  }

  // Three populates its render state and clipping before calling this method.
  // Doing the same depth draws outside that hook loses skinned/instanced state.
  private readonly renderShadows = (lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera): void => {
    const map = this.shadowMap;
    const shadow = this.sun.shadow;
    if (scene !== this.scene || !lights.includes(this.sun) || !map.enabled ||
        (!map.autoUpdate && !map.needsUpdate) || (!shadow.autoUpdate && !shadow.needsUpdate)) {
      this.original.call(map, lights, scene, camera);
      return;
    }

    this.classify(scene, false);
    try {
      if (!this.both || !this.structures.length || !this.entities.length) {
        const structure = this.raft && (!this.entity || this.structures.length > 0);
        this.drawCategory(lights, scene, camera, structure);
        return;
      }

      this.drawCategory(lights, scene, camera, true);
      map.needsUpdate = true;
      shadow.needsUpdate = true;
      this.drawCategory([this.sun], scene, camera, false);
      this.merge();
      shadow.map = this.combinedMap;
    } finally {
      this.structures.length = this.entities.length = 0;
    }
  };

  private drawCategory(lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera, structure: boolean): void {
    let depth = structure ? this.raftMap : this.entityMap;
    if (!depth) {
      depth = target(this.size);
      if (structure) this.raftMap = depth;
      else this.entityMap = depth;
    } else if (depth.width !== this.size) {
      depth.setSize(this.size, this.size);
    }
    this.sun.shadow.map = depth;
    this.sun.shadow.camera.updateProjectionMatrix();
    const excluded = structure ? this.entities : this.structures;
    for (const node of excluded) node.castShadow = false;
    try {
      this.original.call(this.shadowMap, lights, scene, camera);
      // Normally PCF leaves the supplied target in place, but retain it if the
      // renderer recreated it after a map-type change.
      if (structure) this.raftMap = this.sun.shadow.map;
      else this.entityMap = this.sun.shadow.map;
    } finally {
      for (const node of excluded) node.castShadow = true;
    }
  }

  private merge(): void {
    const renderer = this.renderer;
    const oldTarget = renderer.getRenderTarget();
    const oldFace = renderer.getActiveCubeFace();
    const oldMip = renderer.getActiveMipmapLevel();
    const oldAutoClear = renderer.autoClear;
    if (!this.combinedMap) this.combinedMap = target(this.size, false);
    else if (this.combinedMap.width !== this.size) this.combinedMap.setSize(this.size, this.size);
    this.mergeMaterial.uniforms['raftDepth']!.value = this.raftMap!.texture;
    this.mergeMaterial.uniforms['entityDepth']!.value = this.entityMap!.texture;
    try {
      renderer.setRenderTarget(this.combinedMap);
      renderer.autoClear = false;
      renderer.render(this.mergeScene, this.mergeCamera);
    } finally {
      renderer.autoClear = oldAutoClear;
      renderer.setRenderTarget(oldTarget, oldFace, oldMip);
    }
  }

  public dispose(): void {
    if (this.shadowMap.render === this.renderShadows) this.shadowMap.render = this.original;
    this.raftMap?.dispose();
    this.entityMap?.dispose();
    this.combinedMap?.dispose();
    this.sun.shadow.map = null;
    this.mergeGeometry.dispose();
    this.mergeMaterial.dispose();
  }
}
