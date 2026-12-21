import { VOICE_LINES } from '../../content/voices';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDefaultSave, parseSaveData } from '../../storage/saveStore';
import {
  SCENE_CHROME_COLORS,
  STAGE_CHROME_COLORS,
  resolveV2SceneChromeColor,
  syncSceneChrome,
} from '../sceneChrome';
import { installAntiZoomGuard } from '../viewportGuard';

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') out.push(...collectFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('OVERCONTROL 架构、iOS Safari 边缘与视觉规范守卫', () => {
  const srcRoot = join(process.cwd(), 'src');
  const publicAudioRoot = join(process.cwd(), 'public', 'audio');

  it('启动屏在全局样式到达前即锁定边框尺寸、行高与 iOS 独立模式 100vh 高度', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    const css = html.split('<style>')[1]!.split('</style>')[0]!;
    expect(html).toMatch(/navigator\.standalone[\s\S]*classList\.add\(['"]ios-standalone['"]\)/);
    expect(css).toMatch(/html,\s*body,\s*#root\s*\{[^}]*height:\s*100%;[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/html\.ios-standalone\s+#oc-boot-splash\s*\{[^}]*bottom:\s*auto;[^}]*height:\s*100vh/);
    expect(css).toMatch(/@media\s*\(display-mode:\s*standalone\)[\s\S]*#oc-boot-splash\s*\{[^}]*height:\s*100vh/);
    expect(css).toMatch(/#oc-boot-splash,\s*#oc-boot-splash \*\s*\{[^}]*box-sizing:\s*border-box/);
    expect(css).toMatch(/#oc-boot-splash,\s*\.oc-boot-word,\s*\.oc-boot-sub\s*\{[^}]*line-height:\s*1\.2/);
    expect(css).toMatch(/\.oc-boot-emblem\s*\{[^}]*width:\s*68px;\s*height:\s*68px/);
    expect(css).toMatch(/\.oc-boot-bar\s*\{[^}]*width:\s*176px;\s*height:\s*8px/);
  });

  it('src/engine/ 保持纯 TypeScript，零 Three.js / DOM / WebAudio 依赖', () => {
    const engineFiles = collectFiles(join(srcRoot, 'engine'));
    expect(engineFiles.length).toBeGreaterThanOrEqual(4);
    for (const file of engineFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content, `${file} 不得依赖 three`).not.toMatch(/from\s+['"]three['"]/);
      expect(content, `${file} 不得直接访问 window/document`).not.toMatch(/\b(window|document)\./);
      expect(content, `${file} 不得依赖 AudioContext`).not.toMatch(/AudioContext/);
    }
  });

  it('全站零浏览器原生 select / checkbox / range 控件', () => {
    const allFiles = collectFiles(srcRoot);
    for (const file of allFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content, `${file} 禁止使用原生 <select>`).not.toMatch(/<select[\s>]/);
      expect(content, `${file} 禁止使用原生 checkbox`).not.toMatch(/type=["']checkbox["']/);
      expect(content, `${file} 禁止使用原生 range`).not.toMatch(/type=["']range["']/);
    }
  });

  it('iOS Safari 统一单色 --scene-edge、100dvh 与上下光学渐隐契约完整落地', () => {
    const css = readFileSync(join(srcRoot, 'styles.css'), 'utf8');
    const v2Css = readFileSync(join(srcRoot, 'v2', 'v2Styles.css'), 'utf8');
    const showcaseSrc = readFileSync(join(srcRoot, 'v2', 'FirstSceneShowcase.ts'), 'utf8');
    expect(css).toContain('height: 100dvh;');
    expect(css).toContain('.safari-top-chrome-anchor');
    expect(css).toContain('.safari-bottom-chrome-anchor');
    expect(css).toContain('--scene-edge:');
    expect(css).toContain('var(--scene-edge)');
    expect(css).not.toContain('--scene-edge-top');
    expect(css).not.toContain('--scene-edge-bottom');
    expect(css).toContain('display-mode: standalone');
    expect(v2Css).toContain('display-mode: standalone');
    expect(v2Css).toContain('html.ios-standalone .v2-viewport');
    expect(v2Css).not.toContain('width: 100% !important');
    expect(showcaseSrc).toContain('ResizeObserver');
    expect(showcaseSrc).toContain('visualViewport');
    expect(showcaseSrc).toContain('computeResponsiveFov');
    expect(showcaseSrc).toContain('getRenderTarget().setSize');
    expect(existsSync(join(process.cwd(), 'public', 'manifest.webmanifest'))).toBe(true);
    const manifestJson = JSON.parse(readFileSync(join(process.cwd(), 'public', 'manifest.webmanifest'), 'utf8')) as {
      display?: string;
    };
    expect(manifestJson.display).toBe('fullscreen');
    expect(css).toContain('background-color: var(--scene-edge);');
    expect(css).toContain('height: max(20px, var(--safe-top));');
    expect(css).toContain('height: max(20px, var(--safe-bottom));');
    expect(css).toContain('touch-action: none;');
    expect(v2Css).toContain('--hud-bottom-clip');
    expect(v2Css).toContain('.v2-viewport::before');
    expect(v2Css).toContain('.v2-result-body');
    expect(v2Css).toContain('.v2-story-scroll');
    expect(SCENE_CHROME_COLORS.map).toMatch(/^#/);
    expect(SCENE_CHROME_COLORS.battle).toMatch(/^#/);
    expect(SCENE_CHROME_COLORS.v2).toMatch(/^#/);
    for (const id of ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'] as const) {
      expect(STAGE_CHROME_COLORS[id]).toMatch(/^#[0-9a-f]{6}$/i);
      expect(resolveV2SceneChromeColor(id, false)).toBe('#111822');
      expect(resolveV2SceneChromeColor(id, true)).toBe(STAGE_CHROME_COLORS[id]);
    }
    expect(typeof syncSceneChrome).toBe('function');
    expect(typeof installAntiZoomGuard).toBe('function');
  });

  it('预览/发布版本热检测提示条已接入并兼容 BASE_URL', () => {
    const appSrc = readFileSync(join(srcRoot, 'App.tsx'), 'utf8');
    const hookSrc = readFileSync(join(srcRoot, 'ui', 'useUpdateCheck.ts'), 'utf8');
    expect(appSrc).toContain('useUpdateCheck');
    expect(appSrc).toContain('立即更新');
    expect(hookSrc).toContain('__build_meta.json');
    expect(hookSrc).toContain('BASE_URL');
  });

  it('离线母带三幕配乐（7 首无缝循环）、品牌 Logo/图标套件、iOS WebKit 音频恢复底线与 36 条重击 SFX 全部就位', () => {
    const audioSrc = readFileSync(join(srcRoot, 'audio', 'AudioEngine.ts'), 'utf8');
    const audioCode = audioSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(audioCode).toContain('BASE_URL');
    expect(audioCode).toContain('loopStart');
    expect(audioCode).toContain('loopEnd');
    expect(audioCode).toContain('setActAudioScope');
    // iOS Safari / PWA 后台音频恢复铁律：严禁手调 suspend，必须覆盖 pageshow/onstatechange/clockStalled 与全局手势恢复
    expect(audioCode).not.toMatch(/\.suspend\s*\(/);
    expect(audioCode).toContain('pageshow');
    expect(audioCode).toContain('onstatechange');
    expect(audioCode).toContain('clockStalled');
    expect(audioCode).toContain('pointerdown');
    const required = [
      'bgm_map.m4a',
      'bgm_run.m4a',
      'bgm_boss.m4a',
      'bgm_dam_run.m4a',
      'bgm_dam_boss.m4a',
      'bgm_sanctuary_run.m4a',
      'bgm_omni_boss.m4a',
      'sfx_shot_rivet.m4a',
      'sfx_shot_gatling.m4a',
      'sfx_shot_shotgun.m4a',
      'sfx_shot_pulse.m4a',
      'sfx_shot_missile.m4a',
      'sfx_shot_burst.m4a',
      'sfx_shot_arc.m4a',
      'sfx_shot_sonic.m4a',
      'sfx_hit_ceramic.m4a',
      'sfx_hit_crit.m4a',
      'sfx_hit_shield.m4a',
      'sfx_prop_block.m4a',
      'sfx_chain_arc.m4a',
      'sfx_kill_shatter.m4a',
      'sfx_gate_charge.m4a',
      'sfx_gate_override.m4a',
      'sfx_crate_smash.m4a',
      'sfx_mech_drop.m4a',
      'sfx_turret_deploy.m4a',
      'sfx_boss_phase.m4a',
      'sfx_segment_clear.m4a',
      'sfx_defeat.m4a',
      'sfx_ui_switch.m4a',
      'sfx_ui_deploy.m4a',
      'sfx_paper_rip.m4a',
      'sfx_boss_entry.m4a',
      'sfx_rail_charge.m4a',
      'sfx_rail_fire.m4a',
      'sfx_liberation.m4a',
      'sfx_arc_zap.m4a',
      'sfx_breaker_cut.m4a',
      'sfx_pylon_emp.m4a',
      'sfx_mirage_shatter.m4a',
      'sfx_plaque_smash.m4a',
      'sfx_master_switch.m4a',
      'sfx_ally_relay.m4a',
    ];
    for (const file of required) {
      expect(existsSync(join(publicAudioRoot, file)), `缺少母带音频 ${file}`).toBe(true);
    }

    const publicRoot = join(process.cwd(), 'public');
    for (const brandFile of [
      'favicon.ico',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'assets/brand/overcontrol_logo.webp',
      'assets/brand/overcontrol_emblem.webp',
    ]) {
      expect(existsSync(join(publicRoot, brandFile)), `缺少品牌/图标资产 ${brandFile}`).toBe(true);
    }
  });

  it('防偏离顶层设计守卫：全部 135 条语音事件 ID 100% 匹配 voices.ts 且存在真实配音文件，三幕主脑代号严格锁定', () => {
    const voicesSrc = readFileSync(join(srcRoot, 'content', 'voices.ts'), 'utf8');
    const declaredVoiceIds = new Set(Array.from(voicesSrc.matchAll(/id:\s*'([a-z0-9_]+)'/g)).map((m) => m[1]!));
    expect(declaredVoiceIds.size).toBe(135);
    expect(VOICE_LINES).toHaveLength(135);

    // 校验每条声明的语音均具备真实 .m4a 音频文件
    for (const id of declaredVoiceIds) {
      expect(existsSync(join(publicAudioRoot, `voice_${id}.m4a`)), `缺少真实中文配音 voice_${id}.m4a`).toBe(true);
    }

    // 扫描核心引擎目录中触发的全部语音 ID，严禁出现未注册或拼错的静默丢失 ID！
    const engineFiles = collectFiles(join(srcRoot, 'engine')).filter((f) => !f.includes('__tests__'));
    const usedIds: string[] = [];
    for (const file of engineFiles) {
      const content = readFileSync(file, 'utf8');
      usedIds.push(
        ...Array.from(content.matchAll(/lineId:\s*'([a-z0-9_]+)'(?!\s*\+)/g)).map((m) => m[1]!),
        ...Array.from(content.matchAll(/emitVoice\('([a-z0-9_]+)'\)/g)).map((m) => m[1]!),
      );
    }
    // 关卡配置、导演选句和模式入口的语音字面量也必须在注册表中。
    for (const path of ['content/stageVoices.ts', 'audio/voiceDirector.ts', 'v2/V2FirstSceneView.tsx']) {
      const content = readFileSync(join(srcRoot, path), 'utf8');
      for (const [, id] of content.matchAll(/'((?:act[123]_|combat_|route01_|volt02_|omni99_|eng_start|squad_victory|workshop_upgrade_|daily_breach_intro|overcontrol_run_intro)[a-z0-9_]*)'/g)) {
        usedIds.push(id!);
      }
    }
    // 动态拼接的 4 位伙伴接力语音同样纳入白名单硬校验
    for (const relayHero of ['achi', 'linggong', 'tieshu', 'sunian']) {
      usedIds.push(`relay_${relayHero}`);
    }
    expect(usedIds.length).toBeGreaterThanOrEqual(15);
    for (const id of usedIds) {
      expect(declaredVoiceIds.has(id), `引擎发出未在 voices.ts 注册的语音 ID: ${id}`).toBe(true);
    }

    // 校验三幕主脑与 campaign.ts 单一事实源一致
    const protoSrc = readFileSync(join(srcRoot, 'engine', 'm1Prototype.ts'), 'utf8');
    const directorSrc = readFileSync(join(srcRoot, 'engine', 'm1Director.ts'), 'utf8');
    const campaignSrc = readFileSync(join(srcRoot, 'content', 'campaign.ts'), 'utf8');
    expect(protoSrc).toContain('ROUTE-01 调度龙门主机');
    expect(campaignSrc).toContain("bossCode: 'ROUTE-01'");
    expect(campaignSrc).toContain("bossCode: 'VOLT-02'");
    expect(campaignSrc).toContain("bossCode: 'OMNI v9.9'");

    // G9 叙事一致性守卫：严禁出现未登记的幻觉关卡名《白昼算法塔》，统一指向第 2 幕《巨涡能源大坝》与 94.2% 自动化托管协议
    const v2ViewSrc = readFileSync(join(srcRoot, 'v2', 'V2FirstSceneView.tsx'), 'utf8');
    const designSpecSrc = readFileSync(join(process.cwd(), 'DESIGN_SPEC.md'), 'utf8');
    const domainsSrc = readFileSync(join(srcRoot, 'content', 'domains.ts'), 'utf8');
    expect(v2ViewSrc).not.toContain('白昼算法塔');
    expect(campaignSrc).toContain('巨涡能源大坝');
    expect(campaignSrc).toContain('本区 94.2% 的自动化托管协议，均由市民本人自愿签署');
    expect(voicesSrc).toContain('本区 94.2% 的自动化托管协议，均由市民本人自愿签署');
    expect(designSpecSrc).toContain('本区 94.2% 的自动化托管协议，均由市民本人自愿签署');
    expect(designSpecSrc).not.toContain('94.2% 的市民自愿签署');
    expect(domainsSrc).toContain("name: '404 物流枢纽'");
    expect(domainsSrc).not.toContain('404 峡谷物流桥');

    // 首屏无浅蓝闪屏守卫 + P1-15 旧版 legacy 隔离 + P1-01 词条跑图阶段口径守卫
    const stylesSrc = readFileSync(join(srcRoot, 'styles.css'), 'utf8');
    const mainSrc = readFileSync(join(srcRoot, 'main.tsx'), 'utf8');
    const appSrc = readFileSync(join(srcRoot, 'App.tsx'), 'utf8');
    expect(stylesSrc).toContain('--scene-edge: #111822;');
    expect(stylesSrc).not.toContain('--scene-edge: #529dc0;');
    expect(mainSrc).toContain('import.meta.env.DEV');
    expect(appSrc).toContain('LEGACY_DEV_STORAGE_KEY');
    expect(directorSrc).toContain('跑图阶段分拣蜘蛛更密集，高爆橙核双倍刷新');
    expect(directorSrc).toContain('跑图阶段红激光墙减半');

    // P1-07 页面战斗时钟入口守卫：所有开局/暂停/继续/检查站/重开按钮必须透传 React 原生事件时间戳 e.nativeEvent
    expect(v2ViewSrc).toContain('gameRef.current?.togglePause(e.nativeEvent)');
    expect(v2ViewSrc).toMatch(/gameRef\.current\?\.loadStage\(cfg,\s*true,\s*ev\b/);
    expect(v2ViewSrc).toContain('gameRef.current?.selectProtocol(opt.id, e.nativeEvent)');
    expect(v2ViewSrc).toContain('gameRef.current?.restartGame(false, e.nativeEvent)');
    expect(v2ViewSrc).toContain('gameRef.current?.restartGame(true, e.nativeEvent)');
    expect(v2ViewSrc).not.toMatch(/gameRef\.current\?\.togglePause\(\s*\)/);
    expect(v2ViewSrc).not.toMatch(/gameRef\.current\?\.startGame\(\s*\)/);
    expect(v2ViewSrc).not.toMatch(/gameRef\.current\?\.restartGame\(\s*(true|false)\s*\)/);

    // 品牌交互体验守卫：默认设置不含 Debug 项，由 Logo 连点 7 次触发，且全站具备定制美漫滚动条
    const homeShellSrc = readFileSync(join(srcRoot, 'v2', 'HomeAndStoryShell.tsx'), 'utf8');
    const settingsSlice = homeShellSrc.slice(homeShellSrc.indexOf('export function SettingsModal'));
    const v2Css = readFileSync(join(srcRoot, 'v2', 'v2Styles.css'), 'utf8');
    expect(settingsSlice).not.toContain('Debug');
    expect(v2ViewSrc).toContain('handleLogoTap');
    expect(v2Css).toContain('::-webkit-scrollbar');
  });

  it('外部存档解析具备边界校验与安全降级', () => {
    const fallback = createDefaultSave();
    expect(parseSaveData(null)).toEqual(fallback);
    const parsed = parseSaveData({
      liberatedDomains: ['domain-01-logistics', 123],
      unlockedSquads: ['couriers'],
      selectedSquadId: 'couriers',
      settings: { bgmVolume: 99, sfxVolume: -2, ecoMode: true },
    });
    expect(parsed.liberatedDomains).toEqual(['domain-01-logistics']);
    expect(parsed.unlockedSquads).toContain('engineers');
    expect(parsed.unlockedSquads).toContain('couriers');
    expect(parsed.settings.bgmVolume).toBe(1);
    expect(parsed.settings.sfxVolume).toBe(0);
    expect(parsed.settings.ecoMode).toBe(true);
  });
});
