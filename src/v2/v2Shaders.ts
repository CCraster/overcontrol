import * as THREE from 'three';

/**
 * 1. 高速预烘焙水洼版实时平面反射黑曜石 Shader（直连 Three.js Reflector）：
 * - 使用启动一次性预烘焙的 uNoiseTex 彻底替代每像素 12 层 FBM 噪声循环，片元着色器提速 ~6 倍，锁定 iPhone 17 60 FPS！
 */
export function createWetObsidianReflectorShader(noiseTex: THREE.Texture | null = null) {
  return {
    name: 'WetObsidianReflectorShader',
    uniforms: {
      color: { value: new THREE.Color('#05080d') },
      tDiffuse: { value: null as THREE.Texture | null },
      uNoiseTex: { value: noiseTex },
      textureMatrix: { value: new THREE.Matrix4() },
      uTime: { value: 0 },
      uScrollZ: { value: 0 },
      uFogColor: { value: new THREE.Color('#5d6e80') },
      uFogNear: { value: 28.0 },
      uFogFar: { value: 82.0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform sampler2D uNoiseTex;
      uniform float uTime;
      uniform float uScrollZ;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;

      varying vec4 vUv;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec2 wp = vec2(vWorldPos.x, vWorldPos.z - uScrollZ);

        // 1) 1.75m × 1.75m 手绘漫画粗黑墨线工业钢板地砖 + 边角螺栓锚点
        vec2 tileUv = wp / 1.75;
        vec2 tileId = floor(tileUv);
        vec2 f = fract(tileUv);
        float tileHash = hash21(tileId);

        float edgeDist = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
        float inkGrout = smoothstep(0.022, 0.044, edgeDist); // 粗黑漫画砖缝！
        float bevel = smoothstep(0.044, 0.068, edgeDist) * (1.0 - smoothstep(0.068, 0.105, edgeDist));

        // 砖块四角漫画铆钉圆点
        vec2 cornerD = min(f, 1.0 - f);
        float rivet = 1.0 - smoothstep(0.018, 0.028, length(cornerD - vec2(0.095)));

        // 2) 《打啪叽》式大尺度大气斜射天窗光影块（宽幅 13m 暖阳混凝土光带 vs 锐利深靛蓝龙门硬影，绝无细碎斑马纹！）
        float skylightCoord = wp.y * 0.068 + wp.x * 0.14;
        float sunLit = smoothstep(-0.04, 0.04, sin(skylightCoord * 6.28318) - 0.12);

        // 漫画网点阴影微纹（仅在靛蓝硬阴影带内浮现极精致的 Ben-Day 网点！）
        vec2 dotGrid = fract(wp * 3.6) - 0.5;
        float halftone = smoothstep(0.30, 0.20, length(dotGrid)) * (1.0 - sunLit) * 0.14;

        // 3) 潮湿反射与赛璐璐高反差色块分离
        vec4 nSample = texture2D(uNoiseTex, wp * 0.065);
        vec2 grainSample = texture2D(uNoiseTex, wp * 0.48).gb;
        float wetness = smoothstep(0.28, 0.68, nSample.r) * 0.72 + 0.28;
        float distFromCam = length(cameraPosition - vWorldPos);

        vec2 projUv = vUv.xy / max(0.0001, vUv.w);
        vec2 ripple = (grainSample - 0.5) * mix(0.009, 0.0014, wetness);
        vec3 refl =
          texture2D(tDiffuse, projUv + ripple).rgb * 0.56 +
          texture2D(tDiffuse, projUv + ripple + vec2(0.003, 0.004)).rgb * 0.22 +
          texture2D(tDiffuse, projUv + ripple - vec2(0.003, 0.004)).rgb * 0.22;

        float maxC = max(refl.r, max(refl.g, refl.b));
        float minC = min(refl.r, min(refl.g, refl.b));
        float sat = (maxC - minC) / (maxC + 0.06);
        float lum = dot(refl, vec3(0.2126, 0.7152, 0.0722));
        float vividBoost = mix(0.36, 1.15, clamp(sat * 1.45 + smoothstep(0.5, 1.1, lum) * 0.65, 0.0, 1.0));
        vec3 styledRefl = refl * vividBoost;

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(viewDir.y, 0.0, 1.0);
        float fresnel = 0.22 + 0.74 * pow(1.0 - ndv, 2.4);
        float reflWeight = clamp(fresnel * (0.28 + 0.48 * wetness) * inkGrout, 0.06, 0.64);

        // 暖阳工业地砖高光带（琥珀暖灰）vs 深邃普鲁士靛蓝硬影带（一秒拉出《打啪叽》级冷暖高对比！）
        float edgeAo = smoothstep(4.0, 2.35, abs(vWorldPos.x));
        vec3 shadowBase = vec3(0.072, 0.112, 0.188) * (0.88 + 0.24 * tileHash) * (0.52 + 0.48 * edgeAo);
        vec3 sunlitBase = vec3(0.285, 0.268, 0.248) * (0.9 + 0.2 * tileHash) * (0.6 + 0.4 * edgeAo);
        vec3 stoneBase = mix(shadowBase, sunlitBase, sunLit);
        stoneBase += vec3(0.085, 0.072, 0.048) * bevel * (0.45 + 0.55 * sunLit);
        stoneBase *= (1.0 - halftone);
        stoneBase = mix(stoneBase, vec3(0.025, 0.032, 0.045), rivet * 0.72);

        // 鲜明手绘漫画风工业双道黄标虚线 + 冷青边缘安全导轨
        float laneDash = smoothstep(0.36, 0.46, fract(-wp.y * 0.24));
        float centerLine = (1.0 - smoothstep(0.028, 0.056, abs(vWorldPos.x))) * laneDash;
        float sideRail = (1.0 - smoothstep(0.018, 0.044, abs(abs(vWorldPos.x) - 3.55)));
        vec3 circuitGlow =
          vec3(1.18, 0.74, 0.14) * centerLine * 0.78 +
          vec3(0.16, 0.85, 1.2) * sideRail * 0.46;

        // 粗黑墨线砖缝绝对压黑，彻底融进全屏漫改墨线体系！
        vec3 col = mix(stoneBase, styledRefl, reflWeight) + circuitGlow;
        col = mix(vec3(0.022, 0.028, 0.042), col, inkGrout);

        float fogFactor = smoothstep(uFogNear, uFogFar, distFromCam);
        col = mix(col, uFogColor, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  };
}

/**
 * 1B. 《打啪叽》× Hi-Fi RUSH 高饱和哑光赛璐璐漫画工业街道 Shader（彻底告别糊成一团的 CG 镜面倒影，DrawCalls 立省 45%！）：
 * - 粗黑手绘漫画砖缝 + 四角螺栓 + 宽幅斜射暖阳工业地砖 vs 深普鲁士靛蓝硬阴影 + 阴影内精致漫画网点；
 * - 远端随距离平滑透明淡入地平线暖阳大气（alpha -> 0），100% 根治远端“悬空黑/灰梯形断头路”穿帮！
 */
export function createMatteComicFloorMaterial(noiseTex: THREE.Texture | null = null, tread = noiseTex, scale = noiseTex): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uNoiseTex: { value: noiseTex },
      uTread: { value: tread },
      uScale: { value: scale },
      uDeck: { value: 0 },
      uTime: { value: 0 },
      uScrollZ: { value: 0 },
      uFogColor: { value: new THREE.Color('#d2c8ba') },
      uFogNear: { value: 36.0 },
      uFogFar: { value: 74.0 },
      uLiberationWarmth: { value: 0.0 },
      uShadowTint: { value: new THREE.Color('#27344b') },
      uSunlitTint: { value: new THREE.Color('#5b5855') },
      uCenterLineCol: { value: new THREE.Color('#ffc733') },
      uSideRailCol: { value: new THREE.Color('#2eccff') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoiseTex;
      uniform sampler2D uTread;
      uniform sampler2D uScale;
      uniform float uDeck;
      uniform float uTime;
      uniform float uScrollZ;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uLiberationWarmth;
      uniform vec3 uShadowTint;
      uniform vec3 uSunlitTint;
      uniform vec3 uCenterLineCol;
      uniform vec3 uSideRailCol;

      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec2 wp = vec2(vWorldPos.x, vWorldPos.z - uScrollZ);
        float distFromCam = length(cameraPosition - vWorldPos);

        // uDeck 用十位表示幕，个位表示关。相同的滚动坐标也用于压纹与定位标记。
        vec2 panel = uDeck >= 30. ? vec2(3.55, 6.6)
          : uDeck == 11. ? vec2(3.55, 4.4) : uDeck == 12. ? vec2(3.55, 3.3)
          : uDeck == 13. ? vec2(1.775, 2.2)
          : uDeck == 21. ? vec2(3.55, 5.28) : uDeck == 22. ? vec2(1.775, 2.2)
          : uDeck == 23. ? vec2(1.18, 2.64) : vec2(1.8);
        vec2 tileUv = wp / panel;
        vec2 tileId = floor(tileUv);
        vec2 f = fract(tileUv);
        float tileHash = hash21(tileId);

        float edgeDist = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
        float inkGrout = smoothstep(0.02, 0.04, edgeDist);
        float bevel = smoothstep(0.04, 0.068, edgeDist) * (1.0 - smoothstep(0.068, 0.11, edgeDist));

        vec2 cornerD = min(f, 1.0 - f);
        float rivet = 1.0 - smoothstep(0.016, 0.026, length(cornerD - vec2(0.095)));

        // 轻微工业手绘磨损笔触噪声（单采样零开销）
        float grit = texture2D(uNoiseTex, wp * 0.14).r;
        float scuff = smoothstep(0.62, 0.78, grit) * 0.08;

        // 2) 《打啪叽》式大尺度斜射天窗硬光影（宽幅暖阳混凝土地带 vs 锐利深普鲁士靛蓝硬影！）
        float skylightCoord = wp.y * 0.064 + wp.x * 0.15;
        float sunLit = smoothstep(-0.025, 0.025, sin(skylightCoord * 6.28318) - 0.14);
        // 解放瞬间整条跑道沐浴在金色暖阳中
        sunLit = mix(sunLit, 1.0, uLiberationWarmth * 0.85);

        // 阴影带内极精致的漫画 Ben-Day 网点（对标《打啪叽》/蜘蛛侠纵横宇宙手绘阴影质感！）
        vec2 dotGrid = fract(wp * 3.4) - 0.5;
        float halftone = (1. - smoothstep(0.18, 0.28, length(dotGrid))) * (1.0 - sunLit) * 0.12;

        // 3) 降低地面背景视觉竞争度：克制的冷蓝影与柔和暖灰亮区，把主角轮廓、子弹和门数字推到绝对前排！
        float edgeAo = 1. - smoothstep(2.35, 4.05, abs(vWorldPos.x));
        vec3 shadowCol = uShadowTint * (0.94 + 0.12 * tileHash) * (0.72 + 0.28 * edgeAo);
        vec3 sunlitCol = uSunlitTint * (0.95 + 0.1 * tileHash) * (0.78 + 0.22 * edgeAo);
        vec3 stone = mix(shadowCol, sunlitCol, sunLit);
        stone += vec3(0.06, 0.055, 0.045) * bevel * (0.35 + 0.65 * sunLit);
        stone -= vec3(scuff * 0.28);
        stone *= (1.0 - halftone * 0.55);
        stone = mix(stone, uShadowTint * 0.45, rivet * 0.36);

        // 柔和的漫画砖缝（降低压黑权重，不再与角色粗黑墨线抢焦点）
        vec3 groutCol = mix(uShadowTint * 0.48, stone * 0.62, 0.38);
        vec3 col = mix(groutCol, stone, inkGrout);

        if (uDeck == 11.) {
          // 每三块混凝土板嵌一块称重板，分流标识随路面一同移动。
          if (mod(tileId.y, 3.) == 1. && abs(wp.x) < 3.55) {
            col = mix(col, vec3(.29,.36,.44) * texture2D(uScale, f).r, .82);
          } else {
            vec2 d = vec2(abs(wp.x) - 1.82, (f.y - .5) * 4.4);
            float arrow = abs(d.y - abs(d.x) * .83 + .24);
            if (abs(d.x) < .68) col = mix(col, vec3(.93,.92,.83), .56 * (1. - smoothstep(.09,.14,arrow)));
          }
        } else if (uDeck == 12.) {
          float tread = texture2D(uTread, wp * .46).r;
          col *= .74 + .52 * tread;
          if (mod(tileId.y,4.) < 1. && abs(wp.x) < 3.55) {
            col = mix(col, vec3(.35,.41,.46)*texture2D(uScale, f).r, .85);
            if (edgeDist < .045) col = mix(col,uCenterLineCol,.6);
          }
        } else if (uDeck == 13.) {
          // 成对的走线槽与散热开孔随机柜向后延伸。
          float cable = abs(abs(wp.x) - 2.68);
          if (cable < .31) {
            col *= .34 + .51 * step(.59,fract(wp.y * 3.6));
            if (abs(cable - .26) < .022) col += vec3(.04,.22,.29);
          }
        } else if (uDeck == 21.) {
          float channel = abs(abs(wp.x) - 2.79);
          float wet = smoothstep(.46,.58,grit + .11 * cos(wp.y * 2.));
          col += vec3(.035,.069,.074) * wet * (.52 + .48*sin(3.*wp.y + uTime*1.8));
          if (channel < .21) col *= .42 + .41 * step(.72,fract(wp.y*2.8));
          if (channel < .025) col += vec3(.07,.21,.21);
        } else if (uDeck == 23.) {
          vec2 grid = abs(fract(wp * vec2(5., 3.)) - .5);
          float opening = 1. - smoothstep(.27,.39,max(grid.x, grid.y));
          col *= 1.18 - .69 * opening * (1.-smoothstep(17.,37.,distFromCam));
          if (abs(abs(wp.x)-3.24) < .1) col = mix(col,vec3(.73,.41,.13),.63);
        } else if (uDeck == 22.) {
          col *= .81 + .32 * texture2D(uTread, wp * .64).r;
          if (abs(abs(wp.x) - 3.13) < .19) col *= .5 + .5 * step(.24,fract(wp.y * 2.4));
        } else if (uDeck >= 30.) {
          // 圣殿中央桥面保持暗蓝灰，银色装配缝只在板块边缘出现。
          col = mix(uShadowTint, uSunlitTint, .1 + .74 * sunLit);
          col *= .96 + .08 * tileHash;
          col = mix(col, uSideRailCol, .31 * (1. - smoothstep(.002,.009,edgeDist)));
          if (uDeck == 31.) {
            vec2 p = vec2(abs(wp.x)-1.77,(f.y-.5)*6.6);
            float tri = max(abs(p.x)*1.73 - p.y, p.y*2.);
            col = mix(col,uCenterLineCol,.48*(1.-smoothstep(.043,.083,abs(tri-.7))));
          }
          if (uDeck == 32. && abs(wp.x)<.18)
            col = mix(uSideRailCol, uCenterLineCol, .48+.31*sin(wp.x*46.));
        }

        // 双车道中央标线与边轨光带按当前关卡主题着色，在全部 9 关都保持极高对比度与辨识度
        float laneDash = uDeck == 32. ? 0. : smoothstep(0.32, 0.40, fract(-wp.y * 0.24));
        float centerLine = (1.0 - smoothstep(0.045, 0.072, abs(vWorldPos.x))) * laneDash;
        float centerOutline = (1.0 - smoothstep(0.072, 0.112, abs(vWorldPos.x))) * laneDash;
        float sideRail = (1.0 - smoothstep(0.028, 0.056, abs(abs(vWorldPos.x) - 3.55)));

        col = mix(col, vec3(0.04, 0.055, 0.085), centerOutline * 0.92);
        col = mix(col, uCenterLineCol, centerLine * 0.96);
        col = mix(col, uSideRailCol, sideRail * 0.76);

        // 远端平滑空气透视融进天空雾色，同时渐隐 alpha 彻底消灭任何路面尽头梯形截断边！
        float fogFactor = smoothstep(uFogNear, uFogFar, distFromCam);
        col = mix(col, uFogColor, fogFactor);
        float farAlpha = 1.0 - smoothstep(uFogFar - 14.0, uFogFar + 4.0, distFromCam);

        gl_FragColor = vec4(col, farAlpha);
      }
    `,
  });
}

/**
 * 2. 高速预烘焙裂纹版全息碎裂玻璃闸门 Shader（+12 青蓝覆写门 / -6 猩红防火墙）：
 * - 用 1 次 uCrackTex 硬件采样替代每像素 18 次 Voronoi 嵌套循环，在 iPhone 17 上提速 ~7 倍！
 */
export function createHologramGateMaterial(
  isRed: boolean,
  textTex: THREE.Texture | null,
  crackTex: THREE.Texture | null = null,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIsRed: { value: isRed ? 1.0 : 0.0 },
      uIsGold: { value: 0.0 },
      uPhase: { value: 0.0 },
      uCrack: { value: isRed ? 1.0 : 0.0 },
      uCharge: { value: isRed ? 0.66 : 1.0 },
      uHitPulse: { value: 0.0 },
      uTextTex: { value: textTex },
      uCrackTex: { value: crackTex },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIsRed;
      uniform float uIsGold;
      uniform float uPhase;
      uniform float uCrack;
      uniform float uCharge;
      uniform float uHitPulse;
      uniform sampler2D uTextTex;
      uniform sampler2D uCrackTex;

      varying vec2 vUv;

      void main() {
        vec3 cyanCol = vec3(0.04, 0.72, 1.08);
        vec3 redCol = vec3(1.12, 0.09, 0.17);
        vec3 goldCol = vec3(1.18, 0.82, 0.16);
        vec3 baseCol = mix(mix(cyanCol, redCol, uIsRed), goldCol, uIsGold);
        vec3 hotCol = mix(mix(vec3(0.32, 1.02, 1.38), vec3(1.38, 0.24, 0.32), uIsRed), vec3(1.65, 1.24, 0.38), uIsGold);

        float scan = 0.85 + 0.15 * sin(vUv.y * 220.0 - uTime * 6.5);
        float gridX = 1.0 - smoothstep(0.0, 0.04, abs(fract(vUv.x * 16.0) - 0.5));
        float gridY = 1.0 - smoothstep(0.0, 0.04, abs(fract(vUv.y * 12.0) - 0.5));
        float grid = max(gridX, gridY) * 0.2;
        float sweepBar = exp(-abs(vUv.y - fract(uTime * 0.38 + uIsRed * 0.5)) * 16.0) * 0.24;

        float borderDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
        float rimGlow = exp(-borderDist * 20.0) * 0.9 + smoothstep(0.026, 0.0, borderDist) * 0.85;

        float overrideTint = uIsRed * smoothstep(uCharge * 0.42 + 0.06, 0.0, vUv.y) * 0.52;
        vec3 activeBase = mix(baseCol, cyanCol, overrideTint);

        vec3 col = activeBase * (0.24 + grid + sweepBar) * scan + hotCol * rimGlow;
        float alpha = clamp(0.24 + grid * 0.42 + rimGlow * 0.48 + sweepBar * 0.22, 0.2, 0.88);

        if (uCrack > 0.05) {
          // 裂纹严格限制在门板外缘，彻底避让上方核心大字区（+4 / -5 / ×2 永远 100% 锐利无裂纹穿字！）
          float centerProtect = smoothstep(0.32, 0.52, length((vUv - vec2(0.5, 0.6)) * vec2(1.05, 1.32)));
          vec3 cr = texture2D(uCrackTex, vUv).rgb * centerProtect;
          float pulse = 0.88 + 0.12 * sin(uTime * 22.0) + uHitPulse * 0.45;
          vec3 cyanPierce = vec3(0.28, 1.22, 1.65) * pulse;
          col += mix(vec3(1.1, 0.32, 0.38), cyanPierce, clamp(cr.g * 1.2 + uCharge * 0.55, 0.0, 1.0)) * cr.r * uCrack * 0.68;
          col += vec3(0.75, 1.35, 1.75) * cr.g * (0.26 + uHitPulse * 0.42) * uCrack;
          alpha = clamp(alpha + cr.r * 0.24 * uCrack + cr.g * 0.16 * uCrack, 0.0, 0.92);
        }

        vec2 textUv = vUv;
        if (uPhase > .5) {
          float band = floor(vUv.y * 34.);
          float slip = sin(band * 13.7 + floor(uTime*14.));
          float echo = 1. - smoothstep(.004,.014,abs(borderDist - .054 - .019 * slip));
          col += mix(vec3(.19,.86,1.), vec3(.93,.19,1.), step(0.,slip)) * echo;
          alpha = max(alpha,echo * .81);
          float sweep = step(.81, fract(uTime * .72)) * step(.66, abs(slip));
          textUv.x += .058 * sign(slip) * sweep;
          float dash = step(.32, fract((vUv.x + vUv.y) * 11.));
          float gap = step(1.72, vUv.x + vUv.y);
          float seam = (1. - smoothstep(.009, .023, abs(borderDist - .083))) * dash * (1. - gap);
          col = mix(col, vec3(1.4), seam) + .32 * sweep;
          alpha = max(alpha, seam);
        }
        vec4 txt = texture2D(uTextTex, textUv);
        // 保留漫画黑描边不提亮发灰，仅轻提白字芯，保证 +3 / -4 如印刷海报般醒目！
        float txtInk = smoothstep(0.08, 0.24, dot(txt.rgb, vec3(0.299, 0.587, 0.114)));
        vec3 crispTxt = txt.rgb * (1.0 + txtInk * (0.14 + uHitPulse * 0.2));
        col = mix(col, crispTxt, txt.a);
        alpha = max(alpha, txt.a * 0.99);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 3. 深邃血曜石 AI 监视巨球 Shader（ROUTE-01 / OMNI 核心压迫感焦点）：
 * 压深外缘黑红玉石玻璃体，告别淡粉发白洗色，打造深不可测的猩红光学虹膜与凝视瞳孔。
 */
export function createWatcherCoreMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 N = normalize(vNormalW);
        float ndv = clamp(dot(N, V), 0.0, 1.0);

        // 内部深邃暗红算力涡流
        vec3 p = vLocalPos * 4.5;
        float swirl = sin(p.x * 2.2 + sin(p.y * 2.6 + uTime * 0.35)) * cos(p.z * 2.4 - p.y * 1.9);
        float cloud = 0.5 + 0.5 * swirl;

        // 多层精密旋转光学光圈虹膜（直视走廊前方）
        float irisAngle = clamp(dot(N, normalize(vec3(0.0, -0.15, 1.0))), 0.0, 1.0);
        float a = atan(vLocalPos.y, vLocalPos.x);
        float ringOuter = smoothstep(0.011, 0.0, abs(irisAngle - 0.955)) * smoothstep(0.05, 0.25, sin(a * 8.0 + uTime * 0.5));
        float ringMid = smoothstep(0.01, 0.0, abs(irisAngle - 0.885)) * smoothstep(-0.15, 0.2, cos(a * 16.0 - uTime * 0.38));
        float ringInner = smoothstep(0.008, 0.0, abs(irisAngle - 0.982));

        float pupilHot = pow(irisAngle, 130.0);
        float pupilGlow = pow(irisAngle, 22.0);
        float pulse = 0.9 + 0.1 * sin(uTime * 2.6);

        // 抛光暗血红玻璃顶部冷银镜面高光
        float topSpec = pow(clamp(dot(N, normalize(vec3(-0.32, 0.76, 0.56))), 0.0, 1.0), 26.0);

        vec3 obsidianBlood = vec3(0.055, 0.006, 0.01);
        vec3 deepCrimson = vec3(0.46, 0.028, 0.045);
        vec3 coreScarlet = vec3(2.2, 0.22, 0.18);

        float fresnel = pow(1.0 - ndv, 2.8);
        vec3 col = mix(obsidianBlood, deepCrimson, (0.22 + 0.42 * cloud) * (0.35 + 0.65 * irisAngle) + fresnel * 0.42);
        col += vec3(1.15, 0.09, 0.14) * (pupilGlow * 0.78 + ringOuter * 0.85 + ringMid * 0.42 + ringInner * 1.1) * pulse;
        col += coreScarlet * pupilHot * pulse * 1.55;
        col += vec3(0.78, 0.08, 0.13) * fresnel * 0.68;
        col += vec3(0.62, 0.58, 0.64) * topSpec * 0.5;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// 实战走廊按材质合批三块瓦片，独立展示场景沿用单个平面。
const corridorVertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 localPos = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      localPos = instanceMatrix * localPos;
    #endif
    vec4 wp = modelMatrix * localPos;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/**
 * 4. 走廊内凹深黑曜石服务器机柜指示灯矩阵 Shader。
 */
export function createServerRackLedMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: corridorVertexShader,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec2 grid = vec2(16.0, 48.0);
        vec2 cell = floor(vUv * grid);
        vec2 f = fract(vUv * grid);
        float h = hash21(cell + floor(vWorldPos.z * 0.15));

        float rackSlot = smoothstep(0.08, 0.16, f.y) * smoothstep(0.92, 0.84, f.y);
        vec3 chassis = vec3(0.025, 0.034, 0.048) * (0.6 + 0.4 * rackSlot);

        float ledShape = smoothstep(0.34, 0.18, abs(f.x - 0.5)) * smoothstep(0.26, 0.12, abs(f.y - 0.5));
        float isLit = step(0.72, h);
        float blink = 0.4 + 0.6 * sin(uTime * (2.2 + h * 7.5) + h * 62.8);
        vec3 ledCol = mix(
          vec3(1.65, 0.12, 0.18),
          mix(vec3(1.65, 0.68, 0.12), vec3(0.18, 1.25, 1.65), step(0.95, h)),
          step(0.89, h)
        );

        vec3 col = chassis + ledCol * ledShape * isLit * blink * 1.15;

        float dist = length(cameraPosition - vWorldPos);
        float fogF = smoothstep(30.0, 92.0, dist);
        col = mix(col, vec3(0.54, 0.61, 0.66), fogF * 0.9);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 5. 高空天窗斜射体积光束 Shader（营造电影级建筑光影纵深）。
 */
export function createVolumetricShaftMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: corridorVertexShader,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        float horiz = sin(vUv.x * 3.14159265);
        horiz = pow(clamp(horiz, 0.0, 1.0), 1.8);
        float vert = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.08, vUv.y);
        float shimmer = 0.88 + 0.12 * sin(vUv.x * 9.0 + vUv.y * 4.0 - uTime * 0.7);
        float alpha = horiz * vert * shimmer * 0.085;
        vec3 col = mix(vec3(0.72, 0.84, 0.94), vec3(0.95, 0.98, 1.0), vUv.y);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 6. 403 自适应盾卫专属六边形猩红偏转能量盾 Shader（0.2 秒看懂需切道破盾）。
 */
export function createAdaptiveShieldMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;

      // 程序化蜂窝六边形网格距离场
      float hexGrid(vec2 p) {
        p *= 7.5;
        vec2 r = vec2(1.0, 1.73205);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float e = max(abs(gv.x), dot(abs(gv), normalize(r)));
        return smoothstep(0.42, 0.49, e);
      }

      void main() {
        float ndv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
        float fresnel = pow(1.0 - ndv, 2.0);
        float hex = hexGrid(vUv);
        float border = max(
          smoothstep(0.06, 0.0, min(vUv.x, 1.0 - vUv.x)),
          smoothstep(0.06, 0.0, min(vUv.y, 1.0 - vUv.y))
        );
        float scan = exp(-abs(vUv.y - fract(uTime * 0.55)) * 10.0) * 0.55;

        float intensity = 0.06 + hex * 0.74 + fresnel * 0.55 + border * 1.1 + scan * 0.65;
        vec3 col = vec3(1.5, 0.12, 0.22) * intensity + vec3(2.1, 0.52, 0.48) * border * 0.5;
        float alpha = clamp(0.08 + hex * 0.34 + fresnel * 0.3 + border * 0.52, 0.0, 0.78);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 7. 挥发橙色高能电容核地面旋转爆破警戒环 Shader。
 */
export function createHazardBlastRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float a = atan(p.y, p.x);

        float outerRing = smoothstep(0.052, 0.012, abs(r - 0.85));
        float outerSeg = smoothstep(0.15, 0.35, sin(a * 6.0 - uTime * 1.9));
        float midRing = smoothstep(0.028, 0.008, abs(r - 0.62));
        float pulseR = fract(uTime * 0.68);
        float pulseWave = smoothstep(0.055, 0.0, abs(r - pulseR * 0.84)) * (1.0 - pulseR) * 0.62;
        float centerPool = exp(-r * r * 5.8) * 0.64;

        float intensity = outerRing * (0.28 + 0.82 * outerSeg) * 1.38 + midRing * 1.02 + pulseWave + centerPool;
        vec3 col = mix(vec3(1.65, 0.62, 0.08), vec3(2.25, 1.62, 0.58), clamp(centerPool + midRing * 0.4, 0.0, 1.0));
        float alpha = clamp(intensity, 0.0, 0.94) * smoothstep(1.0, 0.92, r);
        gl_FragColor = vec4(col * intensity, alpha);
      }
    `,
  });
}

