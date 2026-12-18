import * as THREE from 'three';
import type { ActId, EncounterId, PlayableSquadId } from '../content/campaign';

export interface SharedHd2dSpritePack {
  engineerHover: THREE.Texture;
  mechHero: THREE.Texture;
  spiderWalk: THREE.Texture;
  shieldbotWalk: THREE.Texture;
  truck503: THREE.Texture;
  dispose: () => void;
}

export interface Act1Hd2dPack {
  actId: 'act1';
  bossGantry: THREE.Texture;
  bossGantryP3: THREE.Texture;
  bossEye: THREE.Texture;
  bossCapacitor: THREE.Texture;
  eliteTwinShield: THREE.Texture;
  eliteCrusher: THREE.Texture;
  dispose: () => void;
}

export interface Act2Hd2dPack {
  enemyVoltLeech: THREE.Texture;
  enemyCapacitorWarden: THREE.Texture;
  enemyHydroSkimmer: THREE.Texture;
  enemyCoilSentinel: THREE.Texture;
  actId: 'act2';
  bossVolt02: THREE.Texture;
  bossVolt02P3: THREE.Texture;
  eliteArcSweeper: THREE.Texture;
  eliteBroodmother: THREE.Texture;
  dispose: () => void;
}

export interface Act3Hd2dPack {
  enemyPrismWeaver: THREE.Texture;
  enemyAuditDrone: THREE.Texture;
  enemyMirageWisp: THREE.Texture;
  enemyOrderAegis: THREE.Texture;
  actId: 'act3';
  bossOmni99: THREE.Texture;
  bossOmni99P4: THREE.Texture;
  eliteHoloSentinel: THREE.Texture;
  eliteMirrorEngineers: THREE.Texture;
  dispose: () => void;
}

export type ActHd2dPack = Act1Hd2dPack | Act2Hd2dPack | Act3Hd2dPack;

/**
 * 统一 HD-2D 图集引用（严格满足 G8 冷启动 <= 1.2 MiB 与切幕零泄漏）：
 * - 首屏大厅加载主角与物流巡逻合图；
 * - 进入战斗时按需加载通用战斗精灵（ensureCombatBaseLoaded）与当前遭遇战专属纹理（ensureEncounterLoaded）；
 * - 切幕调用 setActiveAct(nextAct) 立刻释放上一幕独有 GPU 纹理，防止显存累积增长。
 */
export interface Hd2dSpritePack {
  /** 常驻两列合图，左侧 404、右侧 403。 */
  homeAct1Patrol: THREE.Texture;
  ensurePatrolLoaded: () => void;
  enemyVoltLeech: THREE.Texture | null;
  enemyCapacitorWarden: THREE.Texture | null;
  enemyHydroSkimmer: THREE.Texture | null;
  enemyCoilSentinel: THREE.Texture | null;
  enemyFreightLoader: THREE.Texture | null;
  enemyTurbineDrone: THREE.Texture | null;
  enemyArcStriker: THREE.Texture | null;
  enemyPrismWeaver: THREE.Texture | null;
  enemyAuditDrone: THREE.Texture | null;
  enemyMirageWisp: THREE.Texture | null;
  enemyMirrorStriker: THREE.Texture | null;
  enemySanctuarySeraph: THREE.Texture | null;
  enemyOrderAegis: THREE.Texture | null;
  engineerHover: THREE.Texture;
  mechHero: THREE.Texture;
  spiderWalk: THREE.Texture;
  shieldbotWalk: THREE.Texture;
  truck503: THREE.Texture;
  bossGantry: THREE.Texture;
  bossGantryP3: THREE.Texture;
  bossEye: THREE.Texture;
  bossCapacitor: THREE.Texture;
  /** 按需加载的当前幕精英与 Boss 扩展纹理 */
  courierHover: THREE.Texture | null;
  linggongHover: THREE.Texture | null;
  eliteTwinShield: THREE.Texture | null;
  eliteCrusher: THREE.Texture | null;
  bossVolt02: THREE.Texture | null;
  bossVolt02P3: THREE.Texture | null;
  eliteArcSweeper: THREE.Texture | null;
  eliteBroodmother: THREE.Texture | null;
  bossOmni99: THREE.Texture | null;
  bossOmni99P4: THREE.Texture | null;
  eliteHoloSentinel: THREE.Texture | null;
  eliteMirrorEngineers: THREE.Texture | null;
  activeActId: ActId;
  setActiveAct: (actId: ActId) => void;
  ensureCombatBaseLoaded: () => void;
  ensureEncounterLoaded: (encounterId: EncounterId) => void;
  ensureActLoaded: (actId?: ActId) => void;
  /** 仅加载跨幕调试刷怪所需的额外小怪纹理，绝不切换 activeActId 或释放当前幕战斗贴图 */
  ensureDebugActEnemiesLoaded: (actId: 'act2' | 'act3') => void;
  ensureSquadTexture: (squadId: PlayableSquadId) => THREE.Texture;
  getLoadedTextureCount: () => number;
  dispose: () => void;
}

