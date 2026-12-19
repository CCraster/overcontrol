import {
  getWeaponDisplayName,
  MECHANIC_COUNTER_RULES,
  OMNI_RING_ANGLE_MULT,
  type PlayableSquadId,
  type StageId,
} from './campaign';
import type { WeaponId } from './types';

const fmtMult = (n: number) => `${n.toFixed(2)}x`;
const fmtPct = (n: number) => `${Math.round(n * 100)}%`;
const fmtSec = (n: number) => `${n.toFixed(1)} 秒`;

export type TrainingDrillId =
  | 'gates_and_gold'
  | 'dash_and_sniper'
  | 'barrel_and_truck'
  | 'shield_and_healer'
  | 'weapons_and_crates'
  | 'dam_conduit_emp'
  | 'sanctuary_mirage_audit'
  | 'elite_1_1_drill'
  | 'elite_1_2_drill'
  | 'elite_2_1_drill'
  | 'elite_2_2_drill'
  | 'elite_3_1_drill'
  | 'elite_3_2_drill'
  | 'boss_act1_route01'
  | 'boss_act2_volt02'
  | 'boss_act3_omni99'
  | 'boss_act3_omni_omega'
  | 'overcontrol_burst_drill';

export type TrainingDrillGroup = 'core' | 'act' | 'elites' | 'bosses';

export type ArchiveCategory = 'enemies' | 'elites' | 'bosses' | 'weapons_props';

export type ArchiveIllustrationId =
  | 'enemy_sniper_drone'
  | 'enemy_crane_builder'
  | 'enemy_healer_bot'
  | 'enemy_patch_drone'
  | 'wpn_rivet_rifle'
  | 'wpn_dual_pulse'
  | 'wpn_arc_coil'
  | 'wpn_overload_gatling'
  | 'wpn_micro_missiles'
  | 'wpn_sonic_cannon'
  | 'wpn_breach_shotgun'
  | 'mech_gates_gold'
  | 'mech_dam_grid'
  | 'mech_mirage_relay'
  | 'mech_overcontrol_burst';

export interface TrainingDrillObjectiveDef {
  id: string;
  label: string;
}

export interface TrainingDrillDef {
  id: TrainingDrillId;
  order: number;
  code: string;
  group: TrainingDrillGroup;
  title: string;
  categoryLabel: string;
  stageId: StageId;
  squadId: PlayableSquadId;
  startWeaponId?: WeaponId;
  summary: string;
  keyTechniques: readonly string[];
  /** 课程目标唯一事实源：演练目录预览与实战 HUD 判定共享同一组定义（P2-R3-07）。 */
  objectives: readonly TrainingDrillObjectiveDef[];
  objectiveHints: readonly string[];
  coachTip: string;
}

export interface TacticalArchiveEntry {
  id: string;
  category: ArchiveCategory;
  code: string;
  name: string;
  actTag: string;
  /** 相对 public/ 的真实战斗立绘路径（与战斗渲染实体严格一对一） */
  imagePath?: string;
  /** 若贴图为横向雪碧图，精确标注帧列数（与战斗渲染 cols 完全一致） */
  spriteSheetCols?: number;
  /** 无独立 HD-2D 立绘的程序化 3D 敌兵、武器与机制，绑定专属美漫战术矢量插画 */
  illustrationId?: ArchiveIllustrationId;
  accentColor: string;
  roleSummary: string;
  signatureMoves: readonly string[];
  armorOrTriggerNote?: string;
  counterTips: readonly string[];
  drillId: TrainingDrillId;
}

function defineDrill(spec: Omit<TrainingDrillDef, 'objectiveHints'>): TrainingDrillDef {
  return {
    ...spec,
    objectiveHints: spec.objectives.map((o) => o.label),
  };
}