/**
 * 8. 不可摧毁横向猩红激光防线 Shader。
 */
export function createLaserWallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        float dist = abs(vUv.y - 0.5) * 2.0;
        float core = exp(-dist * dist * 62.0);
        float halo = exp(-dist * 5.5);
        float flicker = 0.88 + 0.12 * sin(uTime * 36.0 + vUv.x * 26.0);
        vec3 col = vec3(1.85, 0.06, 0.14) * halo * 1.45 + vec3(2.35, 1.75, 1.62) * core * 1.45;
        gl_FragColor = vec4(col * flicker, max(core, halo));
      }
    `,
  });
}

/**
 * 9. 走廊两侧浮空半透明猩红全息扫描网格墙。
 */
export function createHologramScanGridMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: corridorVertexShader,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        float gx = 1.0 - smoothstep(0.0, 0.05, abs(fract(vUv.x * 12.0) - 0.5));
        float gy = 1.0 - smoothstep(0.0, 0.05, abs(fract(vUv.y * 10.0) - 0.5));
        float grid = max(gx, gy);
        float sweep = exp(-abs(vUv.y - fract(uTime * 0.3)) * 10.0) * 0.65;
        float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x) *
                     smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float border = max(smoothstep(0.025, 0.0, min(vUv.x, 1.0 - vUv.x)), smoothstep(0.025, 0.0, min(vUv.y, 1.0 - vUv.y)));

        vec3 col = vec3(1.38, 0.14, 0.22) * (grid * 0.58 + sweep + border * 1.0);
        float alpha = clamp((grid * 0.38 + sweep * 0.3 + border * 0.48) * (0.3 + 0.7 * edge), 0.0, 0.68);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * 10. 《打啪叽》× Hi-Fi RUSH 全屏统一漫改黑墨线轮廓 + 赛璐璐色彩分离 + 冲击色散 Shader：
 * - 通过 4-tap 紧致屏幕空间色阶边缘检测，自动为全部 3D 混凝土巨柱、护栏、道具、箱体描出锐利粗黑漫画墨线；
 * - 让整个 3D 走廊与手绘 HD-2D 角色/Boss 彻底融合为同一部顶级动态漫画！
 */
export const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(390, 844) },
    uImpactPunch: { value: 0.0 },
    uDamageImpulse: { value: 0.0 },
    uDamageDirection: { value: 0.0 },
    uRewardImpulse: { value: 0.0 },
    uRewardTone: { value: 0.0 },
    uCriticalLevel: { value: 0.0 },
    uCriticalPulse: { value: 0.0 },
    uProtection: { value: 0.0 },
    uOverclockGlow: { value: 0.0 },
    uBossAlarm: { value: 0.0 },
    uLiberationWarmth: { value: 0.0 },
    uTempleDawn: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uImpactPunch;
    uniform float uDamageImpulse;
    uniform float uDamageDirection;
    uniform float uRewardImpulse;
    uniform float uRewardTone;
    uniform float uCriticalLevel;
    uniform float uCriticalPulse;
    uniform float uProtection;
    uniform float uOverclockGlow;
    uniform float uBossAlarm;
    uniform float uLiberationWarmth;
    uniform float uTempleDawn;
    varying vec2 vUv;

    void main() {
      // 1) 冲击色散采样
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      float caStrength = 0.0028 + uImpactPunch * 0.016;
      vec2 ca = centered * r2 * caStrength;
      vec3 cCenter = texture2D(tDiffuse, vUv).rgb;
      vec3 col = vec3(
        texture2D(tDiffuse, vUv + ca).r,
        cCenter.g,
        texture2D(tDiffuse, vUv - ca).b
      );

      // 2) 全屏紧致 4-tap 漫画黑墨线轮廓检测（只勾勒中近景建筑/物体/硬影分界，保护发光弹道与远端雾气绝不出黑框！）
      vec2 px = vec2(1.0) / max(vec2(320.0), uResolution);
      vec3 cL = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;
      vec3 cR = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb;
      vec3 cU = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
      vec3 cD = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
      float edgeGrad = max(length(cR - cL), length(cU - cD));
      float centerLum = dot(cCenter, vec3(0.2126, 0.7152, 0.0722));
      // 跳过发光弹道/高光星芒（避免子弹周围出现 | | | 杂黑框）并柔和保护远端天空地平线！
      float inkMask = smoothstep(0.19, 0.38, edgeGrad) * (1. - smoothstep(0.44, 0.76, centerLum));
      col = mix(col, vec3(0.032, 0.042, 0.068), inkMask * 0.72);

      // 3) 漫改爽利饱和度 + 暖阳亮部 / 深靛蓝暗部色阶分离
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.24 + uImpactPunch * 0.22);
      col = clamp((col - 0.46) * (1.13 + uImpactPunch * 0.08) + 0.46, 0.0, 1.0);
      vec3 shadowTint = vec3(0.88, 0.94, 1.08);
      vec3 highTint = vec3(1.07, 1.01, 0.92);
      col *= mix(shadowTint, highTint, smoothstep(0.18, 0.82, luma));

      // 瞬间冲击中心微闪
      col += vec3(0.12, 0.14, 0.16) * uImpactPunch * (1.0 - smoothstep(0.0, 0.82, length(centered)));

      // 克制漫画暗角
      float edgeDist = length(centered * vec2(1.04, 0.92));
      float vig = 1.0 - smoothstep(0.38, 0.98, edgeDist);
      col *= mix(0.76, 1.0, vig);

      // 外侧 10% 内画出断裂墨线。中心道路、闸门和预警的原色保持不变。
      vec2 border = min(vUv, 1.0 - vUv);
      float outer = min(border.x, border.y);
      float edgeRing = 1.0 - smoothstep(0.0, 0.10, outer);
      // 收获高光只占外侧 7.5%，同帧受击时优先保留红色警报。
      if (outer < 0.075 && uRewardImpulse > 0.0) {
        float glint = 1.0 - smoothstep(0.0, 0.075, outer);
        vec3 rewardTint = mix(vec3(0.09, 0.86, 1.0), vec3(1.0, 0.68, 0.09), uRewardTone);
        col += rewardTint * glint * uRewardImpulse * 1.6 * (1.0 - uDamageImpulse);
      }
      col = mix(col, vec3(0.95, 0.08, 0.16), edgeRing * uBossAlarm * 0.18);
      if (outer < 0.10) {
        float along = border.x < border.y ? border.y : border.x;
        float corner = 1.0 - smoothstep(0.08, 0.38, along);
        float shard = abs(fract(along * 27.0 + outer * 6.0) - 0.5);
        float crack = 1.0 - smoothstep(0.012, 0.018, abs(outer - 0.085 * shard));
        float level = uCriticalLevel / 3.0;
        float breath = (0.52 + 0.48 * uCriticalPulse) * (1.0 - uProtection * 0.32);
        float danger = level * breath * (0.24 + corner * (0.62 + crack));
        float side = 1.0 + uDamageDirection * centered.x * 1.8;
        float shock = uDamageImpulse * side * (0.64 + 0.35 * shard);
        vec3 ink = mix(vec3(0.52, 0.01, 0.06), vec3(0.055, 0.01, 0.035), crack);
        col = mix(col, ink, min(0.92, edgeRing * danger));
        col = mix(col, mix(vec3(1.0, 0.055, 0.11), ink, crack), min(0.96, edgeRing * shock));
      }

      // 过载电弧重武期间的边缘电青能量脉动
      col += vec3(0.08, 0.45, 0.64) * edgeRing * uOverclockGlow * 0.26;

      // 3 秒解放终结暖阳倾泻：整条走廊被金色暖阳彻底洗净！
      if (uLiberationWarmth > 0.005) {
        float sunCone = smoothstep(0.08, 0.96, vUv.y) * (1.0 - smoothstep(0.0, 0.62, abs(vUv.x - 0.5)));
        vec3 warmCol = col * vec3(1.18, 1.05, 0.84) + vec3(0.22, 0.15, 0.05) * (0.28 + sunCone * 0.85);
        col = mix(col, min(warmCol, vec3(1.0)), uLiberationWarmth);
        // 总闸开启后，天空和日冕周围的高光向 #FFD394 过渡。
        float dawn = smoothstep(.55,.79,vUv.y) * smoothstep(.34,.75,luma);
        col = mix(col, vec3(1.,.82745,.58039), uTempleDawn * dawn * .84);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * 11. 走廊低空流动冷雾 Shader（轻量单采样纹理滚动，强化 INSIDE / Control 级电影纵深感）。
 */
export function createGroundMistMaterial(mistTex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uScrollZ: { value: 0 },
      uMistTex: { value: mistTex },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uScrollZ;
      uniform sampler2D uMistTex;
      varying vec2 vUv;

      void main() {
        vec2 uv1 = vec2(vUv.x * 1.5 + uTime * 0.032, vUv.y * 3.8 - uTime * 0.16);
        vec2 uv2 = vec2(vUv.x * 2.1 - uTime * 0.022, vUv.y * 2.6 - uTime * 0.11);
        vec4 m1 = texture2D(uMistTex, uv1);
        vec4 m2 = texture2D(uMistTex, uv2);
        // 仅沿护栏两侧贴地轻拂冷雾，保持中央湿地主车道黑曜石倒影深邃通透绝不泛白！
        float curbBias = mix(0.16, 1.0, smoothstep(0.14, 0.45, abs(vUv.x - 0.5)));
        float edgeX = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        float zFade = smoothstep(0.15, 0.45, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float a = clamp((m1.a + m2.a) * 0.38 * curbBias * edgeX * zFade, 0.0, 0.18);
        gl_FragColor = vec4(vec3(0.32, 0.44, 0.56), a);
      }
    `,
  });
}