export type Hd2dEmissiveMode = 'auto' | 'cyan' | 'red' | 'amber' | 'afterimage';

function emissiveModeToFloat(mode: Hd2dEmissiveMode): number {
  switch (mode) {
    case 'cyan':
      return 1.0;
    case 'red':
      return 2.0;
    case 'amber':
      return 3.0;
    case 'afterimage':
      return 4.0;
    default:
      return 0.0;
  }
}

function createHd2dLoader(maxAnisotropy = 4): (file: string, repeatClamp?: boolean) => THREE.Texture {
  const loader = new THREE.TextureLoader();
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  return (file: string, repeatClamp = true): THREE.Texture => {
    const tex = loader.load(`${base}assets/hd2d/${file}`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
    tex.generateMipmaps = true;
    if (repeatClamp) {
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
    }
    return tex;
  };
}

export function loadActHd2dPack(actId: ActId, maxAnisotropy = 4): ActHd2dPack {
  // 整幕预览和按遭遇战加载共用同一套纹理清单与释放路径。
  const loadTex = createHd2dLoader(maxAnisotropy);
  const activeActTextures = new Map<string, THREE.Texture>();
  const load = (file: string) => {
    const tex = loadTex(file);
    activeActTextures.set(file, tex);
    return tex;
  };
  const dispose = () => {
    for (const tex of activeActTextures.values()) tex.dispose();
    activeActTextures.clear();
  };
  if (actId === 'act1')
    return {
      actId,
      dispose,
      bossGantry: load('boss_route01_gantry.webp'),
      bossGantryP3: load('boss_route01_gantry_p3.webp'),
      bossEye: load('boss_route01_eye.webp'),
      bossCapacitor: load('boss_route01_capacitor.webp'),
      eliteTwinShield: load('elite_act1_twinshield.webp'),
      eliteCrusher: load('elite_act1_crusher.webp'),
    };
  if (actId === 'act2')
    return {
      actId,
      dispose,
      ...damEnemies(load),
      ...damSwarmEnemies(load),
      bossVolt02: load('boss_volt02_dynamo.webp'),
      bossVolt02P3: load('boss_volt02_dynamo_p3.webp'),
      eliteArcSweeper: load('elite_act2_sweeper.webp'),
      eliteBroodmother: load('elite_act2_broodmother.webp'),
    };
  return {
    actId,
    dispose,
    ...templeEnemies(load),
    ...templeSwarmEnemies(load),
    bossOmni99: load('boss_omni99_core.webp'),
    bossOmni99P4: load('boss_omni99_omega_p4.webp'),
    eliteHoloSentinel: load('elite_act3_sentinel.webp'),
    eliteMirrorEngineers: load('elite_act3_mirror_mech.webp'),
  };
}

function damEnemies(load: (file: string) => THREE.Texture) {
  return {
    enemyVoltLeech: load('enemy_act2_volt_leech.webp'),
    enemyCapacitorWarden: load('enemy_act2_capacitor_warden.webp'),
  };
}

function damSwarmEnemies(load: (file: string) => THREE.Texture) {
  return {
    enemyHydroSkimmer: load('enemy_act2_hydro_skimmer.webp'),
    enemyCoilSentinel: load('enemy_act2_coil_sentinel.webp'),
  };
}

function templeEnemies(load: (file: string) => THREE.Texture) {
  return {
    enemyPrismWeaver: load('enemy_act3_prism_weaver.webp'),
    enemyAuditDrone: load('enemy_act3_audit_drone.webp'),
  };
}

function templeSwarmEnemies(load: (file: string) => THREE.Texture) {
  return {
    enemyMirageWisp: load('enemy_act3_mirage_wisp.webp'),
    enemyOrderAegis: load('enemy_act3_order_aegis.webp'),
  };
}

export interface LoadHd2dOptions {
  /** 测试或预热场景可设为 true 立刻加载共享战斗包与当前幕全包；默认 false 严格按需懒加载守住 G8 首屏 <= 1.2 MiB */
  eagerLoad?: boolean;
}

/**
 * 加载按幕与按遭遇战分包的 HD-2D WebP 原画精灵图集（严格满足 G8 懒加载、首屏 <= 1.2 MiB 与显存预算）：
 * - 首屏大厅（ready）仅加载主角和轻量巡逻合图，切幕后按需加载对应的巡逻精灵；
 * - 开战时调用 ensureCombatBaseLoaded() + ensureEncounterLoaded(encounterId) 精准按需拉取；
 * - 切幕调用 setActiveAct(nextAct) 立即 dispose 上一幕所有独有纹理，杜绝显存累计增长！
 */
export function loadHd2dSpritePack(
  maxAnisotropy = 4,
  initialActId: ActId = 'act1',
  options: LoadHd2dOptions = {},
): Hd2dSpritePack {
  const loadTex = createHd2dLoader(maxAnisotropy);
  const engineerHover = loadTex('engineer_hover_hero.webp');
  const homeAct1Patrol = loadTex('home_act1_patrol_hd2d.webp');
  const fallbackTex = engineerHover;

  let combatBaseLoaded = false;
  let mechHeroTex: THREE.Texture | null = null;
  let spiderWalkTex: THREE.Texture | null = null;
  let shieldbotWalkTex: THREE.Texture | null = null;
  let truck503Tex: THREE.Texture | null = null;
  let linggongHoverTex: THREE.Texture | null = null;

  /** 当前幕已按需加载的独立纹理表（切幕时一次性全部 dispose） */
  const activeActTextures = new Map<string, THREE.Texture>();
  /** 跨幕调试刷怪单独加载的临时敌人纹理表（不覆盖 activeActId，切幕或销毁时统一释放） */
  const debugExtraTextures = new Map<string, THREE.Texture>();

  const loadActTexOnce = (file: string): THREE.Texture => {
    const existing = activeActTextures.get(file);
    if (existing) return existing;
    const reused = debugExtraTextures.get(file);
    if (reused) {
      debugExtraTextures.delete(file);
      activeActTextures.set(file, reused);
      return reused;
    }
    const tex = loadTex(file);
    activeActTextures.set(file, tex);
    return tex;
  };

  const loadDebugExtraTexOnce = (file: string): THREE.Texture => {
    const active = activeActTextures.get(file);
    if (active) return active;
    const existing = debugExtraTextures.get(file);
    if (existing) return existing;
    const tex = loadTex(file);
    debugExtraTextures.set(file, tex);
    return tex;
  };

  const disposeActTextures = () => {
    for (const tex of activeActTextures.values()) {
      tex.dispose();
    }
    activeActTextures.clear();
    for (const tex of debugExtraTextures.values()) {
      tex.dispose();
    }
    debugExtraTextures.clear();
    pack.enemyVoltLeech = null;
    pack.enemyCapacitorWarden = null;
    pack.enemyHydroSkimmer = null;
    pack.enemyCoilSentinel = null;
    pack.enemyFreightLoader = null;
    pack.enemyTurbineDrone = null;
    pack.enemyArcStriker = null;
    pack.enemyPrismWeaver = null;
    pack.enemyAuditDrone = null;
    pack.enemyMirageWisp = null;
    pack.enemyMirrorStriker = null;
    pack.enemySanctuarySeraph = null;
    pack.enemyOrderAegis = null;
    pack.bossGantry = fallbackTex;
    pack.bossGantryP3 = fallbackTex;
    pack.bossEye = fallbackTex;
    pack.bossCapacitor = fallbackTex;
    pack.eliteTwinShield = null;
    pack.eliteCrusher = null;
    pack.bossVolt02 = null;
    pack.bossVolt02P3 = null;
    pack.eliteArcSweeper = null;
    pack.eliteBroodmother = null;
    pack.bossOmni99 = null;
    pack.bossOmni99P4 = null;
    pack.eliteHoloSentinel = null;
    pack.eliteMirrorEngineers = null;
  };

  const pack: Hd2dSpritePack = {
    homeAct1Patrol,
    engineerHover,
    mechHero: fallbackTex,
    spiderWalk: fallbackTex,
    shieldbotWalk: fallbackTex,
    truck503: fallbackTex,
    bossGantry: fallbackTex,
    bossGantryP3: fallbackTex,
    bossEye: fallbackTex,
    bossCapacitor: fallbackTex,
    courierHover: null,
    linggongHover: null,
    enemyVoltLeech: null,
    enemyCapacitorWarden: null,
    enemyHydroSkimmer: null,
    enemyCoilSentinel: null,
    enemyFreightLoader: null,
    enemyTurbineDrone: null,
    enemyArcStriker: null,
    enemyPrismWeaver: null,
    enemyAuditDrone: null,
    enemyMirageWisp: null,
    enemyMirrorStriker: null,
    enemySanctuarySeraph: null,
    enemyOrderAegis: null,
    eliteTwinShield: null,
    eliteCrusher: null,
    bossVolt02: null,
    bossVolt02P3: null,
    eliteArcSweeper: null,
    eliteBroodmother: null,
    bossOmni99: null,
    bossOmni99P4: null,
    eliteHoloSentinel: null,
    eliteMirrorEngineers: null,
    activeActId: initialActId,

    ensureCombatBaseLoaded() {
      if (combatBaseLoaded) return;
      combatBaseLoaded = true;
      mechHeroTex = loadTex('mech_engineer_hero.webp');
      spiderWalkTex = loadTex('spider_walk_sheet.webp');
      shieldbotWalkTex = loadTex('shieldbot_walk_sheet.webp');
      truck503Tex = loadTex('truck_503_enemy.webp');
      pack.mechHero = mechHeroTex;
      pack.spiderWalk = spiderWalkTex;
      pack.shieldbotWalk = shieldbotWalkTex;
      pack.truck503 = truck503Tex;
    },

    // 大厅和实战复用同一对精灵。切幕时由 activeActTextures 统一回收。
    ensurePatrolLoaded() {
      if (pack.activeActId === 'act2' && !pack.enemyVoltLeech) Object.assign(pack, damEnemies(loadActTexOnce));
      if (pack.activeActId === 'act3' && !pack.enemyPrismWeaver) Object.assign(pack, templeEnemies(loadActTexOnce));
    },

    ensureEncounterLoaded(encounterId: EncounterId) {
      pack.ensurePatrolLoaded();
      if (pack.activeActId === 'act2' && (!pack.enemyHydroSkimmer || !pack.enemyCoilSentinel)) {
        Object.assign(pack, damSwarmEnemies(loadActTexOnce));
      } else if (pack.activeActId === 'act3' && (!pack.enemyMirageWisp || !pack.enemyOrderAegis)) {
        Object.assign(pack, templeSwarmEnemies(loadActTexOnce));
      }
      switch (encounterId) {
        case 'elite_1_1_twin_shield':
          pack.eliteTwinShield = loadActTexOnce('elite_act1_twinshield.webp');
          break;
        case 'elite_1_2_crusher_rig':
          pack.eliteCrusher = loadActTexOnce('elite_act1_crusher.webp');
          pack.enemyFreightLoader = loadActTexOnce('enemy_stage1_2_freight_loader.webp');
          break;
        case 'boss_route01':
          pack.bossGantry = loadActTexOnce('boss_route01_gantry.webp');
          pack.bossGantryP3 = loadActTexOnce('boss_route01_gantry_p3.webp');
          pack.bossEye = loadActTexOnce('boss_route01_eye.webp');
          pack.bossCapacitor = loadActTexOnce('boss_route01_capacitor.webp');
          break;
        case 'elite_2_1_arc_sweeper':
          pack.eliteArcSweeper = loadActTexOnce('elite_act2_sweeper.webp');
          break;
        case 'elite_2_2_spider_broodmother':
          pack.eliteBroodmother = loadActTexOnce('elite_act2_broodmother.webp');
          pack.enemyTurbineDrone = loadActTexOnce('enemy_stage2_2_turbine_drone.webp');
          break;
        case 'boss_volt02':
          pack.bossVolt02 = loadActTexOnce('boss_volt02_dynamo.webp');
          pack.bossVolt02P3 = loadActTexOnce('boss_volt02_dynamo_p3.webp');
          pack.enemyArcStriker = loadActTexOnce('enemy_stage2_3_arc_striker.webp');
          break;
        case 'elite_3_1_holo_sentinel':
          pack.eliteHoloSentinel = loadActTexOnce('elite_act3_sentinel.webp');
          break;
        case 'elite_3_2_mirror_engineers':
          pack.eliteMirrorEngineers = loadActTexOnce('elite_act3_mirror_mech.webp');
          pack.enemyMirrorStriker = loadActTexOnce('enemy_stage3_2_mirror_striker.webp');
          break;
        case 'boss_omni99':
          pack.bossOmni99 = loadActTexOnce('boss_omni99_core.webp');
          pack.bossOmni99P4 = loadActTexOnce('boss_omni99_omega_p4.webp');
          pack.enemySanctuarySeraph = loadActTexOnce('enemy_stage3_3_sanctuary_seraph.webp');
          break;
      }
    },

    ensureActLoaded(targetAct?: ActId) {
      const act = targetAct ?? pack.activeActId;
      if (act !== pack.activeActId) {
        pack.setActiveAct(act);
      }
      if (act === 'act1') {
        pack.ensureEncounterLoaded('elite_1_1_twin_shield');
        pack.ensureEncounterLoaded('elite_1_2_crusher_rig');
        pack.ensureEncounterLoaded('boss_route01');
      } else if (act === 'act2') {
        pack.ensureEncounterLoaded('elite_2_1_arc_sweeper');
        pack.ensureEncounterLoaded('elite_2_2_spider_broodmother');
        pack.ensureEncounterLoaded('boss_volt02');
      } else {
        pack.ensureEncounterLoaded('elite_3_1_holo_sentinel');
        pack.ensureEncounterLoaded('elite_3_2_mirror_engineers');
        pack.ensureEncounterLoaded('boss_omni99');
      }
    },

    ensureDebugActEnemiesLoaded(targetAct: 'act2' | 'act3') {
      if (targetAct === 'act2') {
        if (!pack.enemyVoltLeech || !pack.enemyCapacitorWarden) {
          Object.assign(pack, damEnemies(loadDebugExtraTexOnce));
        }
        if (!pack.enemyHydroSkimmer || !pack.enemyCoilSentinel) {
          Object.assign(pack, damSwarmEnemies(loadDebugExtraTexOnce));
        }
        if (!pack.enemyTurbineDrone) pack.enemyTurbineDrone = loadDebugExtraTexOnce('enemy_stage2_2_turbine_drone.webp');
        if (!pack.enemyArcStriker) pack.enemyArcStriker = loadDebugExtraTexOnce('enemy_stage2_3_arc_striker.webp');
      } else if (targetAct === 'act3') {
        if (!pack.enemyPrismWeaver || !pack.enemyAuditDrone) {
          Object.assign(pack, templeEnemies(loadDebugExtraTexOnce));
        }
        if (!pack.enemyMirageWisp || !pack.enemyOrderAegis) {
          Object.assign(pack, templeSwarmEnemies(loadDebugExtraTexOnce));
        }
        if (!pack.enemyMirrorStriker) pack.enemyMirrorStriker = loadDebugExtraTexOnce('enemy_stage3_2_mirror_striker.webp');
        if (!pack.enemySanctuarySeraph) pack.enemySanctuarySeraph = loadDebugExtraTexOnce('enemy_stage3_3_sanctuary_seraph.webp');
      }
    },

    setActiveAct(nextAct: ActId) {
      if (pack.activeActId === nextAct) return;
      disposeActTextures();
      pack.activeActId = nextAct;
    },

    ensureSquadTexture(squadId: PlayableSquadId): THREE.Texture {
      if (squadId === 'couriers') {
        return pack.courierHover ??= loadTex('courier_hover_hero.webp');
      }
      if (squadId === 'electricians') {
        if (!linggongHoverTex) {
          linggongHoverTex = loadTex('linggong_hover_hero.webp');
          pack.linggongHover = linggongHoverTex;
        }
        return linggongHoverTex;
      }
      return engineerHover;
    },

    getLoadedTextureCount(): number {
      const combatCount = combatBaseLoaded ? 4 : 0;
      return 2 + combatCount + activeActTextures.size + debugExtraTextures.size + (pack.courierHover ? 1 : 0) + (linggongHoverTex ? 1 : 0);
    },

    dispose: () => {
      homeAct1Patrol.dispose();
      engineerHover.dispose();
      mechHeroTex?.dispose();
      spiderWalkTex?.dispose();
      shieldbotWalkTex?.dispose();
      truck503Tex?.dispose();
      mechHeroTex = null;
      spiderWalkTex = null;
      shieldbotWalkTex = null;
      truck503Tex = null;
      combatBaseLoaded = false;
      disposeActTextures();
      pack.courierHover?.dispose();
      pack.courierHover = null;
      linggongHoverTex?.dispose();
      linggongHoverTex = null;
      pack.linggongHover = null;
    },
  };

  if (options.eagerLoad) {
    pack.ensureCombatBaseLoaded();
    pack.ensureActLoaded(initialActId);
  }

  return pack;
}

const HD2D_SHARED_FRAGMENT_HELPERS = /* glsl */ `
  vec3 applyHd2dLighting(
    vec3 col,
    vec2 localUv,
    float distFromCam,
    float hitFlash,
    float charred,
    float libWarmth,
    float emissiveBoost,
    float emissiveMode,
    vec3 tint,
    vec3 fogColor,
    float fogNear,
    float fogFar,
    float uTime
  ) {
    // 1) 轻度垂直环境光梯度 + 冷灰走廊基底校准，让角色双脚压实阴影、肩盔吃顶光！
    float vGrad = mix(0.84, 1.09, smoothstep(0.05, 0.92, localUv.y));
    vec3 lit = col * vGrad * tint;

    // 2) 选择性 HDR 自发光增强（触发 UnrealBloomPass 仅点亮青蓝电池灯、猩红电子眼、炽热铜线圈！）
    float cyanMask = smoothstep(0.32, 0.72, col.b) * smoothstep(0.26, 0.65, col.g) * smoothstep(0.45, 0.14, col.r);
    float redMask = smoothstep(0.28, 0.72, col.r) * smoothstep(0.16, 0.48, col.r - max(col.g, col.b));
    float amberMask = smoothstep(0.48, 0.88, col.r) * smoothstep(0.14, 0.55, col.g) * smoothstep(0.22, 0.05, col.b);

    float emiMask = 0.0;
    vec3 emiCol = vec3(0.0);
    if (emissiveMode > 0.5 && emissiveMode < 1.5) {
      emiMask = cyanMask;
      emiCol = vec3(0.26, 1.45, 1.95);
    } else if (emissiveMode >= 1.5 && emissiveMode < 2.5) {
      emiMask = redMask;
      emiCol = vec3(1.85, 0.16, 0.24);
    } else if (emissiveMode >= 2.5 && emissiveMode < 3.5) {
      emiMask = amberMask;
      emiCol = vec3(1.95, 0.92, 0.18);
    } else if (emissiveMode < 0.5) {
      emiMask = max(cyanMask, max(redMask, amberMask * 0.65));
      emiCol = col * 1.65;
    }

    // 3) 电容舱击毁焦黑断电态（熄灭热光 + 间歇短路橙色电火花）
    if (charred > 0.01) {
      float gray = dot(lit, vec3(0.2126, 0.7152, 0.0722));
      vec3 darkMetal = vec3(gray * 0.26) * vec3(0.95, 0.88, 0.86);
      float spark = smoothstep(0.92, 1.0, sin(uTime * 34.0 + localUv.y * 19.0)) * smoothstep(0.2, 0.8, localUv.y);
      darkMetal += vec3(1.6, 0.55, 0.15) * spark * 0.45;
      lit = mix(lit, darkMetal, charred);
      emiMask *= (1.0 - charred);
    }

    lit += emiCol * emiMask * emissiveBoost;

    // 4) 漫画级受击白闪：严格保护粗黑墨线轮廓不发白，仅将受光装甲面推亮！（对标 Cuphead / Hi-Fi RUSH / 打啪叽！）
    if (hitFlash > 0.005) {
      float inkProtect = smoothstep(0.05, 0.22, dot(col, vec3(0.299, 0.587, 0.114)));
      lit = mix(lit, vec3(1.65, 1.48, 1.25), clamp(hitFlash * 0.72, 0.0, 0.78) * inkProtect);
    }

    // 5) 3 秒暖阳解放沐浴（与走廊天窗金色光线完全一致）
    if (libWarmth > 0.005) {
      vec3 warmLit = lit * vec3(1.18, 1.04, 0.82) + vec3(0.16, 0.11, 0.03) * smoothstep(0.2, 0.95, localUv.y);
      lit = mix(lit, warmLit, libWarmth);
    }

    // 6) 真实 3D 走廊距离雾（远端自然融入工业冷雾，近处通透清晰）
    float fogFactor = smoothstep(fogNear, fogFar, distFromCam);
    lit = mix(lit, fogColor, fogFactor);
    return lit;
  }
`;

export interface Hd2dMaterialOptions {
  map: THREE.Texture;
  cols?: number;
  emissiveMode?: Hd2dEmissiveMode;
  emissiveBoost?: number;
  transparent?: boolean;
  additive?: boolean;
  tint?: THREE.ColorRepresentation;
  alphaCutoff?: number;
  alpha?: number;
}

/**
 * 单体 HD-2D 精灵材质（用于 ROUTE-01 龙门巨构、独立旋转主眼、双翼散热电容舱、快运电青残影）。
 * 默认使用透明镂空 Alpha-Cutout + 写入深度缓冲，保证与 3D 护盾/全息门/黑曜石镜面反射 100% 精准前后遮挡！
 */
export function createHd2dSpriteMaterial(opts: Hd2dMaterialOptions): THREE.ShaderMaterial {
  const isTransparent = Boolean(opts.transparent || opts.additive);
  return new THREE.ShaderMaterial({
    transparent: isTransparent,
    depthWrite: !isTransparent,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: opts.map },
      uCols: { value: opts.cols ?? 1.0 },
      uFrame: { value: 0.0 },
      uHitFlash: { value: 0.0 },
      uCharred: { value: 0.0 },
      uLiberationWarmth: { value: 0.0 },
      uEmissiveBoost: { value: opts.emissiveBoost ?? 0.65 },
      uEmissiveMode: { value: emissiveModeToFloat(opts.emissiveMode ?? 'auto') },
      uTint: { value: new THREE.Color(opts.tint ?? '#ffffff') },
      uAlpha: { value: 1.0 },
      uAlphaCutoff: { value: opts.alphaCutoff ?? 0.44 },
      uFogColor: { value: new THREE.Color('#d2c8ba') },
      uFogNear: { value: 36.0 },
      uFogFar: { value: 78.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uCols;
      uniform float uFrame;
      uniform float uHitFlash;
      uniform float uCharred;
      uniform float uLiberationWarmth;
      uniform float uEmissiveBoost;
      uniform float uEmissiveMode;
      uniform vec3 uTint;
      uniform float uAlpha;
      uniform float uAlphaCutoff;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vWorldPos;

      ${HD2D_SHARED_FRAGMENT_HELPERS}

      void main() {
        float colIdx = mod(floor(uFrame + 0.5), max(1.0, uCols));
        // 帧内微收 0.002 UV 边距彻底杜绝邻帧 bilinear 渗透线
        float localU = mix(0.002, 0.998, vUv.x);
        vec2 atlasUv = vec2((colIdx + localU) / max(1.0, uCols), vUv.y);
        vec4 tex = texture2D(uMap, atlasUv);

        if (uEmissiveMode > 3.5) {
          // 快运电青全息残影模式
          if (tex.a < 0.2) discard;
          float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
          float scan = 0.82 + 0.18 * sin(vUv.y * 80.0 - uTime * 18.0);
          vec3 holo = mix(vec3(0.14, 1.05, 1.68), vec3(0.58, 1.95, 2.35), smoothstep(0.12, 0.82, luma));
          gl_FragColor = vec4(holo * scan, tex.a * uAlpha);
          return;
        }

        if (tex.a < uAlphaCutoff) discard;
        float dist = length(cameraPosition - vWorldPos);
        vec3 col = applyHd2dLighting(
          tex.rgb,
          vUv,
          dist,
          uHitFlash,
          uCharred,
          uLiberationWarmth,
          uEmissiveBoost,
          uEmissiveMode,
          uTint,
          uFogColor,
          uFogNear,
          uFogFar,
          uTime
        );
        gl_FragColor = vec4(col, tex.a * uAlpha);
      }
    `,
  });
}

/**
 * 高性能实例化 HD-2D 精灵材质（仅占 1 DrawCall 即可驱动整支 7 人工程班或 24 台蜘蛛/盾卫！）：
 * 通过实例化属性 aFrame / aHitFlash 为每个单位独立驱动奔跑/爬行帧相位与受击闪白！
 */
export function createInstancedHd2dSpriteMaterial(opts: Hd2dMaterialOptions): THREE.ShaderMaterial {
  const isTransparent = Boolean(opts.transparent) || (opts.alpha !== undefined && opts.alpha < 0.99);
  return new THREE.ShaderMaterial({
    transparent: isTransparent,
    depthWrite: !isTransparent,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: opts.map },
      uCols: { value: opts.cols ?? 1.0 },
      uAlpha: { value: opts.alpha ?? 1.0 },
      uLiberationWarmth: { value: 0.0 },
      uEmissiveBoost: { value: opts.emissiveBoost ?? 0.72 },
      uEmissiveMode: { value: emissiveModeToFloat(opts.emissiveMode ?? 'auto') },
      uTint: { value: new THREE.Color(opts.tint ?? '#ffffff') },
      uAlphaCutoff: { value: opts.alphaCutoff ?? 0.44 },
      uFogColor: { value: new THREE.Color('#d2c8ba') },
      uFogNear: { value: 36.0 },
      uFogFar: { value: 78.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aFrame;
      attribute float aHitFlash;
      attribute vec3 aTint;
      attribute float aRole;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vFrame;
      varying float vHitFlash;
      varying vec3 vInstTint;
      varying float vRole;

      void main() {
        vUv = uv;
        vFrame = aFrame;
        vHitFlash = aHitFlash;
        vInstTint = aTint;
        vRole = aRole;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uCols;
      uniform float uAlpha;
      uniform float uLiberationWarmth;
      uniform float uEmissiveBoost;
      uniform float uEmissiveMode;
      uniform vec3 uTint;
      uniform float uAlphaCutoff;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uTime;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vFrame;
      varying float vHitFlash;
      varying vec3 vInstTint;
      varying float vRole;

      ${HD2D_SHARED_FRAGMENT_HELPERS}

      void main() {
        float colIdx = mod(floor(vFrame + 0.5), max(1.0, uCols));
        float localU = mix(0.003, 0.997, vUv.x);
        vec2 atlasUv = vec2((colIdx + localU) / max(1.0, uCols), vUv.y);
        vec4 tex = texture2D(uMap, atlasUv);
        if (uEmissiveMode > 3.5) {
          if (tex.a < 0.2) discard;
          float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
          float scan = 0.82 + 0.18 * sin(vUv.y * 80.0 - uTime * 18.0);
          vec3 holo = mix(vec3(0.14, 1.05, 1.68), vec3(0.58, 1.95, 2.35), smoothstep(0.12, 0.82, luma));
          gl_FragColor = vec4(holo * scan, tex.a * uAlpha);
          return;
        }
        if (tex.a < uAlphaCutoff) discard;

        // 零额外 DrawCall 精准工装/头盔分区涂装替换（100% 保留纯黑漫画墨线，彻底消灭 5 人克隆感！）：
        // vRole 1 = 领队老周（炽橙红安全背心 + 亮金头盔）
        // vRole 2 = 快运阿驰（电光青蓝冲锋夹克 + 酷白青盔）
        // vRole 3 = 重焊铁叔（深枪灰重工甲 + 橙红肩标）
        vec3 baseRgb = tex.rgb;
        if (vRole > 0.5) {
          // 注意：sRGB 纹理采样在片元着色器内已解码至线性色空间，线性阈值需精确匹配暗墨线 (<0.012) 与工装蓝布料！
          float luma = dot(baseRgb, vec3(0.2126, 0.7152, 0.0722));
          float inkSafe = smoothstep(0.01, 0.038, luma);
          // 识别线性空间中的钴蓝工装外套（排除青白高亮电池灯与纯黑墨线）
          float jacketBlue = smoothstep(0.012, 0.055, baseRgb.b - baseRgb.r) * smoothstep(0.28, 0.11, baseRgb.g) * inkSafe;
          // 识别原画顶部的安全帽金黄（localUv.y > 0.72）
          float helmetGold = smoothstep(0.05, 0.18, baseRgb.r - baseRgb.b) * smoothstep(0.7, 0.78, vUv.y) * inkSafe;
          if (vRole < 1.5) {
            // 领队老周：醒目高饱和炽橙安全背心（与新漫改头像 100% 统一！）+ 耀眼金盔
            vec3 captainOrange = vec3(0.92, 0.16, 0.015) * (0.35 + sqrt(luma) * 1.45);
            baseRgb = mix(baseRgb, captainOrange, jacketBlue * 0.94);
            baseRgb = mix(baseRgb, baseRgb * vec3(1.18, 1.06, 0.8), helmetGold * 0.65);
          } else if (vRole < 2.5) {
            // 快运阿驰：高饱和电光青风衣 + 极地白青头盔！
            vec3 courierCyan = vec3(0.02, 0.58, 0.88) * (0.38 + sqrt(luma) * 1.35);
            vec3 courierHelmet = vec3(0.68, 0.94, 1.0) * (0.45 + sqrt(luma) * 0.95);
            baseRgb = mix(baseRgb, courierCyan, jacketBlue * 0.94);
            baseRgb = mix(baseRgb, courierHelmet, helmetGold * 0.94);
          } else if (vRole < 3.5) {
            // 重焊铁叔：冷暗钛灰重工服 + 猩红重工盔！
            vec3 welderSlate = vec3(0.16, 0.2, 0.24) * (0.4 + sqrt(luma) * 1.3);
            vec3 welderHelmet = vec3(0.84, 0.08, 0.05) * (0.4 + sqrt(luma) * 1.25);
            baseRgb = mix(baseRgb, welderSlate, jacketBlue * 0.9);
            baseRgb = mix(baseRgb, welderHelmet, helmetGold * 0.94);
          }
        }

        float dist = length(cameraPosition - vWorldPos);
        vec3 col = applyHd2dLighting(
          baseRgb,
          vUv,
          dist,
          vHitFlash,
          0.0,
          uLiberationWarmth,
          uEmissiveBoost,
          uEmissiveMode,
          uTint * vInstTint,
          uFogColor,
          uFogNear,
          uFogFar,
          uTime
        );
        gl_FragColor = vec4(col, tex.a * uAlpha);
      }
    `,
  });
}
