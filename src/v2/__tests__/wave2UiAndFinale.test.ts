import { readFileSync } from 'node:fs';
import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { M1CoreSimulation } from '../../engine/m1Prototype';
import { createDefaultRunConfig } from '../../content/campaign';
import { StoryIntroModal } from '../HomeAndStoryShell';
import {
  ArmamentSheet,
  BattleMessages,
  createLazyPanel,
  DamageReport,
  LazyPanelErrorBoundary,
  MasterSwitchLever,
  PlaqueCertificate,
} from '../V2FirstSceneView';

const spoiler = /假牌匾|牌匾|总电?闸|轰碎|签字封印|异常脉动|滑向|瞄准红印/;
type EventProps = {
  className?: string;
  children?: unknown;
  onPointerDown?: (event: unknown) => void;
  onPointerMove?: (event: unknown) => void;
  onPointerCancel?: (event: unknown) => void;
  onClick?: (event: unknown) => void;
};

function findControl(node: unknown, className: string): EventProps | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const result = findControl(child, className);
      if (result) return result;
    }
  }
  if (!isValidElement<EventProps>(node)) return;
  return node.props.className?.split(' ').includes(className)
    ? node.props : findControl(node.props.children, className);
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.doUnmock('react');
  vi.resetModules();
});

it('首次直接展示可撕回执，四幕背景故事只在重温中出现，均隐藏终局反转', async () => {
  const home = vi.fn();
  const html = renderToStaticMarkup(createElement(StoryIntroModal, { isReplay: false, onFinishToHome: home }));
  for (const title of ['OMNI 市政厅 · 市民手动权限注销回执', '#404-ZHOU', '永久休假 · 已生效',
    '按住向右撕开', '先去首页', '撕毁注销单 · 立刻开工']) expect(html).toContain(title);
  expect(html).not.toContain('序章分镜进度');
  expect(html).not.toMatch(spoiler);
  let page = 0;
  vi.resetModules();
  vi.doMock('react', () => ({
    useEffect() {},
    useState: (initial: unknown) => [initial === 0 ? page : initial, vi.fn()],
  }));
  const shell = await import('../HomeAndStoryShell');
  for (; page < 4; page++) {
    const archive = renderToStaticMarkup(createElement(shell.StoryIntroModal, { isReplay: true, onFinishToHome: home }));
    expect(archive).toContain('CASE 0' + (page + 1));
    expect(archive).not.toMatch(spoiler);
  }
});

it.each(['拖动', '按钮', '首页'])('首次撕单通过%s操作，动画结束才进入首战，取消手势不误触', async method => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  const progress = vi.fn();
  vi.resetModules();
  vi.doMock('react', () => ({
    useState: (initial: unknown) => [initial, initial === 0 ? progress : vi.fn()],
    useRef: (current: unknown) => ({ current }),
    useEffect() {},
  }));
  const { FirstRunTearNoticeModal } = await import('../HomeAndStoryShell');
  const onTear = vi.fn(), onStartBattleNow = vi.fn(), onFinishToHome = vi.fn();
  const notice = FirstRunTearNoticeModal({ isReplay: false, onTear, onStartBattleNow, onFinishToHome });
  const strip = findControl(notice, 'v2-tear-strip')!;
  const event = { pointerId: 9, isPrimary: true, button: 0, clientX: 20,
    currentTarget: { setPointerCapture: vi.fn(), clientWidth: 300 } };
  strip.onPointerDown!(event);
  strip.onPointerMove!({ ...event, clientX: 80 });
  expect(progress.mock.lastCall![0]).toBeGreaterThan(0);
  expect(progress.mock.lastCall![0]).toBeLessThan(1);
  strip.onPointerCancel!(event);
  strip.onPointerMove!({ ...event, clientX: 260 });
  expect(progress).toHaveBeenLastCalledWith(0);
  expect(onTear).not.toHaveBeenCalled();
  if (method === '首页') {
    findControl(notice, 'v2-notice-home')!.onClick!(event);
    vi.advanceTimersByTime(5000);
    expect(onFinishToHome).toHaveBeenCalledOnce();
    expect(onStartBattleNow).not.toHaveBeenCalled();
    expect(onTear).not.toHaveBeenCalled();
    return;
  }
  if (method === '拖动') {
    strip.onPointerDown!(event);
    strip.onPointerMove!({ ...event, clientX: 260 });
    expect(onTear).toHaveBeenCalledOnce();
  }
  const button = findControl(notice, 'v2-notice-start')!;
  button.onClick!(event);
  button.onClick!(event);
  expect(onTear).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(379);
  expect(onStartBattleNow).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(onStartBattleNow).toHaveBeenCalledOnce();
  expect(onFinishToHome).not.toHaveBeenCalled();
});

