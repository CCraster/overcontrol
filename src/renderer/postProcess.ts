import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * 为场景注入高质量程序化日光演播室 IBL 环境光贴图（Bruno Simon / Apple Arcade / coin-pusher 质感基石）。
 * 让每一处圆角倒角、洁癖瓷白外壳、钴蓝烤漆与拉丝枪管都呈现出柔和真实的环境高光与明暗层次。
 */
export function setupStudioIBL(renderer: THREE.WebGLRenderer, scene: THREE.Scene, intensity = 0.85): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new RoomEnvironment();
  const rt = pmrem.fromScene(envScene, 0.04);
  envScene.dispose();
  pmrem.dispose();
  scene.environment = rt.texture;
  scene.environmentIntensity = intensity;
  return rt.texture;
}

const SobelInkOutlineShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(390, 844) },
    uCameraNear: { value: 0.2 },
    uCameraFar: { value: 220.0 },
    uInkColor: { value: new THREE.Color('#1a202c') },
    uInkOpacity: { value: 0.64 },
    uFadeStart: { value: 44.0 },
    uFadeEnd: { value: 138.0 },
    uSaturation: { value: 1.2 },
    uContrast: { value: 1.1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tDiffuse;
    uniform sampler2D tNormal;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform vec3 uInkColor;
    uniform float uInkOpacity;
    uniform float uFadeStart;
    uniform float uFadeEnd;
    uniform float uSaturation;
    uniform float uContrast;
    varying vec2 vUv;

    float readLinearDepth(vec2 uv) {
      float fragCoordZ = texture2D(tDepth, uv).x;
      float viewZ = perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
      return -viewZ;
    }

    vec3 readNormal(vec2 uv) {
      return texture2D(tNormal, uv).rgb * 2.0 - 1.0;
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));

      float cDepth = readLinearDepth(vUv);
      // 远景天空与极远处山脉不描黑线，保持通透大气感
      if (cDepth >= uCameraFar * 0.94) {
        gl_FragColor = base;
        return;
      }

      // 4 邻域深度剪影梯度（相对深度差，避免斜坡地面出伪影）
      float dL = readLinearDepth(vUv + vec2(-texel.x, 0.0));
      float dR = readLinearDepth(vUv + vec2( texel.x, 0.0));
      float dU = readLinearDepth(vUv + vec2(0.0,  texel.y));
      float dD = readLinearDepth(vUv + vec2(0.0, -texel.y));
      float depthDiff = (abs(dL - dR) + abs(dU - dD)) / max(1.0, cDepth * 0.14);
      float depthEdge = smoothstep(0.65, 1.45, depthDiff);

      // 4 邻域视角法线折角梯度（只在真实大折角与装甲接缝出细腻墨线）
      vec3 nL = readNormal(vUv + vec2(-texel.x, 0.0));
      vec3 nR = readNormal(vUv + vec2( texel.x, 0.0));
      vec3 nU = readNormal(vUv + vec2(0.0,  texel.y));
      vec3 nD = readNormal(vUv + vec2(0.0, -texel.y));
      float normalDiff = length(nL - nR) + length(nU - nD);
      float normalEdge = smoothstep(0.68, 1.32, normalDiff);

      float distFade = 1.0 - smoothstep(uFadeStart, uFadeEnd, cDepth);
      float edge = clamp(max(depthEdge, normalEdge * 0.72), 0.0, 1.0) * distFade;

      // 柔润深靛炭墨混合 + 电影级色彩鲜活度与微 S 曲线对比度（彻底告别灰白雾蒙感！）
      vec3 graded = (base.rgb - 0.5) * uContrast + 0.5;
      float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
      graded = mix(vec3(luma), graded, uSaturation);
      graded = clamp(graded, 0.0, 1.0);

      vec3 inkTint = mix(uInkColor, graded * 0.2, 0.25);
      vec3 finalRgb = mix(graded, inkTint, edge * uInkOpacity);
      gl_FragColor = vec4(finalRgb, base.a);
    }
  `,
};

export interface StylizedPipelineOptions {
  ecoMode: boolean;
  bloomStrength?: number;
  bloomThreshold?: number;
  inkOpacity?: number;
  fadeStart?: number;
  fadeEnd?: number;
}

/**
 * 业界顶级纯代码风格化后处理管线（Maxime Heckel / Sable / Hi-Fi Rush 方案）：
 * MSAA 渲染 -> 屏幕空间 Depth+Normal Sobel 细腻 1px 漫画描边 -> UnrealBloom 选择性高能辉光 -> AgX 电影级输出。
 */
export class StylizedPostPipeline {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private ecoMode: boolean;

  private composer: EffectComposer | null = null;
  private normalDepthRT: THREE.WebGLRenderTarget | null = null;
  private normalOverrideMat: THREE.MeshNormalMaterial | null = null;
  private outlinePass: ShaderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private hiddenForNormalPass: THREE.Object3D[] = [];

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    opts: StylizedPipelineOptions,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.ecoMode = opts.ecoMode;

    if (opts.ecoMode) {
      return;
    }

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(1, size.x);
    const h = Math.max(1, size.y);

    const msaaTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: renderer.capabilities.isWebGL2 ? 4 : 0,
    });
    this.composer = new EffectComposer(renderer, msaaTarget);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.setSize(w / renderer.getPixelRatio(), h / renderer.getPixelRatio());

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    // 单次离线法线+深度渲染目标，专供 Sobel 细腻 1px 屏幕空间描边
    const depthTex = new THREE.DepthTexture(w, h);
    depthTex.type = THREE.UnsignedIntType;
    this.normalDepthRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      depthTexture: depthTex,
    });
    this.normalOverrideMat = new THREE.MeshNormalMaterial();

    this.outlinePass = new ShaderPass(SobelInkOutlineShader);
    this.outlinePass.uniforms['tNormal']!.value = this.normalDepthRT.texture;
    this.outlinePass.uniforms['tDepth']!.value = depthTex;
    this.outlinePass.uniforms['uResolution']!.value.set(w, h);
    this.outlinePass.uniforms['uCameraNear']!.value = camera.near;
    this.outlinePass.uniforms['uCameraFar']!.value = camera.far;
    this.outlinePass.uniforms['uInkOpacity']!.value = opts.inkOpacity ?? 0.56;
    this.outlinePass.uniforms['uFadeStart']!.value = opts.fadeStart ?? 42;
    this.outlinePass.uniforms['uFadeEnd']!.value = opts.fadeEnd ?? 135;
    this.composer.addPass(this.outlinePass);

    // 高阈值选择性辉光：仅炮口火舌、红眼、电弧、核心与全息门产生高级发光晕染
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      opts.bloomStrength ?? 0.26,
      0.42,
      opts.bloomThreshold ?? 0.96,
    );
    this.composer.addPass(this.bloomPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }

  resize(cssWidth: number, cssHeight: number): void {
    if (!this.composer || !this.normalDepthRT || !this.outlinePass || !this.bloomPass) return;
    const dpr = this.renderer.getPixelRatio();
    const w = Math.max(1, Math.floor(cssWidth * dpr));
    const h = Math.max(1, Math.floor(cssHeight * dpr));
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(cssWidth, cssHeight);
    this.normalDepthRT.setSize(w, h);
    this.outlinePass.uniforms['uResolution']!.value.set(w, h);
    this.outlinePass.uniforms['uCameraNear']!.value = this.camera.near;
    this.outlinePass.uniforms['uCameraFar']!.value = this.camera.far;
    this.bloomPass.setSize(w, h);
  }

  render(): void {
    if (this.ecoMode || !this.composer || !this.normalDepthRT || !this.normalOverrideMat) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // 1) 隐藏半透明特效/影子/水面等 noOutline 节点，输出干净实体法线+深度缓冲
    this.hiddenForNormalPass.length = 0;
    this.scene.traverse((obj) => {
      if (obj.visible && obj.userData?.noOutline) {
        obj.visible = false;
        this.hiddenForNormalPass.push(obj);
      }
    });

    const prevBg = this.scene.background;
    const prevFog = this.scene.fog;
    this.scene.background = null;
    this.scene.fog = null;
    this.scene.overrideMaterial = this.normalOverrideMat;
    this.renderer.setRenderTarget(this.normalDepthRT);
    this.renderer.setClearColor('#000000', 0);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.scene.overrideMaterial = null;
    this.scene.background = prevBg;
    this.scene.fog = prevFog;

    for (const obj of this.hiddenForNormalPass) {
      obj.visible = true;
    }

    // 2) 执行完整 Beauty -> Sobel Ink Outline -> Selective Bloom -> AgX OutputPass
    this.composer.render();
  }

  dispose(): void {
    this.normalDepthRT?.depthTexture?.dispose();
    this.normalDepthRT?.dispose();
    this.normalOverrideMat?.dispose();
    this.bloomPass?.dispose();
    this.composer?.dispose();
  }
}
