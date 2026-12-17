import type { DomainPalette } from './types';

/**
 * OVERCONTROL v0.2.0 视觉美学宪法 Token（严格对标确认的两张新定标图）：
 * - 阵营对立：OMNI 洁癖瓷白 + 黑缝 + 激光红 vs 人类钴蓝工装 + 安全明黄头盔 + 大红物理总闸；
 * - 场景通透：晴朗蔚蓝渐变天际 + 暖白地平线 + 暖红土峡谷 + 翠绿针叶松 + 水泥桥面斑驳投影；
 * - 平面 UI：暖米白复古工程档案卡纸 + 实心墨黑粗描边 + 硬投影 + 安全黄机械实体大键。
 */
export const THEME_TOKENS = {
  // 复古工程手账 / 实体工业 UI 色板
  paperCream: '#f4eee0',
  paperWarm: '#eae1cd',
  inkBlack: '#161b22',
  steelSlate: '#2e3844',
  textInk: '#161b22',
  textMuted: '#4c5968',
  safetyYellow: '#f7bf32',
  safetyYellowBright: '#ffd75e',
  cobaltBlue: '#1f6fd8',
  courierTeal: '#1e9a8e',
  omniWhite: '#f3f6fa',
  omniJoint: '#1e242c',
  omniLaserRed: '#ff384c',
  overrideCyan: '#29d8ff',
  protocolGreen: '#26c98e',
  crateOlive: '#5d7c47',
  coneOrange: '#f56a2c',
  gold: '#f7bf32',
} as const;

export const LOGISTICS_PALETTE: DomainPalette = {
  skyTop: '#63a3c7',
  skyBottom: '#f7e6c4',
  fog: '#d8e5ee',
  sunLight: '#fff3d6',
  hemiSky: '#c7e8ff',
  hemiGround: '#876953',
  road: '#737a82',
  curb: '#d6d2c7',
  rail: '#53616e',
  cliff: '#c9784e',
  foliage: '#3d8b47',
  accent: '#f7bf32',
};