it('结案证明仅签收按钮拦截触摸，签收两次或主动移向印章才提前显示指引', () => {
  const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 100000));
  sim.jumpToBossPhase2();
  const hud = sim.getSnapshot();
  const mp = { ...hud.boss!.metaPlaque!, elapsedSec: 5.99, fakeAcceptClicks: 1 };
  const props = { mp, hud, reply: '请保留签字封印', onAccept: vi.fn() };
  const panel: ReactElement<EventProps> = PlaqueCertificate(props);
  expect(panel.props.onPointerDown).toBeUndefined();
  expect(renderToStaticMarkup(panel)).not.toMatch(spoiler);
  const css = readFileSync(new URL('../v2Styles.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\.v2-meta-plaque-panel\s*\{[^}]*pointer-events:\s*none/);
  expect(css).toMatch(/\.v2-meta-fake-btn\s*\{[^}]*pointer-events:\s*auto/);
  const accept = findControl(panel, 'v2-meta-fake-btn')!;
  const initialHtml = renderToStaticMarkup(panel);
  expect(initialHtml).toContain('RANK S');
  expect(initialHtml).toContain('签收 S 级永久休假');
  expect(initialHtml).not.toContain('S+');
  const stopPropagation = vi.fn();
  accept.onPointerDown!({ stopPropagation });
  accept.onClick!({ stopPropagation });
  expect(props.onAccept).toHaveBeenCalledOnce();
  expect(stopPropagation).toHaveBeenCalledTimes(2);
  mp.fakeAcceptClicks = 2;
  expect(renderToStaticMarkup(PlaqueCertificate(props))).toContain('紧急通讯');
  mp.fakeAcceptClicks = 0;
  mp.swipeUnlocked = true;
  mp.hp = mp.maxHp * .75;
  const damaged = renderToStaticMarkup(PlaqueCertificate(props));
  for (const text of ['is-cracked', '瞄准红印', '破损 25%']) expect(damaged).toContain(text);
});

it('教学首两条横幅和开场电台字幕同时显示，其他事件仍给字幕让位', () => {
  const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100000));
  sim.startRun();
  const subtitle = { id: 'intro', speaker: 'omni', speakerName: 'OMNI', text: '开场广播', expiresAt: 12 } as const;
  for (const [time, text] of [[1, '左右滑动 · 对准目标自动射击'], [6, '对准红门 · 射到数字变蓝']] as const) {
    while (sim.getSnapshot().elapsed < time) sim.step(1 / 60);
    const banner = sim.getSnapshot().eventBanner;
    const html = renderToStaticMarkup(createElement(BattleMessages, { banner, subtitle }));
    expect(html).toContain(text);
    expect(html).toContain(subtitle.text);
  }
  const banner = { text: '普通事件', tone: 'gold' } as const;
  expect(renderToStaticMarkup(createElement(BattleMessages, { banner, subtitle }))).not.toContain(banner.text);
});

it('首战教学暂缓机甲晋升时显示达标提示', () => {
  const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100000));
  sim.startRun();
  sim.debugSetTroops(22);
  const hud = sim.getSnapshot();
  expect(hud.formation.mechs).toBe(0);
  const html = renderToStaticMarkup(createElement(ArmamentSheet, { hud }));
  expect(html).toContain('兵力已达标 · 通过教学段后自动晋升机甲');
  expect(html).not.toContain('差 -');
});

it('无伤、有战损的胜利战报均隐藏致命来源，战败时显示真实终击', () => {
  const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100000));
  sim.startRun();
  const render = (status: 'victory' | 'defeat') =>
    renderToStaticMarkup(createElement(DamageReport, { status, summary: sim.getSnapshot().damageSummary }));
  sim['triggerArcDash'](0, 1);
  sim['damageSquad'](2, 0, 1, 'laser_wall');
  const clean = render('victory');
  expect(clean).toContain('精密闪避 · 零减员');
  expect(clean).not.toContain('弹反挡伤');
  expect(clean).toContain('无伤完美通关');
  expect(clean).not.toMatch(/终击致命来源|机械围攻|主要减员来源/);
  sim['damageSquad'](2, 0, 1, 'laser_wall');
  const injured = render('victory');
  expect(injured).toContain('主要减员来源');
  expect(injured).toContain('高压红色安眠激光墙');
  expect(injured).toContain('拦阻次数');
  expect(injured).not.toMatch(/终击致命来源|机械围攻|无伤/);
  sim['invulnTimer'] = 0;
  sim['damageSquad'](10, 0, 1, 'cargo_truck');
  const defeat = render('defeat');
  expect(defeat).toContain('终击致命来源');
  expect(defeat).toContain('503 失控无人货车');
});

it('预热与首次打开复用同一导入，加载成功后重复挂载同步显示面板', async () => {
  const Hub = () => createElement('div', null, '调度中枢');
  const load = vi.fn(async () => ({ default: Hub }));
  const panel = createLazyPanel(load);
  const mount = () => new LazyPanelErrorBoundary({ panel, onHome: vi.fn(), panelProps: {} });
  const lazyPanel = panel.Panel;
  const preload = panel.preload();
  expect(panel.preload()).toBe(preload);
  renderToStaticMarkup(mount().render());
  expect(panel.Panel).toBe(lazyPanel);
  await preload;
  for (let i = 0; i < 3; i++) {
    expect(panel.Panel).toBe(Hub);
    expect(renderToStaticMarkup(mount().render())).toContain('调度中枢');
  }
  expect(load).toHaveBeenCalledOnce();
});