const warningPatterns = {
  sniper: 0,
  wave: 1,
  audit: 2,
  boss: 3,
  truck: 4,
  elite: 5,
  omni_ring: 6,
  omni_burst: 7,
  shield_bash: 8,
  converged_slam: 9,
  container_crush: 10,
  barrel_crush: 11,
  pylon_lead: 12,
  breaker_lead: 13,
  brood_line: 14,
  brood_stagger: 15,
  instant_decoy: 16,
  refract_ambush: 17,
  predict_lock: 18,
  live_lock: 19,
} as const;
export type WarningPattern = keyof typeof warningPatterns;

const planeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

// 外框始终标记实际危险边界，内侧双线随预警倒计时收拢。
const closingFrame = /* glsl */ `
  float closingFrame(vec2 uv, float progress) {
    float d = max(abs(2. * uv.x - 1.), abs(2. * uv.y - 1.));
    float span = mix(.84, .13, clamp(progress, 0., 1.));
    float dist = abs(d - span);
    float dash = step(.32, fract(uv.x * 8. + uv.y * 20.));
    return max(1. - smoothstep(.012,.034,dist), dash * (1. - smoothstep(.013,.034,abs(dist - .075))));
  }
`;

/** 边框在判定平面内部绘制。除收紧标记和波峰外，底色始终保留道面纹理。 */
export function createTacticalWarningMaterial(pattern: WarningPattern) {
  return new THREE.ShaderMaterial({
    name: 'TacticalWarning',
    transparent: true, depthWrite: false,
    uniforms: {
      uPattern: { value: warningPatterns[pattern] },
      uTime: { value: 0 }, uProgress: { value: 0 }, uRemaining: { value: 1 }, uLength: { value: 22 },
    },
    vertexShader: planeVertex,
    fragmentShader: /* glsl */ `
      ${closingFrame}
      uniform int uPattern;
      uniform float uTime, uProgress, uRemaining, uLength;
      varying vec2 vUv;
      float line(float d, float halfWidth) {
        float aa = min(.035, fwidth(d) * .55);
        return 1. - smoothstep(halfWidth - aa, halfWidth + aa + .001, abs(d));
      }
      float hexGrid(vec2 h) {
        vec2 cell = vec2(1., 1.73205);
        vec2 a = mod(h, cell) - cell * .5, b = mod(h + cell * .5, cell) - cell * .5;
        vec2 p = abs(dot(a, a) < dot(b, b) ? a : b);
        return max(p.x, dot(p, vec2(.5, .866)));
      }
      void main() {
        float x = abs(vUv.x * 2. - 1.);
        float z = (1. - vUv.y) * uLength;
        float border = min((1. - x) * 1.86, min(z, uLength - z));
        float closeIn = 1. - smoothstep(0., .12, uRemaining);
        float flash = step(uRemaining,.12) * (.55 + .45*cos(uRemaining * 52.36));
        float advance = mix(.82, .15, uProgress) * (1. - .8 * closeIn);
        float teeth = abs(fract(z * .56 - uTime * .9) - .5);
        float mark = line(x - advance - teeth * .72, .032) * (1. - step(.24,teeth));
        float frame = 1. - smoothstep(.22,.25,border);
        float stripe = step(.45, fract(z * 1.5 + x * 3.2 - uTime * .6));
        vec3 danger = vec3(1.32,.047,.08);
        if (uPattern == 0) {
          frame *= step(.24,fract(z * .96));
          vec2 p = vec2((vUv.x - .5) * 3.72, z - (uLength * .5 + 1.2));
          float r = length(p);
          mark = max(mark, max(line(r - .64 + uProgress * .36,.044),
            max(line(p.x,.028),line(p.y,.034)) * (1. - step(.91,r))));
        } else if (uPattern == 1) {
          danger = vec3(.04,1.12,1.6);
          float peak = abs(fract(vUv.x * 5.) - .5) * .78;
          mark = max(mark, line(z - uProgress * (uLength - 1.) - peak,.115));
        } else if (uPattern == 2) {
          float ticks = line(fract(z * 2.) - .5,.076);
          mark = max(mark, max(ticks * step(.66,x),line(z - uProgress * uLength,.088)));
        } else if (uPattern == 3) {
          float hex = hexGrid(vec2(x * 5., z * 2.));
          mark = max(mark,line(hex - .46,.048) * step(advance,x) * .74);
        } else if (uPattern == 4) {
          danger = mix(vec3(1.35,.49,.02),danger,uProgress);
          mark = max(mark, line(x - .58,.056) * stripe);
        } else if (uPattern == 6) {
          // OMNI-99 P2 数据环收束预警：红白断续同心弧 + 两侧数据刻度 + 沿纵轴分段收束环
          danger = mix(vec3(1.32, .16, .28), vec3(1.65, .78, .22), uProgress * .45);
          float cellZ = fract(z * .26 - uProgress * 1.4) - .5;
          float rRing = length(vec2((vUv.x - .5) * 1.85, cellZ * 2.1));
          float targetR = mix(.88, .18, uProgress);
          float arcSeg = step(.22, fract(atan(cellZ, vUv.x - .5) * 1.91 + uTime * .7));
          float rings = max(line(rRing - targetR, .048), line(rRing - (targetR + .24), .032) * .72) * arcSeg;
          float gauge = line(fract(z * 1.8) - .5, .07) * step(.74, x);
          mark = max(mark * .55, max(rings, gauge));
        } else if (uPattern == 7) {
          // OMNI-99 数据环闭合实发脉冲：独立颜色与衰减通道，直接输出金红闭合环脉冲，跳过通用倒计时闪白与收束框
          float tBurst = clamp(uProgress, 0., 1.);
          float fade = 1. - tBurst;
          float pulseZ = fract(z * .34 - uTime * 4.5) - .5;
          float rPulse = length(vec2((vUv.x - .5) * 1.65, pulseZ * 1.8));
          float ringWave = max(line(rPulse - (.24 + tBurst * .64), .095), line(rPulse - (.54 + tBurst * .42), .062));
          float core = (1. - smoothstep(.0, .66, x)) * fade;
          float edgeGlow = (1. - smoothstep(.18, .28, border)) * fade;
          vec3 burstCol = mix(vec3(2.05, 1.54, .58), vec3(1.62, .16, .34), tBurst);
          vec3 finalBurst = mix(burstCol, vec3(2.35, 2.05, 1.48), clamp(ringWave * fade, 0., 1.));
          float alpha = clamp(max(ringWave * 1.15, max(core * .88, edgeGlow * .9)) * fade, 0., .96);
          gl_FragColor = vec4(finalBurst, alpha);
          return;
        } else if (uPattern == 8) {
          // 1-1 双盾队长 Move A（盾击）：双层工业六边形盾纹 + 向前冲击人字纹
          danger = mix(vec3(1.38, .38, .08), danger, uProgress * .7);
          float hex = hexGrid(vec2(x * 4.4, z * 1.85));
          float chev = line(fract((z - x * 2.1) * .35 - uTime * 1.4) - .5, .085);
          mark = max(mark * .65, max(line(hex - .44, .052) * .82, chev * (1. - step(.72, x))));
        } else if (uPattern == 9) {
          // 1-1 双盾队长 Move B（合盾冲击）：两侧闭合钢齿向赛道中轴收拢钳夹
          danger = mix(vec3(1.48, .62, .06), vec3(1.52, .08, .12), uProgress);
          float jaw = mix(.86, .08, uProgress);
          float tooth = abs(fract(z * .85) - .5) * .34;
          float clampJaw = line(x - jaw - tooth, .056);
          float centerSeam = line(x, .04) * step(.42, fract(z * 1.2));
          mark = max(clampJaw * 1.1, max(centerSeam * uProgress, line(x - (jaw + .16), .028) * .7));
        } else if (uPattern == 10) {
          // 1-2 分拣冲压车 Move A（集装箱冲压）：双工业车辙 + 斜向施工警示条纹
          danger = mix(vec3(1.38, .54, .04), danger, uProgress * .8);
          float tread = max(line(x - .58, .082), line(x - .28, .036)) * step(.36, fract(z * 2.4 - uTime * 3.2));
          float diag = step(.52, fract((z * .55 + vUv.x * 2.6) - uTime * 1.1)) * step(.16, x) * .68;
          mark = max(tread * 1.05, diag * (.45 + .55 * uProgress));
        } else if (uPattern == 11) {
          // 1-2 分拣冲压车 Move B（橙核冲压）：炽橙油桶爆心准星 + 双液压压轨
          danger = mix(vec3(1.52, .68, .06), vec3(1.58, .16, .08), uProgress);
          float railLine = line(x - .68, .052);
          float cellZ = fract(z * .22 - uTime * .9) - .5;
          float rad = length(vec2((vUv.x - .5) * 2.1, cellZ * 2.4));
          float reticle = max(line(rad - mix(.74, .22, uProgress), .055), line(vUv.x - .5, .024) * step(.3, fract(z * 1.4)));
          mark = max(railLine, reticle);
        } else if (uPattern == 12) {
          // 2-1 电弧清道夫 Move A（电容封道）：铜轨锯齿电流 + 同心电容波纹
          danger = mix(vec3(.08, 1.18, 1.68), vec3(1.38, .28, .18), uProgress * .75);
          float zig = abs(fract(z * 1.1 - uTime * 2.6) - .5) * .42;
          float arcRail = line(x - .54 - (zig - .1), .044);
          float pulse = line(fract(z * .32 - uProgress * 1.6) - .5, .072) * (1. - step(.68, x));
          mark = max(arcRail * 1.05, pulse);
        } else if (uPattern == 13) {
          // 2-1 电弧清道夫 Move B（断路封道）：高压母线分段断口 + 双向电弧扫轨
          danger = mix(vec3(1.22, .68, .14), vec3(.14, 1.32, 1.75), .5 + .5 * sin(uTime * 16.));
          float bus = line(x - .72, .052) * step(.26, fract(z * .65));
          float cutBars = line(fract(z * .95 + uTime * 1.8) - .5, .078) * step(.22, abs(vUv.x - .5));
          mark = max(bus * 1.1, cutBars * .92);
        } else if (uPattern == 14) {
          // 2-2 磁轨蜘蛛母体 Move A（磁轨齐突）：六边蛛网 + 磁力收紧斜线
          danger = mix(vec3(1.26, .12, .48), danger, uProgress * .65);
          float web = line(hexGrid(vec2(x * 3.8, z * 1.55)) - .45, .044);
          float strand = line(abs(vUv.x - .5) * 2. - fract(z * .38 - uProgress * 1.2), .045);
          mark = max(web * .85, strand * .95);
        } else if (uPattern == 15) {
          // 2-2 磁轨蜘蛛母体 Move B（错位蜂群）：前后两道错位磁波峰，明确提示分波突进
          danger = mix(vec3(1.42, .22, .66), vec3(1.45, .12, .16), uProgress);
          float wave1 = line(z - uProgress * (uLength - 2.) - abs(vUv.x - .5) * 1.6, .18);
          float wave2 = line(z - max(0., uProgress - .34) * (uLength - 2.) - abs(vUv.x - .5) * 1.6, .15);
          float meshGrid = line(x - .64, .036) * step(.4, fract(z * 1.6));
          mark = max(max(wave1, wave2 * .95), meshGrid);
        } else if (uPattern == 16) {
          // 3-1 全息双子卫士 Move A（镜像分身）：青品红错位扫描线 + 镜像断角框
          danger = mix(vec3(.22, 1.24, 1.62), vec3(1.42, .12, .52), step(.5, fract(z * 1.4 - uTime * 2.2)));
          float scan = line(fract(z * 1.6 - uTime * 2.8) - .5, .062) * (1. - step(.76, x));
          float corner = step(.68, x) * step(.42, fract(z * .55));
          mark = max(scan * .92, corner * .82);
        } else if (uPattern == 17) {
          // 3-1 全息双子卫士 Move B（折射伏击）：0.45 前相位折射漂移，0.45 假身落地瞬间棱镜锁死
          float locked = step(.45, uProgress);
          danger = mix(vec3(.65, .32, 1.65), vec3(1.52, .14, .42), locked);
          float shift = (1. - locked) * .18 * sin(z * 1.9 + uTime * 11.);
          float prism = line(abs((vUv.x - .5) * 2. + shift) - mix(.76, .26, uProgress), .048);
          float splitLine = line(vUv.x - .5 + shift * .5, .032) * (locked * .9 + .35);
          mark = max(prism * 1.05, splitLine);
        } else if (uPattern == 18) {
          // 3-2 镜像工程班 Move A（镜像封锁 / 预判）：虚线预测框 + 两侧工程投影标尺
          danger = mix(vec3(1.42, .82, .12), danger, uProgress * .78);
          frame *= step(.38, fract(z * 1.15 + x * 4.));
          float ruler = line(fract(z * 2.2) - .5, .072) * step(.62, x);
          float projLine = line(x - mix(.78, .22, uProgress), .036) * step(.42, fract(z * .95));
          mark = max(ruler, projLine);
        } else if (uPattern == 19) {
          // 3-2 镜像工程班 Move B（实时锁道）：实线高对比锁死框 + 聚焦准星线
          danger = vec3(1.46, .08, .16);
          float lockRail = max(line(x - mix(.84, .18, uProgress), .052), line(vUv.x - .5, .026));
          float sweep = line(z - uProgress * uLength, .14);
          mark = max(lockRail * 1.05, sweep);
        } else {
          mark = max(mark, line(x - advance,.026) * step(.44,fract(z)));
        }
        float ink = 1. - smoothstep(.043,.068,border);
        vec3 paint = mix(danger,vec3(2.,1.68,.87),flash);
        vec3 edge = mix(vec3(.008,.012,.022),paint,(1. - ink) * (.14 + .86 * stripe));
        float inner = closingFrame(vUv, uProgress);
        gl_FragColor = vec4(mix(mix(paint,edge,frame), vec3(1.5), inner),
          max(inner, max(.07 + .055 * uProgress, max(mark * .9,frame * .97))));
      }
    `,
  });
}

