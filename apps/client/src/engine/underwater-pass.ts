import * as THREE from 'three';
import { WaterlineMask } from './waterline-mask.js';

/** Single depth-aware composite; above water the scene renders directly as before. */
export class UnderwaterPass {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly quad = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly size = new THREE.Vector2();
  private readonly waterline = new WaterlineMask();

  public constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
      stencilBuffer: true,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type, undefined,
        undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat),
    });
    this.target.texture.name = 'drift-underwater-color';
    this.quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: this.target.texture },
        uDepth: { value: this.target.depthTexture },
        uInvProjection: { value: new THREE.Matrix4() },
        uViewToWorld: { value: new THREE.Matrix3() },
        uCameraRange: { value: new THREE.Vector2() },
        uDepthBelowSurface: { value: 0 },
        uSurfaceNormal: { value: new THREE.Vector3(0, 1, 0) },
        uWaterline: { value: false },
        uWaterlineMask: { value: this.waterline.edge.texture },
        uHasMask: { value: false },
        uWetLens: { value: 0 },
        uTexel: { value: new THREE.Vector2() },
        uDaylight: { value: 0 },
        uLightDirection: { value: new THREE.Vector3() },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform mat4 uInvProjection;
        varying vec2 vUv;
        varying vec3 vRay;
        void main() {
          vUv = position.xy * .5 + .5;
          vec4 view = uInvProjection * vec4(position.xy, 0., 1.);
          vRay = view.xyz / -view.z;
          gl_Position = vec4(position.xy, 0., 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uColor;
        uniform sampler2D uDepth;
        uniform mat3 uViewToWorld;
        uniform vec2 uCameraRange;
        uniform float uDepthBelowSurface;
        uniform vec3 uSurfaceNormal;
        uniform bool uWaterline;
        uniform sampler2D uWaterlineMask;
        uniform bool uHasMask;
        uniform float uWetLens;
        uniform vec2 uTexel;
        uniform float uDaylight;
        uniform vec3 uLightDirection;
        varying vec2 vUv;
        varying vec3 vRay;
        void main() {
          vec3 sceneColor = texture2D(uColor, vUv).rgb;
          vec3 direction = uViewToWorld * normalize(vRay);
          float eyeDepth = uDepthBelowSurface;
          float wetSide = step(0., eyeDepth);
          float meniscus = 0.;
          if (uWaterline) {
            // The thin texture stores one continuous lens edge per screen column.
            const float band = .024;
            if (uHasMask) {
              vec4 lensSample = texture2D(uWaterlineMask, vec2(vUv.x, .5));
              float edge = lensSample.r + lensSample.g / 255.;
              eyeDepth = 24. * (lensSample.b + lensSample.a / 255. - .5);
              if (edge < .001) wetSide = 0.;
              else if (edge > .999) wetSide = 1.;
              else {
                float distanceToEdge = vUv.y - edge;
                wetSide = 1. - smoothstep(-band, band, distanceToEdge);
                meniscus = 1. - smoothstep(0., band, abs(distanceToEdge));
              }
            } else {
              float lensDepth = uDepthBelowSurface - dot(uSurfaceNormal, uViewToWorld * vRay) * uCameraRange.x;
              float width = max(.0006, abs(dFdy(lensDepth)) * band / uTexel.y);
              wetSide = smoothstep(-width, width, lensDepth);
              meniscus = 1. - smoothstep(0., width, abs(lensDepth));
            }
            if (meniscus > 0.) {
              vec2 blur = vec2(3.0, 7.0) * uTexel;
              vec2 bend = vec2(0., 7.0 * uTexel.y) * meniscus;
              vec3 soft = (texture2D(uColor, vUv + bend + blur).rgb + texture2D(uColor, vUv + bend - blur).rgb) * .5;
              sceneColor = mix(sceneColor, soft, .65 * meniscus);
            }
          }
          if (uWetLens > 0.) {
            // A few uneven soft patches cling near the edges; the reticle remains clear.
            vec2 a = (vUv - vec2(.17, .62 - .045 * (1. - uWetLens))) * vec2(8., 5.6);
            vec2 b = (vUv - vec2(.83, .44 - .035 * (1. - uWetLens))) * vec2(10., 6.4);
            float drop = (1. - smoothstep(.10, 1., dot(a, a))) + (1. - smoothstep(.08, 1., dot(b, b)));
            if (drop > 0.) {
              vec2 blur = vec2(3.5, 1.5) * uTexel;
              vec2 bend = (a * step(dot(a, a), 1.) + b * step(dot(b, b), 1.)) * (3. * uWetLens) * uTexel;
              vec3 soft = (texture2D(uColor, vUv + bend + blur).rgb + texture2D(uColor, vUv + bend - blur).rgb) * .5;
              sceneColor = mix(sceneColor, soft * (1. + .04 * drop), drop * uWetLens * .65 * (1. - wetSide));
            }
          }

          float depth = texture2D(uDepth, vUv).r;
          float nearClip = uCameraRange.x;
          float farClip = uCameraRange.y;
          float viewZ = nearClip * farClip / mix(farClip, nearClip, depth);
          float distanceInWater = min(100., viewZ * length(vRay));

          // Longer underwater paths lose warm wavelengths first; backscatter fills in lost contrast.
          vec3 transmittance = exp(-vec3(.26, .107, .071) * distanceInWater);
          float sunFacing = max(0., dot(direction, uLightDirection));
          float facingUp = smoothstep(-.38, .83, direction.y);
          float light = (.53 + .40 * facingUp + .21 * pow(sunFacing, 5.))
            * exp(-.11 * max(0., eyeDepth));
          vec3 scatter = mix(vec3(.002, .015, .028), vec3(.014, .105, .145), uDaylight) * light;
          vec3 color = sceneColor * transmittance + scatter * (1. - transmittance);
          float maskFade = 1. - smoothstep(.075, .135, abs(eyeDepth));
          vec3 composite = mix(sceneColor, color, wetSide);
          gl_FragColor = vec4(composite * (1. - meniscus * maskFade * .065), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const triangle = new THREE.Mesh(this.quad, this.material);
    triangle.frustumCulled = false;
    this.scene.add(triangle);
  }

  public warm(scene: THREE.Scene, camera: THREE.Camera, water: THREE.Object3D): void {
    this.resize();
    this.renderer.initRenderTarget(this.target);
    this.renderer.compile(this.scene, this.camera);
    const previous = this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(this.target);
      this.renderer.compile(scene, camera);
    } finally {
      this.renderer.setRenderTarget(previous);
    }
    this.waterline.warm(this.renderer, water, this.target.width);
  }

  private resize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    const width = Math.max(1, this.size.x);
    const height = Math.max(1, this.size.y);
    if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height);
  }

  public render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, depth: number, daylight: number,
    lightDirection: THREE.Vector3, nearWaterline: boolean, surfaceNormal: THREE.Vector3,
    wetLens: number, water: THREE.Object3D): void {
    const renderer = this.renderer;
    this.resize();
    const previous = renderer.getRenderTarget();
    let hasMask = false;
    try {
      if (nearWaterline) {
        hasMask = this.waterline.render(renderer, camera, water, this.target.width, depth);
      }
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
    }

    this.material.uniforms.uInvProjection!.value.copy(camera.projectionMatrixInverse);
    this.material.uniforms.uViewToWorld!.value.setFromMatrix4(camera.matrixWorld);
    this.material.uniforms.uCameraRange!.value.set(camera.near, camera.far);
    this.material.uniforms.uDepthBelowSurface!.value = depth;
    this.material.uniforms.uWaterline!.value = nearWaterline;
    this.material.uniforms.uHasMask!.value = hasMask;
    this.material.uniforms.uSurfaceNormal!.value.copy(surfaceNormal);
    this.material.uniforms.uWetLens!.value = wetLens;
    this.material.uniforms.uTexel!.value.set(1 / this.target.width, 1 / this.target.height);
    this.material.uniforms.uDaylight!.value = daylight;
    this.material.uniforms.uLightDirection!.value.copy(lightDirection);
    renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.target.dispose();
    this.waterline.dispose();
    this.quad.dispose();
    this.material.dispose();
  }
}