it('离线预热失败后，首次主动打开仍可重新导入', async () => {
  const load = vi.fn(async () => ({ default: () => createElement('div', null, '404 车间') }))
    .mockRejectedValueOnce(new Error('offline'));
  const panel = createLazyPanel(load);
  await expect(panel.preload()).rejects.toThrow('offline');
  const boundary = new LazyPanelErrorBoundary({ panel, onHome: vi.fn(), panelProps: {} });
  renderToStaticMarkup(boundary.render());
  expect(load).toHaveBeenCalledTimes(2);
  await panel.preload();
  expect(renderToStaticMarkup(boundary.render())).toContain('404 车间');
});

it('按需面板异常时只替换面板，支持重新导入和返回首页', async () => {
  const onHome = vi.fn();
  const load = vi.fn(async () => ({ default: () => createElement('div', null, '调度中枢') }))
    .mockRejectedValueOnce(new Error('offline'));
  const panel = createLazyPanel(load);
  const boundary = new LazyPanelErrorBoundary({ panel, onHome, panelProps: {} });
  const first = panel.Panel;
  // 服务端渲染不执行 React 错误边界的捕获阶段，显式传入同一批失败后状态与点击回调。
  renderToStaticMarkup(boundary.render());
  await expect(load.mock.results[0]!.value).rejects.toThrow('offline');
  const fail = () => Object.assign(boundary.state, LazyPanelErrorBoundary.getDerivedStateFromError());
  fail();
  const card = boundary.render();
  expect(renderToStaticMarkup(card)).toMatch(/面板加载失败.*重试加载.*返回首页/);
  vi.spyOn(boundary, 'setState').mockImplementation(next => { Object.assign(boundary.state, next); });
  findControl(card, 'v2-primary-btn')!.onClick!({});
  expect(boundary.state.failed).toBe(false);
  expect(panel.Panel).not.toBe(first);
  renderToStaticMarkup(boundary.render());
  expect(load).toHaveBeenCalledTimes(2);
  await load.mock.results[1]!.value;
  expect(renderToStaticMarkup(boundary.render())).toContain('调度中枢');
  fail();
  findControl(boundary.render(), 'v2-secondary-btn')!.onClick!({});
  expect(onHome).toHaveBeenCalledOnce();
});

it('H-01 & M-04 & M-09：物理红闸仅归中后可下拉提交、武装面板展示已焊模块、懒加载等待态提供返回首页', () => {
  // 1) MasterSwitchLever 未归中时只读提示，归中后可拖拽下拉与键盘提交、半途松手回弹
  const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 20260702));
  sim.jumpToBossPhase3(20260702);
  const unalignedSw = {
    ...sim.getSnapshot().boss!.masterSwitch!,
    phase: 'ready_center' as const,
    needsExit: false,
    alignedAtCenter: false,
  };
  const unalignedHtml = renderToStaticMarkup(
    createElement(MasterSwitchLever, { sw: unalignedSw, onPull: vi.fn(), onRelease: vi.fn() }),
  );
  expect(unalignedHtml).not.toContain('v2-master-switch-lever');
  expect(unalignedHtml).toContain('单指滑到赛道正中');

  const alignedSw = { ...unalignedSw, alignedAtCenter: true, pullProgress: 0 };
  const alignedHtml = renderToStaticMarkup(
    createElement(MasterSwitchLever, { sw: alignedSw, onPull: vi.fn(), onRelease: vi.fn() }),
  );
  expect(alignedHtml).toContain('v2-master-switch-lever');
  expect(alignedHtml).toContain('aria-orientation="vertical"');
  expect(alignedHtml).toContain('拉下总闸');

  // 2) ArmamentSheet 完整展示已焊武器模块（M-04）
  const modSim = new M1CoreSimulation(createDefaultRunConfig('2-2', 'engineers', 20260703));
  modSim.startRun();
  const crateProp = modSim['spawnProp']('weapon_crate', 0, -10, 1, 'arc_coil');
  modSim['openWeaponCrate'](crateProp);
  modSim.selectWeaponCrateOption('extract_module');
  const modHtml = renderToStaticMarkup(createElement(ArmamentSheet, { hud: modSim.getSnapshot() }));
  expect(modHtml).toContain('已焊模块 · 1');
  expect(modHtml).toContain('电弧链闪');

  // 3) LazyPanelErrorBoundary 等待态带有可读提示与返回首页按钮（M-09）
  const neverPanel = createLazyPanel(() => new Promise<never>(() => {}));
  const onHome = vi.fn();
  const boundary = new LazyPanelErrorBoundary({ panel: neverPanel, onHome, panelProps: {} });
  const suspenseEl = boundary.render() as ReactElement<{ fallback: ReactElement }>;
  const fallbackHtml = renderToStaticMarkup(suspenseEl.props.fallback);
  expect(fallbackHtml).toContain('正在加载离线面板');
  expect(fallbackHtml).toContain('返回首页');
  findControl(suspenseEl.props.fallback, 'v2-secondary-btn')!.onClick!({});
  expect(onHome).toHaveBeenCalledOnce();
});
