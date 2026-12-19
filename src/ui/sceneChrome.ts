import { syncSceneChromeColor, syncStandaloneClass } from '../vendor/web-game-kit/display';

/**
 * 同步 iOS 26/27 Safari 系统顶栏/底栏与页面边缘色（复刻同系列 Web 游戏已验证的单色锚点方案）：
 * iOS Safari 会使用同一个 <meta name="theme-color"> / 根背景同时渲染顶部状态栏与底部悬浮地址栏；
 * 因此每个场景只使用唯一的 --scene-edge，将 meta[name="theme-color"]、html/body 背景与上下光学渐隐锚点全部统一，
 * 彻底消除 iOS 26/27 Safari 上下硬色块断层。
 */
export const SCENE_CHROME_COLORS: Record<'map' | 'battle' | 'v2', string> = {
  // 与 WorldMapScene 晴朗海天主调一致
  map: '#529dc0',
  // 与 BattleScene 晴朗天空与上下光学渐隐边缘一致
  battle: '#63a3c7',
  // 与 v2 第一幕高空暗钢龙门吊顶与底部潮湿黑曜石跑道上下统一，彻底消除 iOS 27 Safari 上下色块断层
  v2: '#111822',
};

export function syncSceneChrome(mode: 'map' | 'battle' | 'v2'): void {
  if (typeof document === 'undefined') return;
  syncSceneChromeColor(SCENE_CHROME_COLORS[mode], '--scene-edge');
  // 识别 PWA 独立全屏模式，独立模式下由系统接管全屏并隐藏浏览器上下锚点
  syncStandaloneClass();
}