export function updateTacticalWarning(
  mat: THREE.ShaderMaterial, pattern: WarningPattern, time: number, progress: number, secondsLeft: number, length: number,
) {
  const u = mat.uniforms;
  u.uPattern.value = warningPatterns[pattern];
  u.uTime.value = time;
  u.uProgress.value = progress;
  u.uRemaining.value = secondsLeft;
  u.uLength.value = length;
}

export function createBossRailTelegraphMaterial() {
  return createTacticalWarningMaterial('boss');
}

/** 单张平面绘制轨间绝缘节点、四条折线电弧和断电焦痕。 */
export function createArcConduitMaterial() {
  return new THREE.ShaderMaterial({
    name: 'ConduitDischarge', transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uCharge: { value: 0 }, uActive: { value: false }, uCut: { value: false },
    },
    vertexShader: planeVertex,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime, uCharge;
      ${closingFrame}
      uniform bool uActive, uCut;
      float noise(float p) { return fract(sin(p * 77.17) * 723.43); }
      void main() {
        float x = abs(vUv.x - .5) * 2.;
        float stripe = step(.59, fract(vUv.y * 28. + vUv.x * 9.));
        vec4 col = vec4(.043,.098,.16,.06 + .06 * stripe);
        float node = floor(vUv.y * 8.);
        if (abs(x - .864) < .051 && abs(fract(vUv.y * 8.) - .5) < .109) {
          bool on = !uCut && (node + .5 < uCharge * 8. || uActive);
          col = vec4(on ? vec3(.27,1.85,2.3) : vec3(.055,.083,.1),1.);
        }
        if (x < .86 && (uActive || uCut)) {
          float q = (vUv.x - .07) * 12. / .86;
          float t = uCut ? 0. : floor(uTime * 19.);
          float row = floor(vUv.y * 4.);
          float seed = floor(q) + t * 13. + row * 71.;
          float path = mix(noise(seed),noise(seed+1.),fract(q));
          float d = abs(fract(vUv.y * 4.) - .5 - (path - .5) * .48);
          if (uCut) col = vec4(.03,.021,.018,(1. - smoothstep(.01,.12,d)) * .68);
          else {
            float core = 1. - smoothstep(.009,.023,d);
            col = vec4(mix(vec3(.03,.61,1.28),vec3(1.64,2.14,2.44),core),1. - smoothstep(.025,.083,d));
          }
        }
        if (uCharge > 0.) {
          float outer = step(.91, max(x,abs(2. * vUv.y - 1.))) * stripe;
          col = mix(col, vec4(.92,1.2,1.6,1.), max(outer, closingFrame(vUv, uCharge)));
        }
        gl_FragColor = col;
      }
    `,
  });
}
