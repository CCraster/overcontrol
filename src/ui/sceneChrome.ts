import type { StageId } from '../content/campaign';
import {
  ensureSafariChromeAnchors,
  syncSceneChromeColor,
  syncStandaloneClass,
} from '../vendor/web-game-kit/display';

/**
 * 同步 iOS 26/27 Safari 系统顶栏/底栏与页面边缘色：
 * - 使用唯一的 --scene-edge 同步 meta[name="theme-color"]、html/body 背景与顶底 20px 实色锚点；
 * - 切关或往返首页时，由共享 syncSceneChromeColor() 写入实色并触发 replaceWith(cloneNode(true)) 清除 WebKit 采样缓存。
 */
export const SCENE_CHROME_COLORS: Record<'map' | 'battle' | 'v2', string> = {
  // 与 WorldMapScene 晴朗海天主调一致
  map: '#529dc0',
  // 与 BattleScene 晴朗天空与上下光学渐隐边缘一致
  battle: '#63a3c7',
  // 与 v2 启动幕及首页深暗底色一致，保持首屏无缝衔接
  v2: '#111822',
};

/**
 * 全 9 关实战边缘主色：兼顾每关 3D 天空顶色（skyTop）与底段路面基调，
 * 既避免明亮天空关卡在 iOS 26/27 Safari 顶栏出现深黑割裂块，又避免底栏给路面蒙亮蓝雾。
 */
export const STAGE_CHROME_COLORS: Record<StageId, string> = {
  '1-1': '#64829e',
  '1-2': '#423a4b',
  '1-3': '#243447',
  '2-1': '#182839',
  '2-2': '#284760',
  '2-3': '#1f1935',
  '3-1': '#435c7a',
  '3-2': '#3e536d',
  '3-3': '#475e78',
};

export function resolveV2SceneChromeColor(stageId: StageId, inBattle: boolean): string {
  if (!inBattle) return SCENE_CHROME_COLORS.v2;
  return STAGE_CHROME_COLORS[stageId] ?? SCENE_CHROME_COLORS.v2;
}

export function mountSafariChromeAnchors(container?: HTMLElement | null): void {
  if (typeof document === 'undefined') return;
  ensureSafariChromeAnchors(container ?? undefined);
}

export function syncSceneChrome(mode: 'map' | 'battle' | 'v2'): void {
  if (typeof document === 'undefined') return;
  syncSceneChromeColor(SCENE_CHROME_COLORS[mode], '--scene-edge');
  syncStandaloneClass();
}

export function syncV2SceneChrome(stageId: StageId, inBattle: boolean): void {
  if (typeof document === 'undefined') return;
  syncSceneChromeColor(resolveV2SceneChromeColor(stageId, inBattle), '--scene-edge');
  syncStandaloneClass();
}