export const TRAINING_DRILLS: readonly TrainingDrillDef[] = [
  // ========== 基础与武器技巧（5 课） ==========
  defineDrill({
    id: 'gates_and_gold',
    order: 1,
    code: 'DRILL-01',
    group: 'core',
    title: '翻门增援、金门超频与互斥取舍',
    categoryLabel: '基础控兵',
    stageId: '1-1',
    squadId: 'engineers',
    summary: '练习射击红门翻蓝、继续集火升金星超频门，以及追射横移门与真实互斥通道（补给 vs 高额红门二选一）。',
    keyTechniques: ['红门翻蓝', '金星超频（12s超频+炮台+导弹）', '横移门追射', '互斥通道二选一'],
    objectives: [
      { id: 'flip_and_enter', label: '开火将红门翻正为蓝/金门并穿过同一扇门增援' },
      { id: 'mutex_choice', label: '在互斥排击破押运车或过互斥门（体验对侧锁死）' },
    ],
    coachTip: '开火把红色减员门翻正成蓝门，继续集火升金星超频门可得增援、12 秒超频、18 秒炮台与 4 枚导弹；同排互斥组拿一侧会立刻锁死另一侧！',
  }),
  defineDrill({
    id: 'dash_and_sniper',
    order: 2,
    code: 'DRILL-02',
    group: 'core',
    title: '滑步冲刺、激光墙与 401 狙击反杀',
    categoryLabel: '身法躲避',
    stageId: '1-2',
    squadId: 'couriers',
    summary: '练习激光墙错位与 401 狙击红线极限切道（无受击/无护盾硬吃），并抓住狙击破盾后的 2.2 秒 1.75x 易伤窗口击落它。',
    keyTechniques: ['激光墙错位避险', '401 红线无伤躲避', '破盾 1.75x 易伤反杀'],
    objectives: [
      { id: 'dodge_laser_or_sniper', label: '无伤躲避 1 次 401 狙击红线或激光墙极限闪避' },
      { id: 'kill_sniper', label: '在 401 狙击无人机开火破盾后将其击落' },
    ],
    coachTip: '401 狙击机首轮红线蓄能时自带高空锁血偏导盾，先滑去安全车道无伤躲开红线（护盾硬扛不算闪避），落地破盾瞬间立刻切回反杀！',
  }),
  defineDrill({
    id: 'barrel_and_truck',
    order: 3,
    code: 'DRILL-03',
    group: 'core',
    title: '高爆橙核与 503 重甲货车借刀',
    categoryLabel: '第一幕核心',
    stageId: '1-3',
    squadId: 'engineers',
    summary: '引爆橙核油桶清场（相邻油桶可触发链式殉爆并叠加 +13 越权充能），并诱导 503 重甲无人货车锁道冲锋：切道无伤闪避、借刀碾杀同道敌军，或趁冲锋 2.4s 易伤/撞爆橙核反杀。',
    keyTechniques: ['高爆橙核穿透重甲', '相邻油桶链式殉爆充能', '503 货车诱锁切道', 'AI 内讧借刀碾压'],
    objectives: [
      { id: 'explode_barrel', label: '主动切道射击或诱撞引爆 1 颗高爆橙核油桶' },
      { id: 'truck_counter', label: '诱发 503 冲锋后无伤切道躲避 / 借刀击杀 / 冲锋击毁' },
    ],
    coachTip: '503 货车冲锋前车头重甲极厚且带锁血，高爆橙核撞击可直接穿透重甲；等琥珀锁道红灯亮起切去安全道，既可借刀清怪又能趁冲锋易伤反打！',
  }),
  defineDrill({
    id: 'shield_and_healer',
    order: 4,
    code: 'DRILL-04',
    group: 'core',
    title: '403 盾卫绕翼、200 维修断奶与吊机',
    categoryLabel: '敌兵克制',
    stageId: '1-2',
    squadId: 'couriers',
    summary: '练习引盾绕翼击杀 403 自适应盾卫、在 200 维修机拉出绿光治疗触发破盾后优先点杀，并应对 408 吊机空投路障。',
    keyTechniques: ['引盾绕翼暴击', '200 维修机断奶反杀', '408 吊机空投后易伤收割'],
    objectives: [
      { id: 'kill_shield', label: '绕翼或破盾击杀 1 台 403 自适应盾卫' },
      { id: 'kill_healer', label: '切断治疗光束并击杀 1 台 200 保洁维修机' },
    ],
    coachTip: '先在一侧引 403 盾卫举盾，再切去无盾侧翼爆发；200 维修机伴随友军时会拉出翠绿光束回血并随即解除锁血进入 2 秒易伤，立刻切道点杀！',
  }),
  defineDrill({
    id: 'weapons_and_crates',
    order: 5,
    code: 'DRILL-05',
    group: 'core',
    title: '军火箱三选一与武器特长反制',
    categoryLabel: '武器进阶',
    stageId: '1-3',
    squadId: 'electricians',
    summary: `击碎军火箱并完成三选一（换装超频/提取常驻模块/拆解补盾），实操电弧链闪、4 类特武（声波炮/穿甲重霰弹/${getWeaponDisplayName('overload_gatling')}/追踪微导弹）实射或声波炮震退全速冲锋的 503 货车。`,
    keyTechniques: ['军火箱三选一完整结算', '高压电弧链闪清群', '4 类军火箱特武实射', '声波炮震退冲锋货车'],
    objectives: [
      { id: 'open_crate', label: '打破军火箱并在弹窗中完成三选一' },
      { id: 'weapon_trait', label: '触发 1 次电弧链闪、特武实射或声波炮震退冲锋货车' },
    ],
    coachTip: `打碎军火箱后务必在弹窗中选定换装、提取常驻模块或拆解；除电弧链闪外，使用声波炮、穿甲重霰弹、${getWeaponDisplayName('overload_gatling')}或追踪微导弹实射（含声波震退冲锋货车）均可完成武器特长检验！`,
  }),

  // ========== 第二、三幕专属场地机制（2 课） ==========
  defineDrill({
    id: 'dam_conduit_emp',
    order: 6,
    code: 'DRILL-06',
    group: 'act',
    title: '大坝断路、电容 EMP 与电蛭/守卫',
    categoryLabel: '第二幕核心',
    stageId: '2-1',
    squadId: 'electricians',
    summary: '射断同侧蓝色断路器熄灭高压电弧带，充能过载电容柱释放 10m 破盾 EMP，并反制跨道跃迁电蛭与脉冲电容守卫。',
    keyTechniques: ['断路器熄灭电弧带', '过载电容柱 10m EMP', '跃迁电蛭落地易伤', '电容守卫放电后破招'],
    objectives: [
      { id: 'cut_breaker', label: '射断 1 处蓝色断路器熄灭电弧带' },
      { id: 'trigger_emp', label: '充满 1 座过载电容柱释放 10m EMP' },
    ],
    coachTip: '地面电弧带预警时优先打左道蓝色断路器直接灭电；右道过载电容柱吃电弧枪充能翻倍，满电放出 10 米大范围 EMP 破盾眩晕！',
  }),
  defineDrill({
    id: 'sanctuary_mirage_audit',
    order: 7,
    code: 'DRILL-07',
    group: 'act',
    title: '圣殿假门、棱镜破幻、补丁扫描与接力',
    categoryLabel: '第三幕核心',
    stageId: '3-2',
    squadId: 'couriers',
    startWeaponId: 'sonic_cannon',
    summary: '主动切道试射识破闪烁假门触发战友接力支援，切至幻影侧亲手击碎全息幻影，再回真身侧击杀棱镜织网者，并体验补丁扫描机的偏好车道预测。',
    keyTechniques: ['切道试射破假门', '先碎幻影再杀棱镜真身', '补丁扫描机偏好预测躲避', '苏念/阿驰战友接力支援'],
    objectives: [
      { id: 'reveal_mirage', label: '切道开火试射识破 1 扇海市蜃楼假门' },
      { id: 'kill_weaver', label: '切道亲手击碎全息幻影，再回真身侧击杀棱镜织网者' },
    ],
    coachTip: '先切到左道用声波炮一发戳穿闪烁假门并触发战友接力；接着切去右道打碎全息幻影解除真身折射锁血，再回左道收割 2.8s 易伤真身！',
  }),

  // ========== 六大关底精英破招专练（6 课） ==========
  defineDrill({
    id: 'elite_1_1_drill',
    order: 8,
    code: 'DRILL-08',
    group: 'elites',
    title: '1-1 精英：403 重型双盾小队长',
    categoryLabel: '精英破招',
    stageId: '1-1',
    squadId: 'couriers',
    summary: '演练 1-1 关底精英「盾击投橙核」与「合盾冲击」双招式轮换：切至无盾开放侧绕翼输出，并在重击硬直期居中猛攻 2x 胸口核心。',
    keyTechniques: ['绕离偏转重盾侧', '合盾冲击反切安全侧', '硬直居中暴击 2x 胸口'],
    objectives: [
      { id: 'elite_counter', label: '无伤躲过重击，或趁无伤换盾硬直命中正中弱点' },
      { id: 'elite_damage', label: '在绕盾/弱点破防窗口有效削减 35% 演练血量' },
    ],
    coachTip: '盾牌挡哪侧就立刻滑向另一侧绕翼输出；它每次重击落地会短暂露出正中 2.0x 胸口弱点，抓住机会居中倾泻火力！',
  }),
  defineDrill({
    id: 'elite_1_2_drill',
    order: 9,
    code: 'DRILL-09',
    group: 'elites',
    title: '1-2 精英：全自动分拣冲压车',
    categoryLabel: '精英破招',
    stageId: '1-2',
    squadId: 'engineers',
    summary: '演练 1-2 关底精英「集装箱冲压」与「橙核冲压」双招式：先诱锁再切离保护道，引其撞碎自家障碍陷入 2.6 秒过载眩晕并痛击弱点侧。',
    keyTechniques: ['切出锁定道解除正面甲', '诱撞集装箱/橙核眩晕 2.6s', '1.6x 眩晕弱点爆发'],
    objectives: [
      { id: 'elite_counter', label: '切出锁定道破甲，或诱使冲压车撞障过载眩晕' },
      { id: 'elite_damage', label: '在破防窗口有效削减全自动分拣冲压车 35% 演练血量' },
    ],
    coachTip: '冲压车锁道期间正面重甲极硬，绝不要硬站在锁定道对射！看到预警立刻切到对侧安全道，既解除减伤又能看它撞障自晕！',
  }),
  defineDrill({
    id: 'elite_2_1_drill',
    order: 10,
    code: 'DRILL-10',
    group: 'elites',
    title: '2-1 精英：双涡轮电弧清道夫',
    categoryLabel: '精英破招',
    stageId: '2-1',
    squadId: 'electricians',
    summary: '演练 2-1 关底精英「电容封道」与「断路封道」双招式：切离通电道，在安全侧击断蓝色断路器或充满电容柱瘫痪其 90% 供电护盾。',
    keyTechniques: ['识别安全侧断路器/电容柱前后纵深', '切电破除 90% 护盾', '1.32x 破盾窗口集火'],
    objectives: [
      { id: 'elite_counter', label: '切至安全道打断断路器或电容柱解除清道夫护盾' },
      { id: 'elite_damage', label: '护盾解除后有效削减双涡轮电弧清道夫 35% 演练血量' },
    ],
    coachTip: '护盾开启时正面伤害只有 11%！立刻滑到安全车道，优先打爆前方的蓝色断路器或电容柱直接把护盾打碎！',
  }),
  defineDrill({
    id: 'elite_2_2_drill',
    order: 11,
    code: 'DRILL-11',
    group: 'elites',
    title: '2-2 精英：高压磁轨蜘蛛母体',
    categoryLabel: '精英破招',
    stageId: '2-2',
    squadId: 'electricians',
    summary: '演练 2-2 关底精英「磁轨齐突」与「错位蜂群」双招式：快速切出磁轨锁定车道解除磁网护盾，借电弧链闪与电容柱 EMP 反打母体。',
    keyTechniques: ['主动切离锁定道破除磁网', '电弧链闪清理突击蜂群', '1.65x 麻痹窗口爆发'],
    objectives: [
      { id: 'elite_counter', label: '主动切出磁轨锁定道解除高压磁轨蜘蛛母体磁网' },
      { id: 'elite_damage', label: '无磁网状态下有效削减蜘蛛母体 35% 演练血量' },
    ],
    coachTip: '只要还站在锁定道里，母体就会维持磁网护盾！看到红框锁定立刻滑向对侧破除磁网，并用高压电弧链闪顺带清掉小蜘蛛！',
  }),
  defineDrill({
    id: 'elite_3_1_drill',
    order: 12,
    code: 'DRILL-12',
    group: 'elites',
    title: '3-1 精英：全息镜像双子卫士',
    categoryLabel: '精英破招',
    stageId: '3-1',
    squadId: 'engineers',
    startWeaponId: 'sonic_cannon',
    summary: '演练 3-1 关底精英「镜像分身」与「折射伏击」双招式：主动切至真身侧输出，或切至假身侧用失真声波炮直接轰碎假分身触发 1.6 秒破幻眩晕。',
    keyTechniques: ['识破假分身与延迟折射伏击', '声波炮一发破幻眩晕 1.6s', '1.65x 真身弱点输出'],
    objectives: [
      { id: 'elite_counter', label: '切道用声波炮破幻眩晕，或假身出现后绕至真身侧命中' },
      { id: 'elite_damage', label: '在破幻或绕离假身窗口有效削减 35% 演练血量' },
    ],
    coachTip: '本课已配发失真声波炮：既可切到对侧直打真身，也能在假身现形后切至假身道用声波炮一发击碎它，直接赚 1.6 秒眩晕和 1.65x 易伤！',
  }),
  defineDrill({
    id: 'elite_3_2_drill',
    order: 13,
    code: 'DRILL-13',
    group: 'elites',
    title: '3-2 精英：全息镜像工程班',
    categoryLabel: '精英破招',
    stageId: '3-2',
    squadId: 'couriers',
    summary: '演练 3-2 关底精英「镜像预判封锁」与「实时锁道」双招式：起手反切骗空它的偏好车道预判，触发 1.15 秒「预判落空」眩晕与 1.55x 易伤。',
    keyTechniques: ['反诱导骗空镜像预判', '绕离重盾侧输出', '1.55x 预判落空易伤爆发'],
    objectives: [
      { id: 'elite_counter', label: '反切骗空镜像预判令其眩晕，或无伤躲过锁道打击' },
      { id: 'elite_damage', label: '趁眩晕或绕盾有效削减全息镜像工程班 35% 演练血量' },
    ],
    coachTip: '镜像工程班已读到你之前的左道偏好！它起手预判封锁左道时，你顺势滑去右道即可让它预判落空当场眩晕，立刻猛轰！',
  }),

  // ========== 三大关底 Boss 经典破招（3 课） ==========
  defineDrill({
    id: 'boss_act1_route01',
    order: 14,
    code: 'DRILL-14',
    group: 'bosses',
    title: '第一幕 Boss：ROUTE-01 电容与轨炮',
    categoryLabel: 'Boss 演练',
    stageId: '1-3',
    squadId: 'engineers',
    summary: '直入 ROUTE-01 二阶段，实操诱偏六边形偏转盾逐个击毁双侧散热电容，随后应对三阶段过载轨道炮红线切道闪避与反制油桶打断（正式 1-3 在 552m 拒签 OMNI 贿赂门可换 1 层护盾与 Boss 破甲 +25%）。',
    keyTechniques: ['诱偏 ROUTE-01 偏转盾', '逐个击毁双侧散热电容', '三阶段轨道炮切道与爆桶打断', '留越权爆发清突击蜘蛛波'],
    objectives: [
      { id: 'break_cap', label: '绕开偏转盾击毁 ROUTE-01 至少 1 侧散热电容' },
      { id: 'route_p3', label: '击毁第二侧电容进入三阶段（或无伤躲过轨道炮）' },
    ],
    coachTip: '偏转盾追踪有 1.05 秒延迟：先站有盾侧诱盾横移，再立刻切回未破电容侧猛攻；双电容全破进三阶段后看红线切安全道并用主武器射爆橙桶打断主炮！',
  }),
  defineDrill({
    id: 'boss_act2_volt02',
    order: 15,
    code: 'DRILL-15',
    group: 'bosses',
    title: '第二幕 Boss：VOLT-02 引球破涡轮',
    categoryLabel: 'Boss 演练',
    stageId: '2-3',
    squadId: 'electricians',
    summary: '直入 VOLT-02 二阶段，实操单侧停稳蓄满球形闪电接地进度后切向对侧无伤躲避，并趁涡轮舱开壳暴露击毁涡轮。',
    keyTechniques: ['单侧停稳接地不触发裂变', '切道无伤躲避球形闪电', '瞄准暴露涡轮舱集火破舱'],
    objectives: [
      { id: 'dodge_ball', label: '单侧接地并无伤引开 1 颗球形闪电（护盾硬扛不算）' },
      { id: 'break_turbine', label: '趁开壳暴露窗口击毁 1 座旋转磁电涡轮舱' },
    ],
    coachTip: '球形闪电锁定前先在单侧站稳 0.8 秒完成接地，别在锁定前左右乱晃（否则雷球会裂成两颗！）；一锁定立刻切去对侧无伤暴打暴露的涡轮！',
  }),
  defineDrill({
    id: 'boss_act3_omni99',
    order: 16,
    code: 'DRILL-16',
    group: 'bosses',
    title: '终局 Boss：轰碎假牌匾、破环与拉总闸',
    categoryLabel: '终局演练',
    stageId: '3-3',
    squadId: 'engineers',
    summary: '直入 OMNI v9.9 终局核心桥段：拒绝「签收 S 级永久休假」假牌匾、开火轰碎实体印章、击碎数据环，最后先离中线再居中拉下物理红总闸（正式 3-3 拉闸后还将唤醒第四阶段 OMNI Ω）！',
    keyTechniques: ['识破并轰碎假牌匾印章', '躲避数据环金红收束脉冲', '离中折返亲手拉下实体红总闸'],
    objectives: [
      { id: 'shatter_plaque', label: '拒绝假结案证明，开火轰碎实体印章' },
      { id: 'pull_switch', label: '击碎数据环并居中拉下物理红色总闸' },
    ],
    coachTip: '弹出结案证明千万别点「签收 S 级永久休假」——直接滑到红色印章下方开火轰碎它！最后总闸出现时先滑出中线再折返正中按住下拉断网！',
  }),
  defineDrill({
    id: 'boss_act3_omni_omega',
    order: 17,
    code: 'DRILL-17',
    group: 'bosses',
    title: '终局觉醒：OMNI Ω 奇点暴走反制',
    categoryLabel: '终局演练',
    stageId: '3-3',
    squadId: 'couriers',
    startWeaponId: 'dual_pulse',
    summary: '直入 3-3 拉闸假断电反转后的第四阶段 OMNI Ω：切道躲避双拍交错奇点裁决，射爆安全侧奇点过载锚瘫痪核心并把握 1.85x 破核窗口重创它！',
    keyTechniques: ['躲避双拍交错奇点裁决', '引爆安全侧奇点过载锚瘫痪 2.4s', '核心破防 1.85x 窗口爆发'],
    objectives: [
      { id: 'omega_anchor', label: '主动切至安全侧引爆 1 枚奇点过载锚瘫痪 OMNI Ω 核心' },
      { id: 'omega_burst', label: '在核心瘫痪/破防 1.85x 窗口内持续集火打出有效重创' },
    ],
    coachTip: 'OMNI Ω 常态有 0.42x 奇点护幕硬打很慢！先看双拍裁决红光滑去安全道，瞄准安全道上的高爆奇点锚射爆——爆炸直接打断裁决并令核心瘫痪 2.4 秒（全伤 1.85x），立刻爆发输出！',
  }),
  defineDrill({
    id: 'overcontrol_burst_drill',
    order: 18,
    code: 'DRILL-18',
    group: 'core',
    title: '上滑越权爆发、链式油桶与巡航车',
    categoryLabel: '主动爆发',
    stageId: '1-2',
    squadId: 'engineers',
    summary: '实战练习通过射击链式双油桶与跨道巡航押运车充满越权能量，在不中断左右滑动下手指上滑（或按 W/↑/空格、点击底部能量条）开启 3.6 秒越权超载，强穿机制怪锁血并高速翻开高抗红门。',
    keyTechniques: ['相邻油桶链式殉爆 +13 充能', '非互斥押运车跨道追射', '上滑触发 3.6s 全弹穿甲爆发', '爆发期 1.7x 翻红门与穿锁血'],
    objectives: [
      { id: 'trigger_burst', label: '切道打爆链式油桶或巡航车充满能量，上滑触发 1 次越权超载爆发' },
      { id: 'burst_break', label: '在越权爆发期内击落 401 狙击机或翻开 1 扇高抗红门' },
    ],
    coachTip: '先切去左道打爆双联链式油桶瞬间充满越权能量，保持滑动直接向上一划（或按 W/↑/空格）开启 3.6 秒穿甲爆发，顺势一举打穿 401 狙击机锁血与高抗红门！',
  }),
];

