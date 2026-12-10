import * as THREE from 'three';

/** Single depth-aware composite; above water the scene renders directly as before. */
export class UnderwaterPass {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly quad = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly size = new THREE.Vector2();

  public constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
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
        uniform float uDaylight;
        uniform vec3 uLightDirection;
        varying vec2 vUv;
        varying vec3 vRay;
        void main() {
          vec3 sceneColor = texture2D(uColor, vUv).rgb;
          float depth = texture2D(uDepth, vUv).r;
          float nearClip = uCameraRange.x;
          float farClip = uCameraRange.y;
          float viewZ = nearClip * farClip / mix(farClip, nearClip, depth);
          float distanceInWater = min(100., viewZ * length(vRay));
          vec3 direction = uViewToWorld * normalize(vRay);

          // Longer underwater paths lose warm wavelengths first; backscatter fills in lost contrast.
          vec3 transmittance = exp(-vec3(.26, .107, .071) * distanceInWater);
          float sunFacing = max(0., dot(direction, uLightDirection));
          float facingUp = smoothstep(-.38, .83, direction.y);
          float light = (.53 + .40 * facingUp + .21 * pow(sunFacing, 5.))
            * exp(-.11 * uDepthBelowSurface);
          vec3 scatter = mix(vec3(.002, .015, .028), vec3(.014, .105, .145), uDaylight) * light;
          vec3 color = sceneColor * transmittance + scatter * (1. - transmittance);
          // Fade in just below the wave so the camera hysteresis cannot flash the whole screen.
          float submerged = smoothstep(.05, .23, uDepthBelowSurface);
          gl_FragColor = vec4(mix(sceneColor, color, submerged), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const triangle = new THREE.Mesh(this.quad, this.material);
    triangle.frustumCulled = false;
    this.scene.add(triangle);
  }

  public render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, depth: number, daylight: number,
    lightDirection: THREE.Vector3): void {
    const renderer = this.renderer;
    renderer.getDrawingBufferSize(this.size);
    const { x: width, y: height } = this.size;
    if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height);
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
    }

    this.material.uniforms.uInvProjection!.value.copy(camera.projectionMatrixInverse);
    this.material.uniforms.uViewToWorld!.value.setFromMatrix4(camera.matrixWorld);
    this.material.uniforms.uCameraRange!.value.set(camera.near, camera.far);
    this.material.uniforms.uDepthBelowSurface!.value = Math.max(0, depth);
    this.material.uniforms.uDaylight!.value = daylight;
    this.material.uniforms.uLightDirection!.value.copy(lightDirection);
    renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.target.dispose();
    this.quad.dispose();
    this.material.dispose();
  }
}