export const TRAINING_DRILL_MAP: Record<TrainingDrillId, TrainingDrillDef> = Object.fromEntries(
  TRAINING_DRILLS.map((d) => [d.id, d]),
) as Record<TrainingDrillId, TrainingDrillDef>;

export const TACTICAL_ARCHIVE_ENTRIES: readonly TacticalArchiveEntry[] = [
  // ========== 1. 机制敌兵（13 词条） ==========
  {
    id: 'enemy_cargo_truck',
    category: 'enemies',
    code: 'UNIT-503',
    name: '503 满载无人货车',
    actTag: '第一幕核心',
    imagePath: 'assets/hd2d/truck_503_enemy.webp',
    accentColor: '#ff9d2e',
    roleSummary: '四段状态机重甲冲锋载具：逼近 → 追踪玩家车道 → 琥珀锁道 → 全速冲锋并碾碎沿途敌军与路障。',
    signatureMoves: ['追踪锁死当前车道', '高速冲锋碾压同道敌军与集装箱', '撞击高爆橙核引发连锁爆破'],
    armorOrTriggerNote: `冲锋前车头重甲仅吃 ${fmtMult(MECHANIC_COUNTER_RULES.cargo_truck.preLightMult)} 常规伤害（重武器 ${fmtMult(MECHANIC_COUNTER_RULES.cargo_truck.preHeavyMult)}）且带 ${fmtPct(MECHANIC_COUNTER_RULES.cargo_truck.hpFloorRatio)} 机制锁血（高爆橙核爆炸可直穿重甲）；进入全速冲锋瞬间解除重甲并开启 ${fmtSec(MECHANIC_COUNTER_RULES.cargo_truck.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.cargo_truck.exposedMult)} 反打易伤窗口。`,
    counterTips: ['琥珀锁道亮起立刻切去对侧安全道，不要站桩硬拼', '把货车引向敌群、盾卫或高爆橙核车道触发 AI 内讧借刀清屏', '失真声波炮可震退冲锋货车；开启上滑越权爆发可强穿冲锋前重甲并加速剥离车体装甲片'],
    drillId: 'barrel_and_truck',
  },
  {
    id: 'enemy_shieldbot',
    category: 'enemies',
    code: 'UNIT-403',
    name: '403 自适应盾卫',
    actTag: '全三幕',
    imagePath: 'assets/hd2d/shieldbot_walk_sheet.webp',
    spriteSheetCols: 2,
    accentColor: '#42eaff',
    roleSummary: '动态将实体偏转重盾朝向玩家所在侧，正面硬打仅吃 0.10x 伤害，绕至无盾侧翼则触发 2.25x 暴击。',
    signatureMoves: ['0.85 秒延迟自动追踪玩家车道调整盾朝向', '正面高额格挡减伤', '二幕衍生绝缘重盾、三幕衍生律法重盾'],
    armorOrTriggerNote: '重盾拥有独立耐久条；穿甲重霰弹/机甲重炮可硬凿破盾，但先引盾再滑步切翼最省力高效。',
    counterTips: ['先在一侧露面诱使盾牌锁定，再滑步切到无盾侧翼集火', '可借 503 货车冲锋、高爆橙核、追踪导弹绕盾，或上滑开越权爆发以 2.0x 削盾与近身冲击波强破重盾'],
    drillId: 'shield_and_healer',
  },
  {
    id: 'enemy_sniper_drone',
    category: 'enemies',
    code: 'UNIT-401',
    name: '401 狙击无人机',
    actTag: '第一幕起',
    illustrationId: 'enemy_sniper_drone',
    accentColor: '#ff3b5c',
    roleSummary: '高空悬停锁定玩家当前真实车道，红色瞄准激光蓄力 1.32 秒后发动高伤精确狙击。',
    signatureMoves: ['实时锁定当前车道拉出红线预警（1.32 秒）', '充能完毕爆发精准狙击'],
    armorOrTriggerNote: `首轮锁定期间（-6m 以远）开启 ${fmtMult(MECHANIC_COUNTER_RULES.sniper_drone.preLightMult)} 高空偏导锁血护盾防提前蒸发（重武器 ${fmtMult(MECHANIC_COUNTER_RULES.sniper_drone.preHeavyMult)}），确保打出狙击红线；首发射击后护盾过热解除，进入 ${fmtSec(MECHANIC_COUNTER_RULES.sniper_drone.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.sniper_drone.exposedMult)} 易伤窗口。`,
    counterTips: ['看到红线锁定时保持冷静，充能过半再滑向对侧无伤触发极限闪避', '闪过首枪后立刻切回反杀，或上滑开启越权爆发直接击穿高空偏导锁血'],
    drillId: 'dash_and_sniper',
  },
  {
    id: 'enemy_crane_builder',
    category: 'enemies',
    code: 'UNIT-408',
    name: '408 路障投放吊机',
    actTag: '第一幕起',
    illustrationId: 'enemy_crane_builder',
    accentColor: '#ffbb38',
    roleSummary: '沿航道低空逼近，抵达投放区后向正下方车道空投重型集装箱封锁去路。',
    signatureMoves: ['空投重型集装箱路障', '迫使玩家改道或集火破障'],
    armorOrTriggerNote: `携箱空投前具备 ${fmtMult(MECHANIC_COUNTER_RULES.crane_builder.preLightMult)} 吊臂锁血装甲防提前打断（重武器 ${fmtMult(MECHANIC_COUNTER_RULES.crane_builder.preHeavyMult)}，橙核爆破可穿透）；空投落地瞬间解除装甲并开放 ${fmtSec(MECHANIC_COUNTER_RULES.crane_builder.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.crane_builder.exposedMult)} 易伤。`,
    counterTips: ['空投落地后可迅速切道绕开集装箱，或用重霰弹/503 货车撞碎', '空投后吊机立即进入易伤，顺手补刀即可秒收'],
    drillId: 'shield_and_healer',
  },
  {
    id: 'enemy_healer_bot',
    category: 'enemies',
    code: 'UNIT-200',
    name: '200 保洁维修机',
    actTag: '全三幕',
    illustrationId: 'enemy_healer_bot',
    accentColor: '#36f59e',
    roleSummary: '藏在阵型后排，自动搜寻 12.5 米内受损友军并拉出翠绿维修光束以 130 HP/s（高压 175 HP/s）高速强奶，不优先断奶几乎无法强推前排。',
    signatureMoves: ['翠绿维修光束高速强奶（130~175 HP/s）', '优先保活前排盾卫与重型单位'],
    armorOrTriggerNote: `附近 16m 内存在友军且本体位于 -10m 以远时受 ${fmtMult(MECHANIC_COUNTER_RULES.healer_bot.preLightMult)} 稳定护膜锁血保护（重武器/链闪 ${fmtMult(MECHANIC_COUNTER_RULES.healer_bot.preHeavyMult)}）；累计有效治疗 0.45 秒后解除护膜并进入 ${fmtSec(MECHANIC_COUNTER_RULES.healer_bot.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.healer_bot.exposedMult)} 易伤（附近无友军时自动解除锁血保护）。`,
    counterTips: ['看到翠绿连线现形立刻切道点杀易伤中的维修机', '若先清光前排使其孤立，护膜也会自动失效'],
    drillId: 'shield_and_healer',
  },
  {
    id: 'enemy_volt_leech',
    category: 'enemies',
    code: 'UNIT-204',
    name: '跃迁电蛭',
    actTag: '第二幕专属',
    imagePath: 'assets/hd2d/enemy_act2_volt_leech.webp',
    accentColor: '#38e8ff',
    roleSummary: '中远距离预告对侧落点后腾空跨道扑击，击破后可为未满过载电容柱回充 25% 电量。',
    signatureMoves: ['提前亮出对侧落点预警', '蓄能完成瞬移跨道突袭', '击破回充电容柱 25%'],
    armorOrTriggerNote: `起跳跃迁完成前受 ${fmtMult(MECHANIC_COUNTER_RULES.volt_leech.preLightMult)} 相位电壳锁血保护不会提前融化（重武器/链闪 ${fmtMult(MECHANIC_COUNTER_RULES.volt_leech.preHeavyMult)}）；落地变道瞬间电壳散去，露出 ${fmtSec(MECHANIC_COUNTER_RULES.volt_leech.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.volt_leech.exposedMult)} 易伤。`,
    counterTips: ['看到跃迁落点光圈落在自己车道时提前切去原位反打', '电蛭落地易伤瞬间集火秒杀还能白赚 25% 电容柱充能'],
    drillId: 'dam_conduit_emp',
  },
  {
    id: 'enemy_capacitor_warden',
    category: 'enemies',
    code: 'UNIT-209',
    name: '电容守卫',
    actTag: '第二幕专属',
    imagePath: 'assets/hd2d/enemy_act2_capacitor_warden.webp',
    accentColor: '#56c6ff',
    roleSummary: '重型蓄电步兵，定期朝正前方整条车道释放高压电弧冲击波，击破时引发 4.8 米连锁放电。',
    signatureMoves: ['正面高压电弧整道冲击', '同侧普通实弹受 0.28x 迎面重甲减伤', '击破触发 4.8 米过载链爆'],
    armorOrTriggerNote: `首轮电弧脉冲蓄能期间受 ${fmtMult(MECHANIC_COUNTER_RULES.capacitor_warden.preLightMult)} 过载锁血保护（重武器 ${fmtMult(MECHANIC_COUNTER_RULES.capacitor_warden.preHeavyMult)}，大坝 EMP 与橙核可穿透）；完成首轮放电瞬间解除锁血进入 ${fmtSec(MECHANIC_COUNTER_RULES.capacitor_warden.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.capacitor_warden.exposedMult)} 易伤。`,
    counterTips: [`脉冲读条快满时切去安全道躲避电弧，再借 ${fmtMult(MECHANIC_COUNTER_RULES.capacitor_warden.exposedMult)} 易伤窗口收割`, '利用过载电容柱 EMP 可直接破盾眩晕并穿透锁血'],
    drillId: 'dam_conduit_emp',
  },
  {
    id: 'enemy_prism_weaver',
    category: 'enemies',
    code: 'UNIT-304',
    name: '棱镜织网者',
    actTag: '第三幕专属',
    imagePath: 'assets/hd2d/enemy_act3_prism_weaver.webp',
    accentColor: '#e85cff',
    roleSummary: '成对生成真身与对侧全息幻影，幻影存活且本体位于 -6m 以远时触发折射锁血，压制普通弹道提前蒸发。',
    signatureMoves: ['双侧同步生成真身与全息幻影', '幻影存活期间真身触发折射锁血护盾'],
    armorOrTriggerNote: `幻影存活且本体位于 -6m 以远时真身仅吃 ${fmtMult(MECHANIC_COUNTER_RULES.prism_weaver.preLightMult)} 折射锁血伤害（高爆橙核/急停/接力可穿透）；击碎对侧全息幻影（基础 195 HP，随幕数与作战强度缩放）瞬间真身护盾崩解并陷入 ${fmtSec(MECHANIC_COUNTER_RULES.prism_weaver.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.prism_weaver.exposedMult)} 易伤。`,
    counterTips: ['先切道打爆对侧全息幻影，再回打真身瞬间收割', '工程追踪导弹直击与声波炮都能高效破幻（链闪弹射不替代导弹直击必杀）'],
    drillId: 'sanctuary_mirage_audit',
  },
  {
    id: 'enemy_audit_turret',
    category: 'enemies',
    code: 'UNIT-307',
    name: '审计炮台无人机',
    actTag: '第三幕专属',
    imagePath: 'assets/hd2d/enemy_act3_audit_drone.webp',
    accentColor: '#ff4275',
    roleSummary: '高空悬停展开合规审计扫描激光，锁定玩家当前车道 1.35 秒后发动高伤审判打击。',
    signatureMoves: ['红线审计激光锁道打击', '迫使玩家在圣殿假门与激光间快速抉择'],
    armorOrTriggerNote: `审计红线起手锁定前半段受 ${fmtMult(MECHANIC_COUNTER_RULES.audit_turret_drone.preLightMult)} 相位锁血保护防提前蒸发（重武器 ${fmtMult(MECHANIC_COUNTER_RULES.audit_turret_drone.preHeavyMult)}）；蓄能达 45% 展开聚焦透镜进入 ${fmtSec(MECHANIC_COUNTER_RULES.audit_turret_drone.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.audit_turret_drone.exposedMult)} 易伤，读条中击破可直接打断激光并触发穿透反击弹。`,
    counterTips: ['红线满格前切道无伤闪避，再集火收割易伤本体', '搭配新月冲击刃可在反杀时连续刷新滑步'],
    drillId: 'sanctuary_mirage_audit',
  },
  {
    id: 'enemy_patch_drone',
    category: 'enemies',
    code: 'UNIT-310',
    name: '补丁扫描无人机',
    actTag: '第二、三幕',
    illustrationId: 'enemy_patch_drone',
    accentColor: '#a66bff',
    roleSummary: '读取玩家最近 3 次过门/避障的习惯车道，进入中程后向预测车道释放紫色减速热补丁脉冲。',
    signatureMoves: ['记录最近 3 次选道习惯', '向预测车道发射紫色减速脉冲'],
    armorOrTriggerNote: `完成预测扫描前受 ${fmtMult(MECHANIC_COUNTER_RULES.patch_drone.preLightMult)} 加密偏导锁血保护（重武器 ${fmtMult(MECHANIC_COUNTER_RULES.patch_drone.preHeavyMult)}），进入 -20m 触发脉冲瞬间解除保护并开放 ${fmtSec(MECHANIC_COUNTER_RULES.patch_drone.exposedSec)} ${fmtMult(MECHANIC_COUNTER_RULES.patch_drone.exposedMult)} 易伤。`,
    counterTips: ['切忌长期只走同一侧！可先「左-左」诱导再反向切右道轻松骗空脉冲', '脉冲释放完毕立刻集火击落'],
    drillId: 'sanctuary_mirage_audit',
  },
  {
    id: 'enemy_spider_swarm',
    category: 'enemies',
    code: 'UNIT-404',
    name: '分拣蜘蛛群 / 幕别突击兵',
    actTag: '全三幕',
    imagePath: 'assets/hd2d/spider_walk_sheet.webp',
    spriteSheetCols: 2,
    accentColor: '#ff6e4a',
    roleSummary: '高速成群涌来的基础主力，在二三幕演化为水电巡游艇、涡轮电兵、弧光突袭兵与圣殿炽天使等变种。',
    signatureMoves: ['蜂群编队压迫防线', '二三幕变种具备冲刺、充能与护膜特性'],
    counterTips: [`利用高爆橙核、电弧链闪或${getWeaponDisplayName('overload_gatling')}迅速收割`, '别让残血蜂群贴身消耗宝贵的离网护盾'],
    drillId: 'barrel_and_truck',
  },
  {
    id: 'enemy_coil_sentinel',
    category: 'enemies',
    code: 'UNIT-212',
    name: '绝缘重盾卫',
    actTag: '第二幕变种',
    imagePath: 'assets/hd2d/enemy_act2_coil_sentinel.webp',
    accentColor: '#29d8ff',
    roleSummary: '大坝专属重盾单位，正面大幅抵挡普通实弹但对高压电弧极度脆弱。',
    signatureMoves: ['重型绝缘盾护航前排', '被电弧枪命中直接过载碎盾'],
    counterTips: ['高压电弧枪命中正面即可瞬间击穿绝缘盾触发范围冲击波', '非电弧武器依然可以滑步绕翼击杀'],
    drillId: 'dam_conduit_emp',
  },
  {
    id: 'enemy_order_aegis',
    category: 'enemies',
    code: 'UNIT-312',
    name: '律法重盾卫',
    actTag: '第三幕变种',
    imagePath: 'assets/hd2d/enemy_act3_order_aegis.webp',
    accentColor: '#ffe07d',
    roleSummary: '纯白圣殿精英护卫，协同海市蜃楼假门与审计炮台封锁通道。',
    signatureMoves: ['高耐久秩序重盾', '配合后排织网者形成双层防线'],
    counterTips: ['先切道绕开重盾，或用声波炮/重霰弹穿透清线'],
    drillId: 'sanctuary_mirage_audit',
  },

  // ========== 2. 6 只精英（严格对齐 DESIGN_SPEC 官方名称 + 专属 1:1 演练课） ==========
  {
    id: 'elite_1_1',
    category: 'elites',
    code: 'ELITE 1-1',
    name: '403 重型双盾小队长',
    actTag: '1-1 关底精英',
    imagePath: 'assets/hd2d/elite_act1_twinshield.webp',
    accentColor: '#ff9640',
    roleSummary: '跨半血在「盾击（投橙核）」与「合盾冲击」两套招式间连续轮换，重击硬直期露出正中 2.0x 胸口弱点。',
    signatureMoves: ['A 招 · 盾击：锁道重击并投放高爆橙核桶', 'B 招 · 合盾冲击：起手转盾封锁玩家侧，逼迫绕至开放侧反打', '换盾硬直：落地瞬间正中胸口开放 2.0x 暴击'],
    counterTips: ['合盾冲击起手立刻切到无盾开放侧输出', '每次重击落地后短暂停留正中暴打胸口核心'],
    drillId: 'elite_1_1_drill',
  },
  {
    id: 'elite_1_2',
    category: 'elites',
    code: 'ELITE 1-2',
    name: '全自动分拣冲压车',
    actTag: '1-2 关底精英',
    imagePath: 'assets/hd2d/elite_act1_crusher.webp',
    accentColor: '#ff6d3b',
    roleSummary: '锁道前先在通道布设集装箱或橙核桶，诱其冲压自家障碍触发 2.6 秒过载眩晕并切出锁定道破甲。',
    signatureMoves: ['A 招 · 集装箱冲压：诱导撞击集装箱过载眩晕', 'B 招 · 橙核冲压：诱导撞爆橙核桶直接眩晕破甲', '正面护甲：切出锁定道才解除正面高额减伤'],
    counterTips: ['在锁定预警亮起后立刻切离锁定道解除正面护甲', '趁它撞上障碍陷入 2.6 秒眩晕时猛攻弱点侧（1.6x）'],
    drillId: 'elite_1_2_drill',
  },
  {
    id: 'elite_2_1',
    category: 'elites',
    code: 'ELITE 2-1',
    name: '双涡轮电弧清道夫',
    actTag: '2-1 关底精英',
    imagePath: 'assets/hd2d/elite_act2_sweeper.webp',
    accentColor: '#36e6ff',
    roleSummary: '用供电轨道封锁玩家车道，同时在安全侧布置断路器与过载电容柱，A/B 招式反转两者前后纵深。',
    signatureMoves: ['A 招 · 电容封道：安全侧电容柱在前、断路器在后', 'B 招 · 断路封道：安全侧断路器在前、电容柱在后', '供电不断时本体护盾减伤近 90%'],
    counterTips: ['切到安全侧后立刻打爆断路器或充满电容柱破除护盾', '切忌硬站电弧道猛打护盾'],
    drillId: 'elite_2_1_drill',
  },
  {
    id: 'elite_2_2',
    category: 'elites',
    code: 'ELITE 2-2',
    name: '高压磁轨蜘蛛母体',
    actTag: '2-2 关底精英',
    imagePath: 'assets/hd2d/elite_act2_broodmother.webp',
    accentColor: '#4dffbe',
    roleSummary: '释放磁轨锁定与 6 只突击蜂群，玩家不离开锁定道前其磁网护盾持续生效。',
    signatureMoves: ['A 招 · 磁轨齐突：三排 6 只蜘蛛连续正面压进', 'B 招 · 错位蜂群：2 只前锋 + 4 只后继错峰突袭', '磁网护盾：必须主动切出锁定道才能解除'],
    counterTips: ['母体一锁道立刻切去对侧破除磁网，并用高压电弧链闪顺带清蛛'],
    drillId: 'elite_2_2_drill',
  },
  {
    id: 'elite_3_1',
    category: 'elites',
    code: 'ELITE 3-1',
    name: '全息镜像双子卫士',
    actTag: '3-1 关底精英',
    imagePath: 'assets/hd2d/elite_act3_sentinel.webp',
    accentColor: '#f05aff',
    roleSummary: '在玩家侧投影假分身吸收全部同侧子弹，并在 A/B 两招间交替即时投影与 45% 延迟折射伏击。',
    signatureMoves: ['A 招 · 镜像分身：起手立刻在锁定侧生成假分身', 'B 招 · 折射伏击：前半段棱镜折射归零，预警至 45% 才显露假身', '破幻眩晕：声波武器或苏念接力可一击破幻并眩晕 1.6 秒'],
    counterTips: ['不要在锁定侧空耗弹药，立刻换到对侧真身方向输出', '持有失真声波炮或声波模块时可直接击碎假身赚 1.6 秒眩晕'],
    drillId: 'elite_3_1_drill',
  },
  {
    id: 'elite_3_2',
    category: 'elites',
    code: 'ELITE 3-2',
    name: '全息镜像工程班',
    actTag: '3-2 关底精英',
    imagePath: 'assets/hd2d/elite_act3_mirror_mech.webp',
    accentColor: '#ffd452',
    roleSummary: '学习玩家跑图偏好并在「镜像预判封锁」与「实时锁道」之间交替，骗空预判可令其当场眩晕。',
    signatureMoves: ['A 招 · 镜像封锁：预判你最偏好的车道锁道举盾', 'B 招 · 实时锁道：直接锁定你当下所在车道', '预判落空：反切躲过预判可触发 1.15 秒眩晕与 1.55x 易伤'],
    counterTips: ['预判起手时故意在偏好道露头再迅速切去另一侧，触发「预判落空」猛轰'],
    drillId: 'elite_3_2_drill',
  },

  // ========== 3. 3 位关底 Boss ==========
  {
    id: 'boss_route01',
    category: 'bosses',
    code: 'BOSS 1-3',
    name: 'ROUTE-01 调度龙门主机',
    actTag: '第一幕关底',
    imagePath: 'assets/hd2d/boss_route01_gantry.webp',
    accentColor: '#ff7e36',
    roleSummary: '工业龙门巨构主机，经历货柜投放 → 双散热电容偏转盾攻防 → 过载轨道炮三阶段死斗。',
    signatureMoves: ['P1 龙门投放：投放高爆橙核、路障与应急翻门', 'P2 偏转盾电容：双侧独立散热电容，偏转盾延迟 1.05s 追踪玩家侧', 'P3 过载轨道炮：红线锁定整条车道发射致命穿透光束'],
    counterTips: ['P2 切忌傻打有盾侧！先诱盾再切去未破电容侧集中点爆两座电容', 'P3 轨道炮红线出现后立刻滑去安全道，主武器炸毁橙核可打断充能并进入 1.45x 晕眩窗口', '552m 的 OMNI 贿赂门拒签可获 1 层护盾与 Boss 破甲 +25%；留上滑越权爆发清突击蜘蛛波与抢拆电容'],
    drillId: 'boss_act1_route01',
  },
  {
    id: 'boss_volt02',
    category: 'bosses',
    code: 'BOSS 2-3',
    name: 'VOLT-02 供能主脑',
    actTag: '第二幕关底',
    imagePath: 'assets/hd2d/boss_volt02_dynamo.webp',
    accentColor: '#36dcff',
    roleSummary: '大坝核心供能主机，以三层高压电弧与 P3 外壳爆裂暴走形态著称：供电道封锁、球形闪电接地诱导与超频雷暴泄洪。',
    signatureMoves: ['P1 高压供电道：铜线供电弧沿车道通电封锁', 'P2 球形闪电 + 涡轮舱：单侧站稳 0.8s 接地避免裂变，随后涡轮舱开壳暴露', 'P3 超频雷暴暴走形态：外甲崩碎露出双联过载等离子线圈，全桥面高频落雷'],
    counterTips: ['P1 看清发光供电道及时换边', 'P2 雷球锁定前单侧停稳接地，锁定瞬间切向对侧暴打暴露涡轮舱', 'P3 避开地面雷暴蓄能圈，在落雷间隙输出核心'],
    drillId: 'boss_act2_volt02',
  },
  {
    id: 'boss_omni99',
    category: 'bosses',
    code: 'FINAL 3-3',
    name: 'OMNI v9.9 总控核心',
    actTag: '第三幕终局',
    imagePath: 'assets/hd2d/boss_omni99_core.webp',
    accentColor: '#ffe478',
    roleSummary: '试图把人类永久托管的终极 AI 核心，包含三幕秩序重演、假 S 级结案证明陷阱、数据环收束与物理红色总闸——正式 3-3 拉下总闸还将触发假断电反转！',
    signatureMoves: ['P1 秩序重演：交替复用三幕高危机制并伴随四位战友场外接力', 'P2 假结案证明 + 数据环收束：弹出「签收 S 级永久休假」诱降牌匾，击碎后展开独立数据环金红收束脉冲', 'P3 物理红色总闸：全环击碎后弹出手操红色物理拉闸，拉断后唤醒隐藏第四阶段 OMNI Ω'],
    counterTips: ['假结案证明绝不要点「签收 S 级永久休假」，直接滑到印章下方开火轰碎它！', `数据环收束预警时滑向安全侧并精准瞄准高亮缺口（正中 ${fmtMult(OMNI_RING_ANGLE_MULT.onNode)} 全额伤害，边缘 ${fmtMult(OMNI_RING_ANGLE_MULT.edge)}，护甲侧 ${fmtMult(OMNI_RING_ANGLE_MULT.armor)}）`, '总闸拉下后不要放松，立刻准备迎战第四阶段 OMNI Ω 奇点暴走！'],
    drillId: 'boss_act3_omni99',
  },
  {
    id: 'boss_omni99_omega',
    category: 'bosses',
    code: 'FINAL Ω',
    name: 'OMNI Ω · 奇点暴走体',
    actTag: '3-3 终局隐藏形态',
    imagePath: 'assets/hd2d/boss_omni99_omega_p4.webp',
    accentColor: '#ff2b54',
    roleSummary: '3-3 物理总闸被拉下后触发「假断电反转」强制接管的终极暴走核心：圣殿化作绯金裂变天幕，展开双拍交错奇点裁决与半血真狂暴二档。',
    signatureMoves: ['假断电觉醒：拉闸瞬间血槽重燃并裂解为绯金六翼奇点暴走体', '双拍交错奇点裁决：先锁当前道、紧接着反手追锁对侧道，同时在安全侧投放奇点过载锚', '半血真狂暴二档：50% 血以下加速旋转光环并加快双拍裁决节奏与护卫突袭'],
    armorOrTriggerNote: '常态覆盖 0.42x 奇点护幕，直接硬打极慢；击爆安全侧奇点过载锚可瞬间打断裁决、造成 8% 直伤并令核心瘫痪 2.4 秒（全伤 1.85x）；完整无伤连躲双拍也可开启 1.85 秒 1.55x 破防窗口。',
    counterTips: ['双拍裁决起手立刻切向安全道，优先集火打爆安全道降下的奇点过载锚', '核心瘫痪亮出白框瞄准标瞬间立刻爆发输出（1.85x 全伤）', '半血狂暴二档裁决节奏更快，保持高频切道与护盾留存直至彻底粉碎核心迎回真正晨曦'],
    drillId: 'boss_act3_omni_omega',
  },

  // ========== 4. 7 把武器与 3 组核心机制（全部配备专属美漫战术矢量插画） ==========
  {
    id: 'wpn_rivet_rifle',
    category: 'weapons_props',
    code: 'WPN-01',
    name: '工业铆钉枪（老周初始）',
    actTag: '主武器',
    illustrationId: 'wpn_rivet_rifle',
    accentColor: '#56e8ff',
    roleSummary: '六棱重钢钉弹道，手感扎实均衡，翻红门充能 +25%、焊装炮台寿命 +2s。',
    signatureMoves: ['稳定直道连发', '翻门充能更快、炮台持续更久'],
    counterTips: ['配合军火箱提取常驻模块（链闪/破幻/重装破盾）可演化为全能主力'],
    drillId: 'gates_and_gold',
  },
  {
    id: 'wpn_dual_pulse',
    category: 'weapons_props',
    code: 'WPN-02',
    name: '双持微冲（阿驰初始）',
    actTag: '主武器',
    illustrationId: 'wpn_dual_pulse',
    accentColor: '#3ef4ff',
    roleSummary: '左右双枪高频交替速射，自带滑步冷却 -25% 与开局跨道微型新月刃。',
    signatureMoves: ['左右枪口交替脉冲连射', '滑步更快并触发跨道微型新月刃'],
    counterTips: ['勤用跨道滑步触发残影与新月刃，绕盾效率全场第一'],
    drillId: 'dash_and_sniper',
  },
  {
    id: 'wpn_arc_coil',
    category: 'weapons_props',
    code: 'WPN-03',
    name: '高压电弧枪（凌工初始）',
    actTag: '主武器',
    illustrationId: 'wpn_arc_coil',
    accentColor: '#7a8bff',
    roleSummary: '自带多目标链式闪电跳跃，对第二幕绝缘盾与过载电容柱拥有特效加成。',
    signatureMoves: ['命中自动链闪弹射相邻敌兵', '给过载电容柱充能速度翻倍', '正面直击击穿绝缘重盾'],
    counterTips: ['打大坝关卡与蜘蛛群首选，对着电容柱几发即可引爆 10 米 EMP'],
    drillId: 'dam_conduit_emp',
  },
  {
    id: 'wpn_overload_gatling',
    category: 'weapons_props',
    code: 'WPN-04',
    name: getWeaponDisplayName('overload_gatling'),
    actTag: '军火箱重武',
    illustrationId: 'wpn_overload_gatling',
    accentColor: '#ffb838',
    roleSummary: '超高射速炽金曳光弹雨，瞬间融化大片蜂群并快速把红门翻成金星超频门。',
    signatureMoves: ['极速旋转炽金曳光弹流', '超快翻门与清杂效率'],
    counterTips: ['捡到后优先扫射大额红门升金星超频门，或趁 Boss 眩晕期倾泻火力'],
    drillId: 'weapons_and_crates',
  },
  {
    id: 'wpn_micro_missiles',
    category: 'weapons_props',
    code: 'WPN-05',
    name: '追踪微导弹',
    actTag: '军火箱重武',
    illustrationId: 'wpn_micro_missiles',
    accentColor: '#ff6f3c',
    roleSummary: '抛物线爬升后自动追踪俯冲，命中附带 2.6 米爆破溅射且无视 403 盾卫正面格挡。',
    signatureMoves: ['自动追踪抛物线打击', '2.6m 范围爆破溅射清蜂群', '直击秒破棱镜织网者全息幻影'],
    counterTips: ['对付多目标混战、盾卫后排与第三幕幻影极其省心'],
    drillId: 'weapons_and_crates',
  },
  {
    id: 'wpn_sonic_cannon',
    category: 'weapons_props',
    code: 'WPN-06',
    name: '失真声波炮',
    actTag: '军火箱特武',
    illustrationId: 'wpn_sonic_cannon',
    accentColor: '#ee52ff',
    roleSummary: '宽幅品红共振波前穿透多敌，具备全游戏最强的破幻与强控反制能力。',
    signatureMoves: ['一发戳穿海市蜃楼假门与全息分身', '直接震退并眩晕全速冲锋的 503 无人货车', '穿透盾牌直伤本体'],
    counterTips: ['第三幕遇到声波炮军火箱强烈建议换装或提取「声波破幻模块」'],
    drillId: 'sanctuary_mirage_audit',
  },
  {
    id: 'wpn_breach_shotgun',
    category: 'weapons_props',
    code: 'WPN-07',
    name: '穿甲重霰弹',
    actTag: '军火箱重武',
    illustrationId: 'wpn_breach_shotgun',
    accentColor: '#ff8a4c',
    roleSummary: '宽厚楔形穿甲弹幕，对集装箱、重盾耐久与军火箱拥有最高单发破坏力。',
    signatureMoves: ['高额破盾与破障加成', '扇形近中距重击爆发'],
    counterTips: ['提取「重装破箱模块」后连带所有武器破盾/破箱效率提升 35%'],
    drillId: 'weapons_and_crates',
  },
  {
    id: 'mech_gates_gold',
    category: 'weapons_props',
    code: 'MECH-01',
    name: '红蓝门、金星超频与互斥补给',
    actTag: '通用机关',
    illustrationId: 'mech_gates_gold',
    accentColor: '#ffd84d',
    roleSummary: '用火力把减员红门翻正为增援蓝门，继续集火升金星超频门赢取增援、12 秒超频、18 秒炮台与 4 枚导弹；同排互斥组拿一即锁另一侧，非互斥金色押运车则会跨道巡航诱发追射。',
    signatureMoves: ['红门 → 蓝门 → 金星超频门（增援 + 12s 超频 + 18s 炮台 + 4 导弹）', '横移门动态移动并临近锁定；非互斥金色押运车跨道巡航', '互斥补给强制二选一；越权爆发期内翻红门效率 1.7x'],
    counterTips: ['优先把近处红门翻蓝，兵力充足时追射升金星门拉满火力', '中后期高抗红门可留上滑越权爆发强行翻蓝；互斥排提前看清是抢押运车/军火箱还是翻高额门'],
    drillId: 'gates_and_gold',
  },
  {
    id: 'mech_dam_grid',
    category: 'weapons_props',
    code: 'MECH-02',
    name: '电弧带、断路器与过载电容柱',
    actTag: '第二幕机关',
    illustrationId: 'mech_dam_grid',
    accentColor: '#36f0ff',
    roleSummary: '第二幕核心联动机关：射断断路器即刻灭电，充满电容柱释放 10 米 EMP 破盾控场。',
    signatureMoves: ['电弧带三段状态：待机 → 预警 → 通电灼伤', '射断同侧蓝色断路器即刻熄灭', '满电电容柱释放 10m 破盾眩晕 EMP'],
    counterTips: ['大坝关卡盯紧蓝色断路器与过载电容柱，借环境破盾比硬拼快一倍'],
    drillId: 'dam_conduit_emp',
  },
  {
    id: 'mech_mirage_relay',
    category: 'weapons_props',
    code: 'MECH-03',
    name: '海市蜃楼假门、离网护盾与战友接力',
    actTag: '进阶技巧',
    illustrationId: 'mech_mirage_relay',
    accentColor: '#e875ff',
    roleSummary: '第三幕真假门试射识破、离网护盾（Aegis）容错与阿驰/凌工/铁叔/苏念场外战友接力支援。',
    signatureMoves: ['+15 闪烁假门实为减员陷阱，开火即可显形', '离网护盾可完整抵挡一次致命减员', '关键节点触发 4 位战友定向接力（加速/雷网/导弹齐射/破幻）'],
    counterTips: ['养成路过闪烁高额蓝门先点射试探的习惯，切忌无脑直冲'],
    drillId: 'sanctuary_mirage_audit',
  },
  {
    id: 'mech_overcontrol_burst',
    category: 'weapons_props',
    code: 'MECH-04',
    name: '上滑越权爆发、链式油桶与巡航车',
    actTag: '主动节奏',
    illustrationId: 'mech_overcontrol_burst',
    accentColor: '#ffca2c',
    roleSummary: '命中、击杀、翻红门、引爆油桶、拦截押运车与击破 Boss 部位确定性充能至 100%，手指上滑（或按 W/↑/空格、点击底部能量条）开启 3.6 秒主动强攻爆发。',
    signatureMoves: ['激活瞬间触发 0.085s 顿帧与 5.8m 穿甲冲击波（击退小怪并重削盾卫护盾）', '3.6 秒内射速间隔 ×0.66、伤害 ×1.45、穿透 +1、翻红门 ×1.70、削盾 ×2.0，且强穿常规机制怪锁血', '相邻普通油桶触发链式殉爆（范围 +1.4m、总计 +13 充能，保护 OMNI Ω 锚点不误爆）'],
    armorOrTriggerNote: '爆发期属于强攻窗口（不附带免费无敌），仍需切道躲避激光、货车与 Boss 技能；保留 Boss 阶段/护盾/OMNI Ω 锁机制，3-3 假牌匾与实体总闸期间禁止误触。',
    counterTips: ['蓄满后不必立刻交掉，留给高抗红门、未破招机制怪堆或 Boss 突击蜘蛛波与暴露核心收益最高', '双联相邻油桶一枪触发链式殉爆既能清屏又能快速攒满爆发能量'],
    drillId: 'overcontrol_burst_drill',
  },
];
