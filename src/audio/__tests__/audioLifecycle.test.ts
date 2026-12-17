import { VOICE_MAP, VOICE_VARIANT_POOLS } from '../../content/voices';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../AudioEngine';

class FakeGainParam {
  private _value = 1;
  valueWrites: Array<{ v: number; beforeCalls: number }> = [];
  calls: Array<{ method: string; v?: number; t?: number }> = [];
  get value(): number {
    return this._value;
  }
  set value(v: number) {
    this._value = v;
    this.valueWrites.push({ v, beforeCalls: this.calls.length });
  }
  setValueAtTime(v: number, t = 0) {
    this._value = v;
    this.calls.push({ method: 'setValueAtTime', v, t });
  }
  setTargetAtTime(v: number, t = 0) {
    this._value = v;
    this.calls.push({ method: 'setTargetAtTime', v, t });
  }
  linearRampToValueAtTime(v: number, t = 0) {
    this._value = v;
    this.calls.push({ method: 'linearRampToValueAtTime', v, t });
  }
  exponentialRampToValueAtTime(v: number, t = 0) {
    this._value = v;
    this.calls.push({ method: 'exponentialRampToValueAtTime', v, t });
  }
  cancelScheduledValues(t = 0) {
    this.calls.push({ method: 'cancelScheduledValues', t });
  }
  cancelAndHoldAtTime(t = 0) {
    this.calls.push({ method: 'cancelAndHoldAtTime', t });
  }
}

class FakeAudioBufferSourceNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = new FakeGainParam();
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  startedOffset: number | null = null;
  stopped = false;
  disconnected = false;

  stopCalls: Array<number | undefined> = [];
  stoppedImmediately = false;

  connect() {}
  disconnect() {
    this.disconnected = true;
  }
  start(when = 0, offset = 0) {
    this.startedAt = when;
    this.startedOffset = offset;
  }
  stop(when?: number) {
    this.stopped = true;
    this.stopCalls.push(when);
    if (when === undefined) this.stoppedImmediately = true;
  }
}

interface FakeOscillatorNode {
  onended: (() => void) | null;
  type: string;
  frequency: FakeGainParam;
  detune: FakeGainParam;
  stopped: boolean;
  stoppedImmediately: boolean;
  stopCalls: Array<number | undefined>;
  disconnected: boolean;
  connect: () => void;
  disconnect: () => void;
  start: (when?: number) => void;
  stop: (when?: number) => void;
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  static initialState = 'running';
  state: string = FakeAudioContext.initialState;
  sampleRate = 48000;
  currentTime = 0;
  destination = { kind: 'destination' };
  onstatechange: (() => void) | null = null;
  suspendCalled = 0;
  resumeCalled = 0;
  closeCalled = 0;
  failNextResume = false;
  failResumeCount = 0;
  hangResume = false;
  deferredResumeQueue: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
  deferNextResume = false;
  createdBuffers: Array<{ channels: number; length: number; sampleRate: number }> = [];
  sources: FakeAudioBufferSourceNode[] = [];
  oscillators: FakeOscillatorNode[] = [];
  compressorConnections = 0;
  compressorDisconnections = 0;

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createGain() {
    return { gain: new FakeGainParam(), connect() {}, disconnect() {} };
  }
  createOscillator() {
    const osc: FakeOscillatorNode = {
      onended: null,
      type: 'sine',
      frequency: new FakeGainParam(),
      detune: new FakeGainParam(),
      stopped: false,
      stoppedImmediately: false,
      stopCalls: [],
      disconnected: false,
      connect() {},
      disconnect() {
        this.disconnected = true;
      },
      start() {},
      stop(when?: number) {
        this.stopped = true;
        this.stopCalls.push(when);
        if (when === undefined) this.stoppedImmediately = true;
      },
    };
    this.oscillators.push(osc);
    return osc;
  }
  createBiquadFilter() {
    return {
      type: 'lowpass',
      frequency: new FakeGainParam(),
      Q: new FakeGainParam(),
      gain: new FakeGainParam(),
      connect() {},
      disconnect() {},
    };
  }
  createDynamicsCompressor() {
    const ctx = this;
    return {
      threshold: new FakeGainParam(),
      knee: new FakeGainParam(),
      ratio: new FakeGainParam(),
      attack: new FakeGainParam(),
      release: new FakeGainParam(),
      connect(target?: unknown) {
        if (target === ctx.destination) ctx.compressorConnections += 1;
      },
      disconnect(target?: unknown) {
        if (target === undefined || target === ctx.destination) ctx.compressorDisconnections += 1;
      },
    };
  }
  createBuffer(ch: number, len: number, sr: number) {
    this.createdBuffers.push({ channels: ch, length: len, sampleRate: sr });
    return { duration: len / sr, length: len, sampleRate: sr, numberOfChannels: ch } as unknown as AudioBuffer;
  }
  createBufferSource() {
    const src = new FakeAudioBufferSourceNode();
    this.sources.push(src);
    return src;
  }
  async decodeAudioData() {
    return { duration: 40.0 } as unknown as AudioBuffer;
  }
  suspend() {
    this.suspendCalled += 1;
    this.state = 'suspended';
    return Promise.resolve();
  }
  resume() {
    this.resumeCalled += 1;
    if (this.deferNextResume) {
      this.deferNextResume = false;
      return new Promise<void>((resolve, reject) => {
        this.deferredResumeQueue.push({
          resolve: () => {
            this.state = 'running';
            resolve();
          },
          reject,
        });
      });
    }
    if (this.hangResume) {
      return new Promise<void>(() => {});
    }
    if (this.failResumeCount > 0) {
      this.failResumeCount -= 1;
      return Promise.reject(new Error('NotAllowedError'));
    }
    if (this.failNextResume) {
      this.failNextResume = false;
      return Promise.reject(new Error('NotAllowedError'));
    }
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.closeCalled += 1;
    this.state = 'closed';
    return Promise.resolve();
  }
}

describe('iOS Safari / PWA 后台切换与 WebKit interrupted 音频恢复回归测试', () => {
  const listeners = new Map<string, Set<EventListener>>();
  let hidden = false;
  let nowMs = 1000;

  beforeEach(() => {
    FakeAudioContext.instances = [];
    listeners.clear();
    hidden = false;
    nowMs = 1000;

    const add = (ev: string, fn: EventListener) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev)!.add(fn);
    };
    const remove = (ev: string, fn: EventListener) => {
      listeners.get(ev)?.delete(fn);
    };

    vi.stubGlobal('performance', { now: () => nowMs });
    vi.stubGlobal('document', {
      get hidden() {
        return hidden;
      },
      addEventListener: add,
      removeEventListener: remove,
    });
    vi.stubGlobal('window', {
      AudioContext: FakeAudioContext,
      addEventListener: add,
      removeEventListener: remove,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url?: unknown) => {
        const key = typeof url === 'string' ? (url.match(/\/audio\/([^.?]+)\.m4a/)?.[1] ?? '') : '';
        const buf = new TextEncoder().encode(key).buffer;
        return {
          ok: true,
          arrayBuffer: async () => buf,
        };
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const emit = (ev: string) => {
    listeners.get(ev)?.forEach((fn) => fn(new Event(ev)));
  };

  const flushPromises = async () => {
    await new Promise((r) => setTimeout(r, 15));
  };

  const mixSettings = { bgmVolume: 0.8, sfxVolume: 0.9, voiceVolume: 0.85, hapticsEnabled: false, ecoMode: false };

  it('首触只取七项，进战再取本幕音效，预热 Boss 幂等且切幕回收', async () => {
    const audio = new AudioEngine(mixSettings);
    audio.unlock();
    await flushPromises();
    expect(audio.getCachedBufferKeys().slice().sort()).toEqual([
      'bgm_map', 'sfx_ui_switch', 'sfx_ui_deploy', 'sfx_paper_rip', 'sfx_shot_rivet', 'sfx_shot_pulse', 'sfx_shot_arc',
    ].sort());
    audio.setActAudioScope('act2');
    audio.setIntensity('overclock');
    await flushPromises();
    expect(audio.getCachedBufferKeys()).toEqual(expect.arrayContaining(['bgm_dam_run', 'sfx_arc_zap', 'sfx_hit_crit']));
    const bossKeys = ['bgm_dam_boss', 'sfx_boss_entry', 'sfx_boss_phase', 'sfx_rail_charge', 'sfx_rail_fire', 'sfx_liberation'];
    for (const k of bossKeys) expect(audio.getCachedBufferKeys()).not.toContain(k);
    const count = vi.mocked(fetch).mock.calls.length;
    audio.preloadBossAssets();
    audio.preloadBossAssets();
    audio.setIntensity('boss2');
    await flushPromises();
    expect(fetch).toHaveBeenCalledTimes(count + 6);
    expect(audio.getCachedBufferKeys()).toEqual(expect.arrayContaining(bossKeys));
    audio.setActAudioScope('act3');
    await flushPromises();
    expect(audio.getCachedBufferKeys()).not.toContain('bgm_dam_boss');
    expect(audio.getCachedBufferKeys()).toContain('bgm_omni_boss');
    audio.dispose();
  });

  it('人声只压低普通枪声与受击，破甲抽拍、静默和语音包络独立', async () => {
    const audio = new AudioEngine(mixSettings);
    audio.unlock();
    audio.setIntensity('run');
    audio.triggerVoice('eng_start');
    await flushPromises();
    const ctx = FakeAudioContext.instances[0]!;
    const gains = vi.spyOn(ctx, 'createGain');
    for (const [key, priority, expected] of [
      ['sfx_shot_pulse', false, 0.55], ['sfx_hit_ceramic', false, 0.55], ['sfx_hit_ceramic', true, 1],
      ['sfx_hit_crit', false, 1], ['sfx_hit_shield', false, 1], ['sfx_ui_deploy', false, 1],
    ] as const) {
      audio['playBufferSfx'](key, { priority, gain: 1 });
      expect(gains.mock.results.at(-1)!.value.gain.value).toBe(expected);
    }
    audio.setDramaticSilence(true);
    audio.consumeEvents([{ type: 'boss_shield_broken', x: 0, z: 0 }]);
    expect(audio['dramaticGain']!.gain.value).toBe(0.025);
    expect(audio['duckGain']!.gain.value).toBe(0.42);
    const beat = audio['beatGain']!.gain as unknown as FakeGainParam;
    expect(beat.calls).toContainEqual({ method: 'linearRampToValueAtTime', v: 0.16, t: ctx.currentTime + 0.018 });
    expect(beat.calls.at(-1)).toEqual({ method: 'linearRampToValueAtTime', v: 1, t: ctx.currentTime + 0.22 });
    audio.setDramaticSilence(false);
    expect(audio['dramaticGain']!.gain.value).toBe(1);
    audio.dispose();
  });

  it.each([5900, 6100])('首个金门提示等开场句完播，等待 %d ms 后按时效处理', async wait => {
    const audio = new AudioEngine(mixSettings);
    audio.unlock();
    audio.triggerVoice('eng_start');
    await flushPromises();
    const source = audio['activeVoiceSource']!;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(10000);
    try {
      expect(audio.triggerVoice('combat_golden_overclock', true)).toBe(true);
      expect(audio['activeVoiceSource']).toBe(source);
      clock.mockReturnValue(10000 + wait);
      source.onended!(new Event('ended'));
      expect(audio.getDebugState().activeVoiceLineId).toBe(wait < 6000 ? 'combat_golden_overclock' : null);
    } finally {
      clock.mockRestore();
      audio.dispose();
    }
  });

  it('金门、倍增门和遗物通过高优先级音效播放三音上行，普通门、静音和后台不合成', async () => {
    const settings = { bgmVolume: 0, sfxVolume: 0.9, voiceVolume: 0, hapticsEnabled: false, ecoMode: false };
    const audio = new AudioEngine(settings);
    audio.unlock();
    await flushPromises();
    const ctx = FakeAudioContext.instances[0]!;
    const tones = vi.spyOn(ctx, 'createOscillator');
    const connect = vi.fn();
    const makeGain = ctx.createGain.bind(ctx);
    vi.spyOn(ctx, 'createGain').mockImplementation(() => ({ ...makeGain(), connect }));
    const gate = { type: 'gate_entered', positive: true, x: 0, z: 1, label: '+3' } as const;
    const gold = { ...gate, overclocked: true, gateKind: 'gold' } as const;
    const relic = { type: 'relic_granted', x: 1, z: 2, name: '扳手', relicId: 'wrench_14', level: 1, shortEffect: '翻门' } as const;
    audio.consumeEvents([gate]);
    expect(tones).not.toHaveBeenCalled();
    audio['activeSfxCount'] = 14;
    for (const event of [gold, { ...gate, gateKind: 'mul' } as const, relic]) {
      ctx.currentTime += 1;
      audio.consumeEvents([event, event]);
      expect(tones).toHaveBeenCalledTimes(3);
      const notes = tones.mock.results.map(result => result.value.frequency.calls[0]);
      expect(notes[0].v).toBeLessThan(notes[1].v);
      expect(notes[1].v).toBeLessThan(notes[2].v);
      expect(notes[0].t).toBeLessThan(notes[1].t);
      expect(notes[1].t).toBeLessThan(notes[2].t);
      expect(connect).toHaveBeenCalledWith(audio['sfxBus']);
      expect(audio['activeSfxCount']).toBe(15);
      tones.mock.results[2]!.value.onended();
      expect(audio['activeSfxCount']).toBe(14);
      tones.mockClear();
      connect.mockClear();
    }
    ctx.currentTime += 1;
    ctx.state = 'interrupted';
    audio.consumeEvents([gold]);
    ctx.state = 'running';
    audio.updateSettings({ ...settings, sfxVolume: 0 });
    audio.consumeEvents([relic]);
    audio.updateSettings(settings);
    hidden = true;
    emit('visibilitychange');
    audio.consumeEvents([gold]);
    expect(tones).not.toHaveBeenCalled();
    audio.dispose();
  });

  it('手台九句按点击加载，连续换句停止旧源，未决解码和手台都不能抢占剧情', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    await flushPromises();
    const requests = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(([url]) => String(url))
        .filter((url) => url.includes('voice_'));
    expect(requests()).toEqual([]);
    const ids = ['eng', 'cou', 'ele'].flatMap((code) => [1, 2, 3].map((i) => 'lobby_' + code + '_' + i));
    const ctx = FakeAudioContext.instances[0]!;
    for (const id of ids) {
      const prev = ctx.sources.find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
      audio.playLobbyVoice(id);
      if (prev) expect(prev.stopped).toBe(true);
      await flushPromises();
      expect(audio.getDebugState()).toMatchObject({ activeVoiceLineId: id, voiceState: 'playing' });
      expect(requests().at(-1)).toContain('voice_' + id + '.m4a');
    }
    expect(requests()).toHaveLength(9);
    audio.playLobbyVoice(ids[0]!);
    audio.playLobbyVoice(ids[1]!);
    await flushPromises();
    expect(audio.getDebugState().activeVoiceLineId).toBe(ids[1]);
    expect(ctx.sources.filter((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1)).toHaveLength(1);
    audio.triggerVoice('omni99_epilogue');
    audio.playLobbyVoice(ids[2]!);
    expect(audio.getDebugState().activeVoiceLineId).toBe('omni99_epilogue');
    audio.dispose();
  });

  it('七类事件首次原声，随后逐句轮换，共用基础冷却并同步实际角色和字幕', async () => {
    const subtitle = vi.fn();
    const audio = new AudioEngine(
      { bgmVolume: 0.8, sfxVolume: 0.9, voiceVolume: 0.85, hapticsEnabled: true, ecoMode: false },
      subtitle,
    );
    const clock = vi.spyOn(Date, 'now');
    let wall = 100000;
    clock.mockImplementation(() => wall);
    try {
      audio.unlock();
      await flushPromises();
      expect(Object.keys(VOICE_VARIANT_POOLS)).toHaveLength(7);
      for (const [base, ids] of Object.entries(VOICE_VARIANT_POOLS)) {
        expect(ids[0]).toBe(base);
        expect(new Set(ids).size).toBe(ids.length);
        const event = { type: 'voice', lineId: base } as const;
        for (const id of [...ids, base]) {
          audio.consumeEvents([event]);
          expect(audio.getDebugState().activeVoiceLineId).toBe(id);
          const { speaker, speakerName, text } = VOICE_MAP[id]!;
          expect(subtitle).toHaveBeenLastCalledWith(expect.objectContaining({ id, speaker, speakerName, text }));
          await flushPromises();
          const src = [...FakeAudioContext.instances[0]!.sources]
            .reverse()
            .find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1)!;
          src.onended?.();
          wall += VOICE_MAP[base]!.cooldownSec * 1000 - 1;
          audio.consumeEvents([event]);
          expect(audio.getDebugState().activeVoiceLineId).toBeNull();
          wall++;
        }
      }
    } finally {
      clock.mockRestore();
      audio.dispose();
    }
  });

  it('首页冷启动首次触屏手势（ctx 为空）立刻初始化 AudioContext 并淡入播放 bgm_map', async () => {
    let unlockedNotified = false;
    const audio = new AudioEngine(
      {
        bgmVolume: 0.75,
        sfxVolume: 0.75,
        voiceVolume: 0.75,
        hapticsEnabled: true,
        ecoMode: false,
      },
      undefined,
      (u) => {
        unlockedNotified = u;
      },
    );
    expect(audio.getDebugState().contextState).toBe('uninitialized');
    expect(audio.isUnlocked()).toBe(false);

    // 模拟用户在首页点击任意按钮或轻触屏幕
    emit('pointerdown');
    await flushPromises();

    expect(FakeAudioContext.instances.length).toBe(1);
    expect(audio.isUnlocked()).toBe(true);
    expect(unlockedNotified).toBe(true);
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_map');
    audio.dispose();
  });

  it('切后台绝不手调 ctx.suspend()，回前台自动从记录偏移续播 BGM', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    audio.setIntensity('run');
    await flushPromises();

    const ctx = FakeAudioContext.instances[0]!;
    const bgmSources1 = ctx.sources.filter((s) => s.loop);
    expect(bgmSources1.length).toBeGreaterThanOrEqual(1);
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_run');

    // 播放 6.5 秒后切到后台
    ctx.currentTime = 6.5;
    hidden = true;
    emit('visibilitychange');

    // 关键铁律：绝不主动 suspend AudioContext，同时停掉旧循环源防止僵尸源
    expect(ctx.suspendCalled).toBe(0);
    expect(bgmSources1[bgmSources1.length - 1]!.stopped).toBe(true);
    expect(audio.getDebugState().activeBgmKey).toBeNull();

    // 切回前台（模拟 Safari 同时派发 visibilitychange + pageshow）
    hidden = false;
    emit('visibilitychange');
    emit('pageshow');
    await flushPromises();

    expect(audio.getDebugState().activeBgmKey).toBe('bgm_run');
    const bgmSources2 = ctx.sources.filter((s) => s.loop);
    expect(bgmSources2.length).toBeGreaterThan(bgmSources1.length);
    const restarted = bgmSources2[bgmSources2.length - 1]!;
    expect(restarted.startedOffset ?? 0).toBeGreaterThan(5.0);

    audio.dispose();
  });

  it('WebKit 触发 interrupted 且后台自动 resume 被拒时，首次触屏手势立即恢复 BGM', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    audio.setIntensity('boss2');
    await flushPromises();

    const ctx = FakeAudioContext.instances[0]!;
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_boss');

    // 模拟 iOS 来电/锁屏切后台进入非标准 interrupted 状态，且切回前台首次无手势 resume 失败
    hidden = true;
    emit('pagehide');
    ctx.state = 'interrupted';
    ctx.onstatechange?.();
    ctx.failNextResume = true;

    hidden = false;
    emit('visibilitychange');
    await flushPromises();
    expect(audio.getDebugState().pendingResume).toBe(true);
    expect(audio.getDebugState().activeBgmKey).toBeNull();

    // 用户回到游戏轻触屏幕任意位置（全局 pointerdown）-> 立刻解锁并续播 Boss BGM！
    emit('pointerdown');
    await flushPromises();
    expect(ctx.state).toBe('running');
    expect(audio.getDebugState().pendingResume).toBe(false);
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_boss');

    audio.dispose();
  });

  it('检测到 CoreAudio 时钟卡死（running 但 currentTime 停走）时，下次手势重建上下文并离线续播 BGM', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    audio.setIntensity('run');
    await flushPromises();

    expect(FakeAudioContext.instances.length).toBe(1);
    const oldCtx = FakeAudioContext.instances[0]!;

    // 经过 900ms 真实时间，但 WebKit CoreAudio 的 currentTime 纹丝不动（卡死！）
    nowMs += 900;
    oldCtx.currentTime = 0;

    emit('pointerdown');
    await flushPromises();

    expect(FakeAudioContext.instances.length).toBe(2);
    expect(oldCtx.closeCalled).toBe(1);
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_run');

    audio.dispose();
  });

  it('G6 剧情语音排队回归：老周开场、阿驰求援与 94.2% 遗言依次完整播完不被压掉或截断', async () => {
    const subtitles: string[] = [];
    const audio = new AudioEngine(
      {
        bgmVolume: 0.8,
        sfxVolume: 0.9,
        voiceVolume: 0.85,
        hapticsEnabled: true,
        ecoMode: false,
      },
      (sub) => {
        if (sub) subtitles.push(sub.id);
      },
    );
    audio.unlock();
    await flushPromises();

    // 同时/紧邻触发高优剧情链：ROUTE-01 开场广播 + 阿驰求援 + Boss 94.2% 遗言 + 阿驰归队
    audio.triggerVoice('eng_start');
    await flushPromises();
    audio.triggerVoice('route01_intro');
    audio.triggerVoice('courier_sos');
    audio.triggerVoice('route01_boss_defeat');
    audio.triggerVoice('squad_victory');
    await flushPromises();

    // 模拟每条语音自然播完触发 onended，验证全部 5 条关键剧情按顺序 100% 依次完整获播
    const ctx = FakeAudioContext.instances[0]!;
    for (let step = 0; step < 5; step += 1) {
      const voiceSrc = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped);
      if (voiceSrc && typeof voiceSrc.onended === 'function') {
        voiceSrc.onended();
      }
      await flushPromises();
    }

    expect(audio.getPlayedVoiceLog()).toEqual([
      'eng_start',
      'route01_intro',
      'courier_sos',
      'route01_boss_defeat',
      'squad_victory',
    ]);
    expect(subtitles).toEqual([
      'eng_start',
      'route01_intro',
      'courier_sos',
      'route01_boss_defeat',
      'squad_victory',
    ]);

    audio.dispose();
  });

  it('P1-11a 首次解锁异步 resume 未完成前触发开场语音，resume 完成后自动起播真实声源不丢播', async () => {
    let resolveResume!: () => void;
    class DeferredResumeContext extends FakeAudioContext {
      constructor() {
        super();
        this.state = 'suspended';
      }
      override resume() {
        this.resumeCalled += 1;
        return new Promise<void>((res) => {
          resolveResume = () => {
            this.state = 'running';
            res();
          };
        });
      }
    }
    vi.stubGlobal('window', {
      AudioContext: DeferredResumeContext,
      addEventListener: (ev: string, fn: EventListener) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: EventListener) => {
        listeners.get(ev)?.delete(fn);
      },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });

    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    // 此时 ctx 仍为 suspended，立刻触发开场语音
    audio.triggerVoice('eng_start');
    await flushPromises();
    const ctx = FakeAudioContext.instances[0]!;
    expect(audio.getDebugState().voiceState).toBe('waiting_resume');
    expect(ctx.sources.filter((s) => !s.loop && s.startedAt !== null && (s.buffer?.duration ?? 0) > 1)).toHaveLength(0);

    // 异步 resume 完成 -> 自动接续起播 eng_start 真实音频源！
    resolveResume();
    await flushPromises();
    const voiceSources = ctx.sources.filter((s) => !s.loop && s.startedAt !== null && (s.buffer?.duration ?? 0) > 1);
    expect(voiceSources.length).toBeGreaterThanOrEqual(1);
    expect(audio.getDebugState().voiceState).toBe('playing');
    audio.dispose();
  });

  it('P1-11b 关键剧情语音播出一秒后切后台再返回前台，从断点续播且不提前跳到下一条剧情', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    await flushPromises();

    audio.triggerVoice('eng_start');
    audio.triggerVoice('courier_sos');
    await flushPromises();
    const ctx = FakeAudioContext.instances[0]!;
    const firstVoice = [...ctx.sources].reverse().find((s) => !s.loop && (s.buffer?.duration ?? 0) > 1)!;
    expect(firstVoice).toBeDefined();

    // 播放 1.2 秒后切后台
    ctx.currentTime = 1.2;
    hidden = true;
    emit('visibilitychange');
    expect(firstVoice.stopped).toBe(true);
    expect(audio.getDebugState().voiceState).toBe('paused_bg');
    expect(audio.getDebugState().pendingVoiceLineId).toBe('eng_start');

    // 返回前台 -> 续播 eng_start（offset >= 1.0），不跳过到 courier_sos
    hidden = false;
    emit('visibilitychange');
    await flushPromises();
    const resumedVoice = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1)!;
    expect(resumedVoice).toBeDefined();
    expect(resumedVoice.startedOffset ?? 0).toBeGreaterThanOrEqual(1.0);
    expect(audio.getDebugState().activeVoiceLineId).toBe('eng_start');

    // 自然播完后才进入排队中的 courier_sos
    resumedVoice.onended?.();
    await flushPromises();
    expect(audio.getDebugState().activeVoiceLineId).toBe('courier_sos');
    audio.dispose();
  });

  it('P1-11c 延迟解码完成后若语音已结束或被重置，绝不产生晚到错播，且 resetVoices 清理日志防无界增长', async () => {
    let resolveDecode!: (buf: AudioBuffer) => void;
    class SlowDecodeContext extends FakeAudioContext {
      override decodeAudioData() {
        return new Promise<AudioBuffer>((res) => {
          resolveDecode = res;
        });
      }
    }
    vi.stubGlobal('window', {
      AudioContext: SlowDecodeContext,
      addEventListener: (ev: string, fn: EventListener) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: EventListener) => {
        listeners.get(ev)?.delete(fn);
      },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });

    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    audio.triggerVoice('eng_start');
    await flushPromises();
    const ctx = FakeAudioContext.instances[0]!;
    const beforeSources = ctx.sources.length;

    // 语音尚未解码完即触发重开 resetVoices()
    audio.resetVoices();
    expect(audio.getPlayedVoiceLog()).toHaveLength(0);
    expect(audio.getCompletedVoiceLog()).toHaveLength(0);

    // 迟到的解码完成 -> 因 token 失效绝不可创建晚到声源！
    resolveDecode({ duration: 7.0 } as unknown as AudioBuffer);
    await flushPromises();
    expect(ctx.sources.length).toBe(beforeSources);

    // 连续 10 次重开 + 播放语音，日志长度始终归零重计绝不累加至 10
    for (let i = 0; i < 10; i += 1) {
      audio.resetVoices();
      audio.triggerVoice('eng_start');
    }
    expect(audio.getPlayedVoiceLog().length).toBe(1);
    audio.dispose();
  });

  it('P1-11d 音频时钟停滞触发上下文重建：保留剧情语音断点续播、排空旧上下文 SFX 计数不阻断新音效', async () => {
    let fakePerfNow = 1000;
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakePerfNow);
    try {
      const audio = new AudioEngine({
        bgmVolume: 0.8,
        sfxVolume: 0.9,
        voiceVolume: 0.85,
        hapticsEnabled: true,
        ecoMode: false,
      });
      audio.unlock();
      audio.setIntensity('run');
      await flushPromises();

      // 1) 播放 eng_start 并排队 courier_sos，同时在旧上下文塞满 18 个未触发 onended 的 SFX 节点
      audio.triggerVoice('eng_start');
      audio.triggerVoice('courier_sos');
      await flushPromises();
      const ctx1 = FakeAudioContext.instances[0]!;
      ctx1.currentTime = 1.25;
      // 先在时钟正常推进时建立基准采样点（此时不触发重建）
      fakePerfNow += 600;
      audio.unlock();
      expect(FakeAudioContext.instances.length).toBe(1);
      for (let i = 0; i < 18; i += 1) {
        audio.playUiClick(false);
      }
      const normalNodes = audio.getDebugState().activeAudioNodes;
      // 普通音效只占 14 路。用四个高优先级音效填满保留的声道，再验证重建。
      audio.consumeEvents([
        { type: 'hit_enemy', x: 0, z: -1, damage: 2, crit: true },
        { type: 'boss_shield_broken', x: 0, z: -1 },
        { type: 'squad_damaged', x: 0, z: 1, lost: 6, shielded: false },
      ]);
      expect(audio.getDebugState().activeAudioNodes).toBe(normalNodes + 4);
      expect(audio.getDebugState().activeAudioNodes).toBeGreaterThanOrEqual(19);

      // 2) 墙钟继续推进 900ms 而 ctx1.currentTime 停滞在 1.25s -> 触控 unlock() 触发上下文重建！
      fakePerfNow += 900;
      audio.unlock();
      await flushPromises();

      expect(FakeAudioContext.instances.length).toBe(2);
      const ctx2 = FakeAudioContext.instances[1]!;
      expect(ctx1.state).toBe('closed');
      expect(ctx2.state).toBe('running');

      // 新上下文应自动恢复 eng_start（断点 >= 1.0s），且旧 SFX 计数已清零，新 UI 点击可正常发声！
      const resumed = [...ctx2.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
      expect(resumed).toBeDefined();
      expect(resumed!.startedOffset ?? 0).toBeGreaterThanOrEqual(1.0);
      expect(audio.getDebugState().activeVoiceLineId).toBe('eng_start');
      expect(audio.getDebugState().activeAudioNodes).toBeLessThanOrEqual(4);

      const sfxBefore = ctx2.sources.length;
      audio.playUiClick(true);
      expect(ctx2.sources.length).toBeGreaterThan(sfxBefore);

      // eng_start 播完后继续进入排队中的 courier_sos
      resumed!.onended?.();
      await flushPromises();
      expect(audio.getDebugState().activeVoiceLineId).toBe('courier_sos');
      audio.dispose();
    } finally {
      perfSpy.mockRestore();
    }
  });

  it('P1-17 语音播放期间普通触控调用 unlock() 绝不提前解除 BGM 0.42 Ducking', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    await flushPromises();

    audio.triggerVoice('eng_start');
    await flushPromises();
    const ctx = FakeAudioContext.instances[0]!;
    ctx.currentTime = 0.25;

    const duckGain = (audio as unknown as { duckGain: { gain: FakeGainParam } }).duckGain.gain;
    expect(duckGain.calls.some((c) => c.method === 'setTargetAtTime' && c.v === 0.42)).toBe(true);
    const callCountBefore = duckGain.calls.length;

    // 模拟玩家在语音播到 0.25s 时正常触摸屏幕划动触发 unlock()：不得再次调用 cancelScheduledValues 或把 Ducking 抬回 1.0！
    audio.unlock();
    expect(duckGain.calls.slice(callCountBefore)).toHaveLength(0);
    audio.dispose();
  });

  it('P1-11e 语音临近播完（6.60s/7.01s）停钟 900ms 与长时间停钟（1.25s 停 8s）均保留原剧情续播不跳走', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    const flushMicro = async () => {
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    };
    let fakePerfNow = 1000;
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakePerfNow);
    const origDecode = FakeAudioContext.prototype.decodeAudioData;
    FakeAudioContext.prototype.decodeAudioData = async function () {
      return { duration: 7.01, sampleRate: 48000, length: 336480, numberOfChannels: 1 } as AudioBuffer;
    };
    try {
      // 场景 1：播到 6.60s 后时钟停滞 900ms（越过 7.35s 墙钟看门狗）-> 仍保留 eng_start 断点并完成续播后再进 courier_sos
      const audio1 = new AudioEngine({ bgmVolume: 0.8, sfxVolume: 0.9, voiceVolume: 0.85, hapticsEnabled: true, ecoMode: false });
      audio1.unlock();
      await flushMicro();
      audio1.triggerVoice('eng_start');
      audio1.triggerVoice('courier_sos');
      await flushMicro();

      const ctx1 = FakeAudioContext.instances[0]!;
      ctx1.currentTime = 6.6;
      fakePerfNow += 6600;
      await vi.advanceTimersByTimeAsync(6600);
      // 音频时钟卡死在 6.60s，墙钟继续走 900ms（此时原始 7.35s 定时器会到期！）
      fakePerfNow += 900;
      await vi.advanceTimersByTimeAsync(900);

      // 看门狗不得跳过 eng_start 切到 courier_sos！
      expect(audio1.getDebugState().activeVoiceLineId).toBe('eng_start');
      expect(audio1.getDebugState().pendingVoiceLineId).toBe('eng_start');

      // 玩家触控触发重建上下文 -> 从 ~6.60s 无缝续播 eng_start
      audio1.unlock();
      await flushMicro();
      expect(FakeAudioContext.instances.length).toBe(2);
      const ctx2 = FakeAudioContext.instances[1]!;
      const resumed1 = [...ctx2.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 6);
      expect(resumed1).toBeDefined();
      expect(resumed1!.startedOffset ?? 0).toBeGreaterThanOrEqual(6.5);
      expect(audio1.getDebugState().activeVoiceLineId).toBe('eng_start');

      resumed1!.onended?.();
      await flushMicro();
      expect(audio1.getCompletedVoiceLog().map((x) => x.id)).toContain('eng_start');
      expect(audio1.getDebugState().activeVoiceLineId).toBe('courier_sos');
      audio1.dispose();

      // 场景 2：播到 1.25s 后时钟停滞 8000ms（远超整段 7.35s 定时器）-> 仍保留 eng_start @ 1.25s
      FakeAudioContext.instances = [];
      const audio2 = new AudioEngine({ bgmVolume: 0.8, sfxVolume: 0.9, voiceVolume: 0.85, hapticsEnabled: true, ecoMode: false });
      audio2.unlock();
      await flushMicro();
      audio2.triggerVoice('eng_start');
      audio2.triggerVoice('courier_sos');
      await flushMicro();

      const ctx3 = FakeAudioContext.instances[0]!;
      ctx3.currentTime = 1.25;
      fakePerfNow += 1250;
      await vi.advanceTimersByTimeAsync(1250);
      fakePerfNow += 8000;
      await vi.advanceTimersByTimeAsync(8000);

      expect(audio2.getDebugState().activeVoiceLineId).toBe('eng_start');
      audio2.unlock();
      await flushMicro();
      const ctx4 = FakeAudioContext.instances[1]!;
      const resumed2 = [...ctx4.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 6);
      expect(resumed2).toBeDefined();
      expect(resumed2!.startedOffset ?? 0).toBeCloseTo(1.25, 1);
      resumed2!.onended?.();
      await flushMicro();
      expect(audio2.getDebugState().activeVoiceLineId).toBe('courier_sos');
      audio2.dispose();
    } finally {
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      perfSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('P1-17b 切后台恢复后最后一条语音播完 Duck 必回升至 1.0，且连续剧情对白之间不出现音量突升', async () => {
    const origDecode = FakeAudioContext.prototype.decodeAudioData;
    FakeAudioContext.prototype.decodeAudioData = async function () {
      return { duration: 5.95, sampleRate: 48000, length: 285600, numberOfChannels: 1 } as AudioBuffer;
    };
    try {
      // 1) 单句切后台恢复 -> 播完后 Duck 最终有效目标值必须回到 1.0
      const audio = new AudioEngine({ bgmVolume: 0.8, sfxVolume: 0.9, voiceVolume: 0.85, hapticsEnabled: true, ecoMode: false });
      audio.unlock();
      await flushPromises();

      audio.triggerVoice('squad_victory');
      await flushPromises();
      const ctx = FakeAudioContext.instances[0]!;
      ctx.currentTime = 1.25;

      // 切后台 -> 回前台（同步 + 异步 resume().then 均完成）
      hidden = true;
      emit('visibilitychange');
      hidden = false;
      emit('visibilitychange');
      await flushPromises();

      const resumed = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 5);
      expect(resumed).toBeDefined();
      ctx.currentTime = 6.0;
      resumed!.onended?.();
      await flushPromises();

      const duckGain = (audio as unknown as { duckGain: { gain: FakeGainParam } }).duckGain.gain;
      const lastTarget = [...duckGain.calls].reverse().find((c) => c.method === 'setTargetAtTime');
      expect(audio.getDebugState().voiceState).toBe('idle');
      expect(lastTarget?.v).toBe(1.0);
      audio.dispose();

      // 2) 连续两句（route01_boss_defeat -> squad_victory）：句间无 1.0 突升，第二句结束后回升 1.0
      FakeAudioContext.instances = [];
      const audio2 = new AudioEngine({ bgmVolume: 0.8, sfxVolume: 0.9, voiceVolume: 0.85, hapticsEnabled: true, ecoMode: false });
      audio2.unlock();
      await flushPromises();
      audio2.triggerVoice('route01_boss_defeat');
      audio2.triggerVoice('squad_victory');
      await flushPromises();

      const ctxB = FakeAudioContext.instances[0]!;
      const duckGainB = (audio2 as unknown as { duckGain: { gain: FakeGainParam } }).duckGain.gain;
      const firstSrc = [...ctxB.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 5)!;
      const idxBeforeHandoff = duckGainB.calls.length;
      firstSrc.onended?.();
      await flushPromises();
      const handoffTargets = duckGainB.calls.slice(idxBeforeHandoff).filter((c) => c.method === 'setTargetAtTime');
      expect(handoffTargets.some((c) => c.v === 1.0)).toBe(false);
      expect(audio2.getDebugState().activeVoiceLineId).toBe('squad_victory');

      const secondSrc = [...ctxB.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 5)!;
      secondSrc.onended?.();
      await flushPromises();
      const finalTarget = [...duckGainB.calls].reverse().find((c) => c.method === 'setTargetAtTime');
      expect(audio2.getDebugState().voiceState).toBe('idle');
      expect(finalTarget?.v).toBe(1.0);
      audio2.dispose();
    } finally {
      FakeAudioContext.prototype.decodeAudioData = origDecode;
    }
  });

  it('P1-11f 剧情末尾剩余 50/100/110/150ms 停钟不截断、不伪造完播日志，重建上下文后真实播完再推进队列', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    const flushMicro = async () => {
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    };
    let fakePerfNow = 1000;
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakePerfNow);
    const origDecode = FakeAudioContext.prototype.decodeAudioData;

    const cases = [
      { first: 'eng_start', next: 'courier_sos', dur: 7.01, remainSec: 0.05 },
      { first: 'eng_start', next: 'courier_sos', dur: 7.01, remainSec: 0.1 },
      { first: 'courier_sos', next: 'route01_intro', dur: 5.73, remainSec: 0.11 },
      { first: 'route01_boss_defeat', next: 'squad_victory', dur: 8.42, remainSec: 0.11 },
      { first: 'eng_start', next: 'courier_sos', dur: 7.01, remainSec: 0.15 },
    ];

    try {
      for (const tc of cases) {
        FakeAudioContext.instances = [];
        FakeAudioContext.prototype.decodeAudioData = async function () {
          return {
            duration: tc.dur,
            sampleRate: 48000,
            length: Math.round(tc.dur * 48000),
            numberOfChannels: 1,
          } as AudioBuffer;
        };

        const audio = new AudioEngine({
          bgmVolume: 0.8,
          sfxVolume: 0.9,
          voiceVolume: 0.85,
          hapticsEnabled: true,
          ecoMode: false,
        });
        audio.unlock();
        await flushMicro();

        audio.triggerVoice(tc.first);
        audio.triggerVoice(tc.next);
        await flushMicro();

        const ctx1 = FakeAudioContext.instances[0]!;
        const stallAt = Number((tc.dur - tc.remainSec).toFixed(3));
        ctx1.currentTime = stallAt;
        fakePerfNow += Math.round(stallAt * 1000);
        await vi.advanceTimersByTimeAsync(Math.round(stallAt * 1000));

        // 音频时钟卡死在距末尾仅 remainSec 处，墙钟继续走过看门狗触发点（+550ms > 340ms + remainSec）
        fakePerfNow += 550;
        await vi.advanceTimersByTimeAsync(550);

        // 绝不提前截断跳到下一句，更绝不伪造 completedVoiceLog！
        expect(audio.getDebugState().activeVoiceLineId, `${tc.first} 剩 ${tc.remainSec}s 停钟不得跳走`).toBe(tc.first);
        expect(audio.getCompletedVoiceLog(), `${tc.first} 剩 ${tc.remainSec}s 停钟不得伪写完播日志`).toHaveLength(0);

        // 玩家触控恢复 -> 重建上下文并从尾音断点精确续播，真实 onended 后才记入 completedVoiceLog 并切下一句
        audio.unlock();
        await flushMicro();
        expect(FakeAudioContext.instances.length).toBe(2);
        const ctx2 = FakeAudioContext.instances[1]!;
        const resumed = [...ctx2.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 4);
        expect(resumed).toBeDefined();
        expect(resumed!.startedOffset ?? 0).toBeGreaterThanOrEqual(stallAt - 0.05);
        expect(audio.getDebugState().activeVoiceLineId).toBe(tc.first);

        resumed!.onended?.();
        await flushMicro();
        expect(audio.getCompletedVoiceLog().map((x) => x.id)).toContain(tc.first);
        expect(audio.getDebugState().activeVoiceLineId).toBe(tc.next);
        audio.dispose();
      }
    } finally {
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      perfSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('G8 按幕懒加载与切幕缓存淘汰：Act 1 零加载二三幕配乐，切幕释放旧幕缓存并切换新幕配乐', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        requestedUrls.push(String(url));
        return {
          ok: true,
          arrayBuffer: async () => new ArrayBuffer(16),
        };
      }),
    );

    const audio = new AudioEngine({
      bgmVolume: 0.8,
      sfxVolume: 0.9,
      voiceVolume: 0.85,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    audio.setIntensity('run');
    await flushPromises();

    // Act 1 绝不预请求 Act 2 / Act 3 的 BGM 或专属 SFX
    expect(requestedUrls.some((u) => u.includes('bgm_dam_') || u.includes('bgm_sanctuary_') || u.includes('bgm_omni_'))).toBe(false);
    expect(requestedUrls.some((u) => u.includes('sfx_plaque_smash') || u.includes('sfx_pylon_emp'))).toBe(false);
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_run');

    // 切入第 2 幕：淘汰 Act 1 BGM 缓存，切至大坝配乐 bgm_dam_run
    audio.setActAudioScope('act2');
    await flushPromises();
    expect(audio.getDebugState().currentActId).toBe('act2');
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_dam_run');
    expect(audio.getCachedBufferKeys()).not.toContain('bgm_boss');
    expect(requestedUrls.some((u) => u.includes('bgm_dam_run'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('bgm_sanctuary_run'))).toBe(false);

    // 切入第 3 幕 Boss：淘汰 Act 2 缓存，切至 OMNI 决战配乐 bgm_omni_boss
    audio.setActAudioScope('act3');
    audio.setIntensity('boss2');
    await flushPromises();
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_omni_boss');
    expect(audio.getCachedBufferKeys()).not.toContain('bgm_dam_boss');

    audio.dispose();
  });

  it('P1-12 切幕后旧幕延迟完成的异步 fetch/decode 绝不回写污染新幕 rawBgmBytes 与 buffers', async () => {
    const resolvers = new Map<string, () => void>();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const u = String(url);
        if (u.includes('bgm_run') || u.includes('bgm_boss') || u.includes('bgm_dam_run') || u.includes('bgm_dam_boss')) {
          return new Promise((resolve) => {
            resolvers.set(u, () =>
              resolve({
                ok: true,
                arrayBuffer: async () => new ArrayBuffer(32),
              }),
            );
          });
        }
        return Promise.resolve({
          ok: true,
          arrayBuffer: async () => new ArrayBuffer(16),
        });
      }),
    );

    const audio = new AudioEngine({
      bgmVolume: 0.75,
      sfxVolume: 0.75,
      voiceVolume: 0.75,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    audio.setIntensity('run');
    // 在 Act 1 音频尚未 fetch 返回时立刻切 Act 2，再切 Act 3
    audio.setActAudioScope('act2');
    audio.setActAudioScope('act3');
    await flushPromises();

    // 此时 Act 1 与 Act 2 的延迟 fetch 才全部乱序完成
    for (const fn of resolvers.values()) fn();
    await flushPromises();

    const cachedKeys = audio.getCachedBufferKeys();
    const rawKeys = audio.getCachedRawBgmKeys();
    expect(cachedKeys).not.toContain('bgm_run');
    expect(cachedKeys).not.toContain('bgm_boss');
    expect(cachedKeys).not.toContain('bgm_dam_run');
    expect(cachedKeys).not.toContain('bgm_dam_boss');
    expect(rawKeys).not.toContain('bgm_run');
    expect(rawKeys).not.toContain('bgm_boss');
    expect(rawKeys).not.toContain('bgm_dam_run');
    expect(rawKeys).not.toContain('bgm_dam_boss');
    expect(audio.getDebugState().currentActId).toBe('act3');

    audio.dispose();
  });

  it('P1-09 关底胜利后立即推进下一关时 preserveCriticalStory 保护结语语音完整播完，再接续新关开场语音', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.75,
      sfxVolume: 0.75,
      voiceVolume: 0.75,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    await flushPromises();

    audio.triggerVoice('volt02_boss_defeat');
    audio.triggerVoice('act2_manifesto_victory');
    await flushPromises();

    // 模拟玩家刚听一半就立刻点击“推进下一关 3-1”
    audio.resetVoices({ preserveCriticalStory: true });
    audio.triggerVoice('act3_1_start');
    await flushPromises();

    expect(audio.getDebugState().activeVoiceLineId).toBe('volt02_boss_defeat');

    const ctx = FakeAudioContext.instances[0]!;
    for (let step = 0; step < 3; step += 1) {
      const voiceSrc = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
      voiceSrc?.onended?.();
      await flushPromises();
    }

    expect(audio.getCompletedVoiceLog().map((x) => x.id)).toEqual([
      'volt02_boss_defeat',
      'act2_manifesto_victory',
      'act3_1_start',
    ]);
    audio.dispose();
  });

  it('R2-P1-06：关键结语经无参 resetVoices（返回大厅 -> 再部署 / 重开 / 跨幕）全程保播至自然 onended，主动静音/跳过才停止', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.75,
      sfxVolume: 0.75,
      voiceVolume: 0.75,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    await flushPromises();

    // 1) 第二幕通关触发 volt02_boss_defeat + act2_manifesto_victory
    audio.triggerVoice('volt02_boss_defeat');
    audio.triggerVoice('act2_manifesto_victory');
    await flushPromises();

    const ctx = FakeAudioContext.instances[0]!;
    const activeSrc1 = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
    expect(activeSrc1).toBeTruthy();

    // 模拟 returnToHub -> 再部署 -> restartGame -> 切幕（全部不传 preserveCriticalStory 参数！）
    audio.resetVoices();
    audio.resetVoices();
    audio.setActAudioScope('act3');
    audio.resetVoices();
    await flushPromises();

    // 关键语音绝不被 stop，当前声源和排队宣言完整保留
    expect(activeSrc1!.stopped).toBe(false);
    expect(audio.getDebugState().activeVoiceLineId).toBe('volt02_boss_defeat');

    // 两段关键结语依次自然触发 onended 完播
    activeSrc1!.onended?.();
    await flushPromises();
    expect(audio.getDebugState().activeVoiceLineId).toBe('act2_manifesto_victory');
    const activeSrc2 = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
    activeSrc2?.onended?.();
    await flushPromises();
    expect(audio.getCompletedVoiceLog().map((x) => x.id)).toEqual([
      'volt02_boss_defeat',
      'act2_manifesto_victory',
    ]);

    // 2) OMNI 终章结语在用户主动静音或主动跳过时必须立刻收口停止
    audio.triggerVoice('omni99_epilogue');
    await flushPromises();
    const epilogueSrc = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
    expect(epilogueSrc?.stopped).toBe(false);
    audio.skipActiveVoice();
    expect(epilogueSrc?.stopped).toBe(true);
    expect(audio.getDebugState().activeVoiceLineId).toBeNull();

    // 3) 主动将人声音量静音至 0 时，强制停止当前关键结语
    audio.triggerVoice('omni99_epilogue');
    await flushPromises();
    const epilogueSrc2 = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
    expect(epilogueSrc2?.stopped).toBe(false);
    audio.updateSettings({
      bgmVolume: 0.75,
      sfxVolume: 0.75,
      voiceVolume: 0,
      hapticsEnabled: true,
      ecoMode: false,
    });
    expect(epilogueSrc2?.stopped).toBe(true);
    expect(audio.getDebugState().activeVoiceLineId).toBeNull();

    audio.dispose();
  });

  it('3-3 戏剧静默在切回 run / overclock 强度时立即解除并恢复 BGM 增益', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.75,
      sfxVolume: 0.75,
      voiceVolume: 0.75,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    await flushPromises();

    audio.setIntensity('boss2');
    await flushPromises();
    audio.setDramaticSilence(true);
    const dramaticGain = (audio as unknown as { dramaticGain: { gain: FakeGainParam } }).dramaticGain;
    expect(dramaticGain.gain.calls.at(-1)?.v).toBeCloseTo(0.025, 4);

    audio.setIntensity('run');
    await flushPromises();
    expect(dramaticGain.gain.calls.at(-1)?.v).toBeCloseTo(1, 4);

    audio.setIntensity('boss2');
    await flushPromises();
    audio.setDramaticSilence(true);
    expect(dramaticGain.gain.calls.at(-1)?.v).toBeCloseTo(0.025, 4);

    audio.setIntensity('overclock');
    await flushPromises();
    expect(dramaticGain.gain.calls.at(-1)?.v).toBeCloseTo(1, 4);

    audio.dispose();
  });

  it('M-03：击碎假牌匾与拉下总闸立即打断过期旧广播，不让失效指令压住终局高潮', async () => {
    const audio = new AudioEngine({
      bgmVolume: 0.75,
      sfxVolume: 0.75,
      voiceVolume: 0.75,
      hapticsEnabled: true,
      ecoMode: false,
    });
    audio.unlock();
    await flushPromises();

    // 1) 正在播假牌匾邀请语音时，玩家击碎假牌匾 -> 立刻打断旧广播并切播击碎反馈
    audio.triggerVoice('omni99_plaque_offer');
    await flushPromises();
    const ctx = FakeAudioContext.instances[0]!;
    const offerSrc = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
    expect(offerSrc).toBeTruthy();
    expect(audio.getDebugState().activeVoiceLineId).toBe('omni99_plaque_offer');

    audio.consumeEvents([
      { type: 'meta_plaque_shattered', x: 0, z: -18 },
      { type: 'voice', lineId: 'omni99_plaque_broken' },
    ]);
    await flushPromises();
    expect(offerSrc!.stopped).toBe(true);
    expect(audio.getDebugState().activeVoiceLineId).toBe('omni99_plaque_broken');

    // 2) 正在播总闸指引语音时，玩家拉下总闸 -> 立刻打断拉闸指引并切播终章结语
    audio.triggerVoice('omni99_switch_open');
    await flushPromises();
    const switchSrc = [...ctx.sources].reverse().find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 1);
    expect(switchSrc).toBeTruthy();
    expect(audio.getDebugState().activeVoiceLineId).toBe('omni99_switch_open');

    audio.consumeEvents([
      { type: 'master_switch_pulled' },
      { type: 'voice', lineId: 'omni99_epilogue' },
    ]);
    await flushPromises();
    expect(switchSrc!.stopped).toBe(true);
    expect(audio.getDebugState().activeVoiceLineId).toBe('omni99_epilogue');

    audio.dispose();
  });

  const waitForMicro = async (pred: () => boolean, maxTicks = 48) => {
    for (let i = 0; i < maxTicks && !pred(); i += 1) {
      await Promise.resolve();
    }
    if (!pred()) throw new Error('Timed out waiting for async audio condition');
  };

  it('退后台同步归零主总线、断开扬声器输出并立刻无参 stop 全部 SFX/振荡器/淡出配乐，且后台 closed 绝不新建上下文', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    try {
      const audio = new AudioEngine(mixSettings);
      audio.unlock();
      audio.setIntensity('run');
      await waitForMicro(() => audio.getDebugState().activeBgmKey === 'bgm_run');
      // 触发一次配乐交叉淡出，同时触发语音提示音、战损重击与危急心跳振荡器及战斗 SFX
      audio.setIntensity('boss2');
      await waitForMicro(() => audio.getDebugState().activeBgmKey === 'bgm_boss');
      audio.triggerVoice('eng_start');
      await waitForMicro(() => audio.getDebugState().voiceState === 'playing');
      audio.playUiClick(true);
      audio.consumeEvents([
        { type: 'squad_damaged', x: 0, z: 1, lost: 5, shielded: false },
        { type: 'relic_granted', x: 1, z: 2, name: '扳手', relicId: 'wrench_14', level: 1, shortEffect: '翻门' },
      ]);
      const ctx = FakeAudioContext.instances[0]!;
      ctx.currentTime = 3.2;
      audio.updateCriticalLevel(3);

      expect(ctx.oscillators.length).toBeGreaterThanOrEqual(7);
      // 退后台前振荡器只安排了未来 stop(t)，尚未被立即无参 stop()
      for (const osc of ctx.oscillators) {
        expect(osc.stoppedImmediately).toBe(false);
      }
      expect(audio.getDebugState().activeOscillatorCount).toBeGreaterThanOrEqual(7);
      expect(audio.getDebugState().outputConnected).toBe(true);

      // 切后台：绝不调用 suspend，同步归零主增益、断开扬声器输出、对全部活跃节点执行立即无参 stop()
      hidden = true;
      emit('visibilitychange');

      const masterGain = (audio as unknown as { masterGain: { gain: FakeGainParam } }).masterGain.gain;
      expect(ctx.suspendCalled).toBe(0);
      expect(masterGain.value).toBe(0);
      expect(masterGain.calls.at(-1)).toEqual({ method: 'setValueAtTime', v: 0, t: 3.2 });
      expect(audio.getDebugState().outputConnected).toBe(false);
      expect(ctx.compressorDisconnections).toBeGreaterThanOrEqual(1);
      expect(audio.getDebugState().activeOscillatorCount).toBe(0);
      expect(audio.getDebugState().activeAudioNodes).toBe(0);
      for (const osc of ctx.oscillators) {
        expect(osc.stoppedImmediately).toBe(true);
        expect(osc.disconnected).toBe(true);
      }
      for (const src of ctx.sources) {
        if ((src.buffer?.duration ?? 0) > 0.1) {
          expect(src.stoppedImmediately).toBe(true);
          expect(src.disconnected).toBe(true);
        }
      }

      // 后台期间即便原上下文进入 closed，收到战斗音效或语音请求也绝不新建上下文接通扬声器
      ctx.state = 'closed';
      ctx.onstatechange?.();
      audio.playUiClick(false);
      audio.consumeEvents([{ type: 'squad_damaged', x: 0, z: 1, lost: 5, shielded: false }]);
      expect(FakeAudioContext.instances.length).toBe(1);
      expect(audio.getDebugState().outputConnected).toBe(false);

      // 切回前台并触屏：建立新上下文，重连输出并锚定各总线目标增益，BGM/SFX 正常恢复发声
      hidden = false;
      emit('visibilitychange');
      emit('touchstart');
      await waitForMicro(() => audio.getDebugState().activeBgmKey === 'bgm_boss' && audio.getCachedBufferKeys().includes('sfx_ui_switch'));
      const ctx2 = FakeAudioContext.instances[1]!;
      expect(audio.getDebugState().outputConnected).toBe(true);
      expect(ctx2.compressorConnections).toBeGreaterThanOrEqual(1);
      expect((audio as unknown as { masterGain: { gain: FakeGainParam } }).masterGain.gain.value).toBeCloseTo(0.94, 4);
      expect((audio as unknown as { bgmBus: { gain: FakeGainParam } }).bgmBus.gain.value).toBeCloseTo(mixSettings.bgmVolume * 0.54, 4);
      expect((audio as unknown as { sfxBus: { gain: FakeGainParam } }).sfxBus.gain.value).toBeCloseTo(mixSettings.sfxVolume * 0.9, 4);
      expect((audio as unknown as { voiceBus: { gain: FakeGainParam } }).voiceBus.gain.value).toBeCloseTo(mixSettings.voiceVolume * 0.88, 4);
      expect(audio.getDebugState().activeBgmKey).toBe('bgm_boss');
      const beforeSfx = ctx2.sources.length;
      audio.playUiClick(false);
      expect(ctx2.sources.length).toBeGreaterThan(beforeSfx);

      audio.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('iOS interrupted 早于 visibilitychange 到达时立刻断输出停全源，后续战斗事件与语音不得重新接通扬声器，仅手势/前台恢复', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    try {
      const audio = new AudioEngine(mixSettings);
      audio.unlock();
      audio.setIntensity('run');
      await waitForMicro(() => audio.getDebugState().activeBgmKey === 'bgm_run');
      const ctx = FakeAudioContext.instances[0]!;
      audio.consumeEvents([{ type: 'squad_damaged', x: 0, z: 1, lost: 4, shielded: false }]);
      const oscCountBefore = ctx.oscillators.length;
      const resumeCountBefore = ctx.resumeCalled;

      // 模拟上滑切应用瞬间系统先派发 interrupted（此时 document.hidden 仍为 false）
      ctx.state = 'interrupted';
      ctx.onstatechange?.();

      expect(ctx.resumeCalled).toBe(resumeCountBefore);
      expect(audio.getDebugState().outputConnected).toBe(false);
      expect(audio.getDebugState().pendingResume).toBe(true);
      expect(audio.getDebugState().activeOscillatorCount).toBe(0);
      for (const osc of ctx.oscillators) {
        expect(osc.stoppedImmediately).toBe(true);
      }

      // 关键验证：中断期间游戏帧继续产生重伤事件、UI 点击与剧情语音，绝不可调用 resume() 或重新接通扬声器！
      audio.consumeEvents([{ type: 'squad_damaged', x: 0, z: 1, lost: 6, shielded: false }]);
      audio.playUiClick(true);
      audio.triggerVoice('eng_start');
      await waitForMicro(() => audio.getDebugState().voiceState === 'waiting_resume');

      const masterGain = (audio as unknown as { masterGain: { gain: FakeGainParam } }).masterGain.gain;
      expect(ctx.resumeCalled).toBe(resumeCountBefore);
      expect(masterGain.value).toBe(0);
      expect(audio.getDebugState().outputConnected).toBe(false);
      expect(audio.getDebugState().activeOscillatorCount).toBe(0);
      expect(ctx.oscillators.length).toBe(oscCountBefore);

      // 返回后通过移动端 touchstart 解锁恢复，输出、配乐与挂起语音全部正常恢复
      emit('touchstart');
      await waitForMicro(() => audio.getDebugState().activeBgmKey === 'bgm_run' && audio.getDebugState().voiceState === 'playing');
      expect(ctx.state).toBe('running');
      expect(audio.getDebugState().outputConnected).toBe(true);
      expect(audio.getDebugState().pendingResume).toBe(false);
      expect(audio.getDebugState().activeBgmKey).toBe('bgm_run');
      expect(audio.getDebugState().activeVoiceLineId).toBe('eng_start');
      audio.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('回前台 running 但硬件时钟停走时，短窗手势与 350ms 探针检出并重建；慢启动自行恢复与健康时钟绝不误重建', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    try {
      // 场景 A：回前台仅 220ms（短于旧 500ms 盲区、早于 350ms 探针）玩家即触屏，时钟纹丝不动 -> 立刻重建；重建后再停钟 900ms 仍能再次重建
      const audioA = new AudioEngine(mixSettings);
      audioA.unlock();
      audioA.setIntensity('run');
      await waitForMicro(() => audioA.getDebugState().activeBgmKey === 'bgm_run');
      const ctxA1 = FakeAudioContext.instances[0]!;
      ctxA1.currentTime = 4.2;

      hidden = true;
      emit('visibilitychange');
      hidden = false;
      emit('visibilitychange');
      await waitForMicro(() => audioA.getDebugState().activeBgmKey === 'bgm_run');

      await vi.advanceTimersByTimeAsync(220);
      emit('touchstart');
      await waitForMicro(
        () =>
          FakeAudioContext.instances.length === 2 &&
          audioA.getDebugState().activeBgmKey === 'bgm_run' &&
          audioA.getCachedBufferKeys().includes('sfx_ui_switch'),
      );

      expect(FakeAudioContext.instances.length).toBe(2);
      expect(ctxA1.closeCalled).toBe(1);
      expect(audioA.getDebugState().outputConnected).toBe(true);
      expect(audioA.getDebugState().activeBgmKey).toBe('bgm_run');
      const ctxA2 = FakeAudioContext.instances[1]!;
      const beforeSfx = ctxA2.sources.length;
      audioA.playUiClick(false);
      expect(ctxA2.sources.length).toBeGreaterThan(beforeSfx);

      // 重建后的 ctxA2 再次停钟 900ms -> 触屏能继续检测并重建 ctxA3
      await vi.advanceTimersByTimeAsync(900);
      emit('touchstart');
      await waitForMicro(() => FakeAudioContext.instances.length === 3 && audioA.getDebugState().activeBgmKey === 'bgm_run');
      expect(FakeAudioContext.instances.length).toBe(3);
      expect(ctxA2.closeCalled).toBe(1);
      audioA.dispose();

      // 场景 B：回前台 360ms 未触屏，350ms 探针主动检出停钟，随后首次 click 即重建上下文并保留配乐进度
      FakeAudioContext.instances = [];
      const audioB = new AudioEngine(mixSettings);
      audioB.unlock();
      audioB.setIntensity('run');
      await waitForMicro(() => audioB.getDebugState().activeBgmKey === 'bgm_run');
      const ctxB1 = FakeAudioContext.instances[0]!;
      ctxB1.currentTime = 5.4;

      hidden = true;
      emit('visibilitychange');
      hidden = false;
      emit('visibilitychange');
      await waitForMicro(() => audioB.getDebugState().activeBgmKey === 'bgm_run');

      await vi.advanceTimersByTimeAsync(360);
      expect(audioB.getDebugState().clockStallDetected).toBe(true);
      expect(audioB.getDebugState().pendingResume).toBe(true);

      emit('click');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && audioB.getDebugState().activeBgmKey === 'bgm_run');
      expect(FakeAudioContext.instances.length).toBe(2);
      expect(ctxB1.closeCalled).toBe(1);
      expect(audioB.getDebugState().clockStallDetected).toBe(false);
      expect(audioB.getDebugState().activeBgmKey).toBe('bgm_run');
      const restartedBgm = FakeAudioContext.instances[1]!.sources.filter((s) => s.loop).at(-1)!;
      expect(restartedBgm.startedOffset ?? 0).toBeGreaterThan(4.5);
      audioB.dispose();

      // 场景 C：慢唤醒设备——350ms 探针先标记停钟，但 500ms 后硬件时钟实际恢复推进（4.2 -> 4.7）-> 触屏更新采样基准不误重建
      FakeAudioContext.instances = [];
      const audioC = new AudioEngine(mixSettings);
      audioC.unlock();
      audioC.setIntensity('run');
      await waitForMicro(() => audioC.getDebugState().activeBgmKey === 'bgm_run');
      const ctxC1 = FakeAudioContext.instances[0]!;
      ctxC1.currentTime = 4.2;

      hidden = true;
      emit('visibilitychange');
      hidden = false;
      emit('visibilitychange');
      await waitForMicro(() => audioC.getDebugState().activeBgmKey === 'bgm_run');

      await vi.advanceTimersByTimeAsync(360);
      expect(audioC.getDebugState().clockStallDetected).toBe(true);
      // 随后硬件时钟自行恢复走动 500ms（尽管累计墙钟漂移 > 0.4s，但已确认恢复推进不应再误关健康上下文）
      await vi.advanceTimersByTimeAsync(500);
      ctxC1.currentTime = 4.7;
      emit('pointerdown');
      await waitForMicro(() => !audioC.getDebugState().clockStallDetected && audioC.getDebugState().activeBgmKey === 'bgm_run');
      expect(FakeAudioContext.instances.length).toBe(1);
      expect(ctxC1.closeCalled).toBe(0);
      expect(audioC.getDebugState().clockStallDetected).toBe(false);
      expect(audioC.getDebugState().activeBgmKey).toBe('bgm_run');
      audioC.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('resume() 永久 pending 时，连续每 200ms 触屏与 interrupted->suspended 切换均不得推迟截止时间，且无手势挂死超时后首次触屏即重建', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    try {
      // 场景 1：连续每 200ms 触屏 + 中途 interrupted -> suspended，固定 350ms 截止时间绝不被推迟，400ms 触屏立刻重建
      const audio1 = new AudioEngine(mixSettings);
      audio1.unlock();
      audio1.setIntensity('boss2');
      await waitForMicro(() => audio1.getDebugState().activeBgmKey === 'bgm_boss');
      const ctx1 = FakeAudioContext.instances[0]!;
      ctx1.currentTime = 6.0;

      hidden = true;
      emit('pagehide');
      ctx1.state = 'interrupted';
      ctx1.onstatechange?.();
      ctx1.hangResume = true;

      hidden = false;
      emit('visibilitychange');
      expect(audio1.getDebugState().pendingResume).toBe(true);

      // t=0ms 首次触摸启动固定 350ms 截止；t=100ms 状态变为 suspended 不得清空截止；t=200ms 连续触摸不得推迟截止；t=400ms 重建成功
      emit('touchstart');
      await vi.advanceTimersByTimeAsync(100);
      ctx1.state = 'suspended';
      ctx1.onstatechange?.();
      await vi.advanceTimersByTimeAsync(100);
      emit('touchstart');
      expect(FakeAudioContext.instances.length).toBe(1);
      await vi.advanceTimersByTimeAsync(200);
      emit('touchstart');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && audio1.getDebugState().activeBgmKey === 'bgm_boss');

      expect(FakeAudioContext.instances.length).toBe(2);
      expect(ctx1.closeCalled).toBe(1);
      expect(audio1.getDebugState().outputConnected).toBe(true);
      expect(audio1.getDebugState().activeBgmKey).toBe('bgm_boss');
      audio1.dispose();

      // 场景 2：无手势 resume() 永久 pending 且用户等待 1.5s 后才首次触屏 -> 900ms 探测已标定异常，首次触屏立刻重建
      FakeAudioContext.instances = [];
      const audio2 = new AudioEngine(mixSettings);
      audio2.unlock();
      audio2.setIntensity('run');
      await waitForMicro(() => audio2.getDebugState().activeBgmKey === 'bgm_run');
      const ctx2 = FakeAudioContext.instances[0]!;
      ctx2.state = 'interrupted';
      ctx2.onstatechange?.();
      ctx2.hangResume = true;

      emit('focus');
      await vi.advanceTimersByTimeAsync(1500);
      expect(audio2.getDebugState().clockStallDetected).toBe(true);

      emit('pointerdown');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && audio2.getDebugState().activeBgmKey === 'bgm_run');
      expect(FakeAudioContext.instances.length).toBe(2);
      expect(ctx2.closeCalled).toBe(1);
      expect(audio2.getDebugState().outputConnected).toBe(true);
      expect(audio2.getDebugState().activeBgmKey).toBe('bgm_run');
      audio2.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('手势 resume 被 WebKit 拒接卡死在 interrupted 时，同次抬手 touchend 立即重建新上下文恢复发声', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    try {
      const audio = new AudioEngine(mixSettings);
      audio.unlock();
      audio.setIntensity('boss2');
      await waitForMicro(() => audio.getDebugState().activeBgmKey === 'bgm_boss');
      const ctx1 = FakeAudioContext.instances[0]!;
      ctx1.currentTime = 7.0;

      hidden = true;
      emit('pagehide');
      ctx1.state = 'interrupted';
      ctx1.onstatechange?.();
      ctx1.failResumeCount = 2;

      hidden = false;
      emit('visibilitychange');
      await waitForMicro(() => audio.getDebugState().pendingResume);

      emit('touchstart');
      await waitForMicro(() => audio.getDebugState().clockStallDetected);
      expect(FakeAudioContext.instances.length).toBe(1);

      emit('touchend');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && audio.getDebugState().activeBgmKey === 'bgm_boss');
      expect(FakeAudioContext.instances.length).toBe(2);
      expect(ctx1.closeCalled).toBe(1);
      expect(audio.getDebugState().contextState).toBe('running');
      expect(audio.getDebugState().outputConnected).toBe(true);
      expect(audio.getDebugState().activeBgmKey).toBe('bgm_boss');
      audio.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('纯 SFX（关闭 BGM 与语音）冷启动与重建后均建立时钟采样并触发解锁回调；未配对 blur 与独立 BFCache 均可恢复', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    try {
      // 1) 纯 SFX 模式（bgmVolume=0, voiceVolume=0）：冷启动与多次停钟重建均不失察
      let unlockedCount = 0;
      const sfxOnly = new AudioEngine(
        { bgmVolume: 0, sfxVolume: 0.9, voiceVolume: 0, hapticsEnabled: false, ecoMode: false },
        undefined,
        (u) => {
          if (u) unlockedCount += 1;
        },
      );
      sfxOnly.unlock();
      await waitForMicro(() => unlockedCount === 1 && sfxOnly.getCachedBufferKeys().includes('sfx_ui_switch'));
      const ctx1 = FakeAudioContext.instances[0]!;
      const beforeSfx1 = ctx1.sources.length;
      sfxOnly.playUiClick(false);
      expect(ctx1.sources.length).toBeGreaterThan(beforeSfx1);

      // 首次停钟 950ms -> 触屏重建 ctx2
      await vi.advanceTimersByTimeAsync(950);
      emit('pointerdown');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && sfxOnly.getCachedBufferKeys().includes('sfx_ui_deploy'));
      const ctx2 = FakeAudioContext.instances[1]!;
      const beforeSfx2 = ctx2.sources.length;
      sfxOnly.playUiClick(true);
      expect(ctx2.sources.length).toBeGreaterThan(beforeSfx2);

      // ctx2 再次停钟 1100ms -> 触屏重建 ctx3（验证重建后也建立了 clockSample）
      await vi.advanceTimersByTimeAsync(1100);
      emit('touchstart');
      await waitForMicro(() => FakeAudioContext.instances.length === 3);
      sfxOnly.dispose();

      // 2) 未配对 blur（无 visibilitychange、无 focus）：立刻静音停振荡器，随后触屏直接恢复
      FakeAudioContext.instances = [];
      const blurAudio = new AudioEngine(mixSettings);
      blurAudio.unlock();
      blurAudio.setIntensity('run');
      await waitForMicro(() => blurAudio.getDebugState().activeBgmKey === 'bgm_run');
      const bCtx = FakeAudioContext.instances[0]!;
      blurAudio.consumeEvents([{ type: 'squad_damaged', x: 0, z: 1, lost: 3, shielded: false }]);
      emit('blur');
      expect(blurAudio.getDebugState().outputConnected).toBe(false);
      expect(blurAudio.getDebugState().activeOscillatorCount).toBe(0);
      for (const osc of bCtx.oscillators) expect(osc.stoppedImmediately).toBe(true);

      emit('pointerdown');
      await waitForMicro(() => blurAudio.getDebugState().outputConnected && blurAudio.getDebugState().activeBgmKey === 'bgm_run');
      blurAudio.dispose();

      // 3) 独立 BFCache pageshow(persisted=true)（不经过 visibilitychange）：启动时钟探针，停钟后触屏重建
      FakeAudioContext.instances = [];
      const bfAudio = new AudioEngine(mixSettings);
      bfAudio.unlock();
      bfAudio.setIntensity('run');
      await waitForMicro(() => bfAudio.getDebugState().activeBgmKey === 'bgm_run');
      const bfCtx = FakeAudioContext.instances[0]!;
      bfCtx.currentTime = 3.0;
      const persistedEv = new Event('pageshow') as Event & { persisted?: boolean };
      persistedEv.persisted = true;
      listeners.get('pageshow')?.forEach((fn) => fn(persistedEv));
      await vi.advanceTimersByTimeAsync(360);
      expect(bfAudio.getDebugState().clockStallDetected).toBe(true);
      emit('click');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && bfAudio.getDebugState().activeBgmKey === 'bgm_run');
      bfAudio.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('语音延迟解码跨后台/重建不产生重复声源或提前跳句，BFCache 重复恢复不抬高 Ducking，关键音效跨后台不晚播', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    const waitForCondition = async (pred: () => boolean, maxTicks = 24) => {
      for (let i = 0; i < maxTicks && !pred(); i += 1) {
        await Promise.resolve();
      }
      if (!pred()) throw new Error('Timed out waiting for async audio condition');
    };
    const origDecode = FakeAudioContext.prototype.decodeAudioData;
    const pendingDecodes: Array<{ resolve: (b: AudioBuffer) => void; reject: (e: Error) => void }> = [];
    let holdDecode = false;
    FakeAudioContext.prototype.decodeAudioData = function () {
      if (!holdDecode) {
        return Promise.resolve({ duration: 5.5, sampleRate: 48000, length: 264000, numberOfChannels: 1 } as AudioBuffer);
      }
      return new Promise<AudioBuffer>((resolve, reject) => {
        pendingDecodes.push({ resolve, reject });
      });
    };
    try {
      // 1) 解码跨越退后台/回前台：旧解码回调被新令牌作废，只创建一个语音源且不产生重复提示音
      const audio1 = new AudioEngine(mixSettings);
      audio1.unlock();
      await waitForCondition(() => audio1.getDebugState().activeBgmKey === 'bgm_map');
      const ctx1 = FakeAudioContext.instances[0]!;
      holdDecode = true;
      audio1.triggerVoice('eng_start');
      await waitForCondition(() => pendingDecodes.length === 1);

      hidden = true;
      emit('visibilitychange');
      hidden = false;
      emit('visibilitychange');
      await waitForCondition(() => audio1.getDebugState().voiceState === 'decoding');
      // 释放全部挂起解码（复现旧回调与新回调复用同一 loadingPromises 并发完成）
      const buf = { duration: 5.5, sampleRate: 48000, length: 264000, numberOfChannels: 1 } as AudioBuffer;
      while (pendingDecodes.length > 0) pendingDecodes.shift()!.resolve(buf);
      await waitForCondition(() => audio1.getDebugState().voiceState === 'playing');

      const voiceSources1 = ctx1.sources.filter((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 4);
      expect(voiceSources1).toHaveLength(1);
      expect(ctx1.oscillators).toHaveLength(0);
      audio1.dispose();

      // 2) 后台期间解码失败（reject）：绝不启动字幕兜底计时器跳过 eng_start 到 courier_sos
      FakeAudioContext.instances = [];
      holdDecode = false;
      const audio2 = new AudioEngine(mixSettings);
      audio2.unlock();
      await waitForCondition(() => audio2.getDebugState().activeBgmKey === 'bgm_map');
      holdDecode = true;
      audio2.triggerVoice('eng_start');
      audio2.triggerVoice('courier_sos');
      await waitForCondition(() => pendingDecodes.length === 1);

      hidden = true;
      emit('visibilitychange');
      pendingDecodes.shift()!.reject(new Error('decode failed in bg'));
      await waitForCondition(() => audio2.getDebugState().voiceState === 'paused_bg');
      await vi.advanceTimersByTimeAsync(10000);
      expect(audio2.getDebugState().activeVoiceLineId).toBe('eng_start');
      expect(audio2.getDebugState().voiceState).toBe('paused_bg');
      audio2.dispose();

      // 3) 连续剧情第二句延迟解码时收到 visibilitychange + pageshow(persisted)：Ducking 始终维持 0.42 无 1.0 突升
      hidden = false;
      FakeAudioContext.instances = [];
      holdDecode = false;
      const audio3 = new AudioEngine(mixSettings);
      audio3.unlock();
      await waitForCondition(() => audio3.getDebugState().activeBgmKey === 'bgm_map');
      audio3.triggerVoice('route01_boss_defeat');
      audio3.triggerVoice('squad_victory');
      await waitForCondition(() => audio3.getDebugState().voiceState === 'playing');
      const ctx3 = FakeAudioContext.instances[0]!;
      const duckGain = (audio3 as unknown as { duckGain: { gain: FakeGainParam } }).duckGain.gain;
      const firstSrc = ctx3.sources.find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 4)!;

      holdDecode = true;
      const idxBefore = duckGain.calls.length;
      firstSrc.onended?.();
      await waitForCondition(() => audio3.getDebugState().voiceState === 'decoding' && pendingDecodes.length === 1);

      const persistedEv = new Event('pageshow') as Event & { persisted?: boolean };
      persistedEv.persisted = true;
      listeners.get('pageshow')?.forEach((fn) => fn(persistedEv));
      const targets = duckGain.calls.slice(idxBefore).filter((c) => c.method === 'setTargetAtTime');
      expect(targets.some((c) => c.v === 1.0)).toBe(false);
      while (pendingDecodes.length > 0) pendingDecodes.shift()!.resolve(buf);
      await waitForCondition(() => audio3.getDebugState().voiceState === 'playing');
      audio3.dispose();

      // 4) 关键音效（sfx_paper_rip）延迟解码跨 10s 后台返回：因生命周期/真实时间过期绝不晚播
      FakeAudioContext.instances = [];
      holdDecode = false;
      const audio4 = new AudioEngine(mixSettings);
      audio4.unlock();
      await waitForCondition(() => audio4.getDebugState().activeBgmKey === 'bgm_map');
      const ctx4 = FakeAudioContext.instances[0]!;
      // 清掉预加载缓存以触发异步解码补播路径
      (audio4 as unknown as { buffers: Map<string, AudioBuffer> }).buffers.delete('sfx_paper_rip');
      holdDecode = true;
      audio4.playPaperRip();
      await waitForCondition(() => pendingDecodes.length === 1);
      const sourcesBeforeBg = ctx4.sources.length;
      hidden = true;
      emit('visibilitychange');
      await vi.advanceTimersByTimeAsync(10000);
      hidden = false;
      emit('visibilitychange');
      const ripLoadPromise = (audio4 as unknown as { loadingPromises: Map<string, Promise<AudioBuffer | null>> }).loadingPromises.get('sfx_paper_rip');
      expect(ripLoadPromise).toBeDefined();
      let ripCallbackSettled = false;
      void ripLoadPromise!.finally(() => {
        ripCallbackSettled = true;
      });
      while (pendingDecodes.length > 0) pendingDecodes.shift()!.resolve({ duration: 0.4 } as AudioBuffer);
      await waitForCondition(() => ripCallbackSettled && audio4.getCachedBufferKeys().includes('sfx_paper_rip'));
      // 再推进一拍微任务确保 playBufferSfx 补播回调本身已完整执行完毕
      await Promise.resolve();
      const ripSources = ctx4.sources.slice(sourcesBeforeBg).filter((s) => !s.loop && (s.buffer?.duration ?? 0) === 0.4);
      expect(ripSources).toHaveLength(0);
      audio4.dispose();

      // 5) 首页冷启动首次滑动（touchstart）即刻解锁 iOS 初始 suspended 上下文并起播 bgm_map，
      //    严格验证：128 采样静音解锁块 + 新源增益先归零 + 跳过 AAC 引导帧（0.048s）+ 15ms 前瞻平滑淡入
      hidden = false;
      FakeAudioContext.instances = [];
      FakeAudioContext.initialState = 'suspended';
      holdDecode = false;
      FakeAudioContext.prototype.decodeAudioData = function () {
        // 真实 bgm_map.m4a 时长为 20.575533s（> BGM_LOOP_SEC.bgm_map + 0.06），必须命中 safeStart = 0.048
        return Promise.resolve({ duration: 20.575533, sampleRate: 44100, length: 907381, numberOfChannels: 2 } as AudioBuffer);
      };
      const coldAudio = new AudioEngine(mixSettings);
      emit('touchstart');
      await waitForCondition(() => coldAudio.getDebugState().activeBgmKey === 'bgm_map');
      expect(FakeAudioContext.instances.length).toBe(1);
      const coldCtx = FakeAudioContext.instances[0]!;
      expect(coldAudio.isUnlocked()).toBe(true);
      expect(coldAudio.getDebugState().activeBgmKey).toBe('bgm_map');
      expect(coldCtx.createdBuffers.some((b) => b.length === 128)).toBe(true);
      const coldBgm = coldCtx.sources.find((s) => s.loop)!;
      expect(coldBgm.startedAt).toBeCloseTo(0.015, 4);
      expect(coldBgm.startedOffset).toBeCloseTo(0.048, 4);
      expect(coldBgm.loopStart).toBeCloseTo(0.048, 4);
      expect(coldBgm.loopEnd).toBeCloseTo(0.048 + 20.425533, 4);
      const bgmGain = (coldAudio as unknown as { activeBgmGain: { gain: FakeGainParam } }).activeBgmGain.gain;
      expect(bgmGain.valueWrites[0]).toEqual({ v: 0, beforeCalls: 0 });
      expect(bgmGain.calls[0]).toEqual({ method: 'setValueAtTime', v: 0, t: 0 });
      expect(bgmGain.calls[1]).toEqual({ method: 'setValueAtTime', v: 0, t: 0.015 });
      expect(bgmGain.calls[2]?.method).toBe('linearRampToValueAtTime');
      expect(bgmGain.calls[2]?.v).toBe(1);
      coldAudio.dispose();
    } finally {
      FakeAudioContext.initialState = 'running';
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      vi.useRealTimers();
    }
  });

  it('系统 interrupted 期间教学语音收口绝不抢调 resume/拉起排队剧情；onstatechange 之前进入 interrupted 也直接拦截音效与语音', async () => {
    const audio = new AudioEngine(mixSettings);
    audio.unlock();
    audio.setIntensity('run');
    await flushPromises();
    const ctx = FakeAudioContext.instances[0]!;
    expect(audio.getDebugState().activeBgmKey).toBe('bgm_run');

    // 复现 1-1 真实顺序：开场剧情播报中 -> 金门教学入队待播 -> 下一句剧情入队 -> 开场播完进入金门教学 -> 系统触发 interrupted
    expect(audio.triggerVoice('eng_start')).toBe(true);
    expect(audio.triggerVoice('route01_intro_1_1')).toBe(true);
    expect(audio.triggerVoice('combat_golden_overclock', true)).toBe(true);
    await flushPromises();
    const introSrc = ctx.sources.find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 10)!;
    introSrc.onended?.();
    await flushPromises();
    expect(audio.getDebugState().activeVoiceLineId).toBe('combat_golden_overclock');

    const resumeBefore = ctx.resumeCalled;
    const oscBefore = ctx.oscillators.length;
    ctx.state = 'interrupted';
    ctx.onstatechange?.();
    await flushPromises();

    // 中断清理过程绝不得调用 resume、不得重连扬声器、不得拉起 BGM 或创建提示音振荡器
    expect(ctx.resumeCalled).toBe(resumeBefore);
    expect(audio.getDebugState().outputConnected).toBe(false);
    expect(audio.getDebugState().activeBgmKey).toBeNull();
    expect(ctx.oscillators.length).toBe(oscBefore);
    const masterGain = (audio as unknown as { masterGain: { gain: FakeGainParam } }).masterGain.gain;
    expect(masterGain.value).toBe(0);

    // 恢复手势到达后，排队中的 route01_intro_1_1 自动续播
    emit('touchstart');
    await flushPromises();
    expect(audio.getDebugState().outputConnected).toBe(true);
    expect(audio.getDebugState().activeVoiceLineId).toBe('route01_intro_1_1');

    // 2) 先让 route01_intro_1_1 自然播完回到空闲态，再模拟 onstatechange 尚未交付前 ctx.state 已变成 interrupted：
    //    确保 courier_sos 真正进入 startVoiceAudioPlayback() 且普通战斗 SFX 与新语音均不调用 resume()
    const resumedStorySrc = ctx.sources.filter((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 10).at(-1)!;
    resumedStorySrc.onended?.();
    await flushPromises();
    expect(audio.getDebugState().voiceState).toBe('idle');

    const resumeBeforePreState = ctx.resumeCalled;
    ctx.state = 'interrupted';
    audio.playUiClick(false);
    expect(audio.triggerVoice('courier_sos')).toBe(true);
    await flushPromises();
    expect(ctx.resumeCalled).toBe(resumeBeforePreState);
    expect(audio.getDebugState().contextState).toBe('interrupted');
    expect(audio.getDebugState().voiceState).toBe('waiting_resume');
    expect(audio.getDebugState().pendingVoiceLineId).toBe('courier_sos');

    audio.dispose();
  });

  it('旧恢复周期迟到 reject 的 resume() 绝不取消新一轮 900ms 挂死探测；BGM 未加载完时每 100ms 触摸绝不推迟停钟检测', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    const drainMicro = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };
    const origDecode = FakeAudioContext.prototype.decodeAudioData;
    try {
      // 场景 A（Codex P1-3）：周期 1 resume() 迟到拒绝，绝不得清空周期 2 的 900ms nonGesturePendingTimer
      const audioA = new AudioEngine(mixSettings);
      audioA.unlock();
      audioA.setIntensity('run');
      await drainMicro();
      const ctxA = FakeAudioContext.instances[0]!;

      hidden = true;
      emit('pagehide');
      ctxA.state = 'interrupted';
      ctxA.onstatechange?.();
      ctxA.deferNextResume = true;

      hidden = false;
      emit('visibilitychange');
      expect(ctxA.deferredResumeQueue).toHaveLength(1);
      const firstAttempt = ctxA.deferredResumeQueue.shift()!;

      // 再次切后台并返回，周期 2 的 resume() 永久 pending
      hidden = true;
      emit('pagehide');
      ctxA.hangResume = true;
      hidden = false;
      emit('visibilitychange');

      // 周期 1 的旧 resume() 在此刻迟到拒绝
      firstAttempt.reject(new Error('stale NotAllowedError'));
      await drainMicro();

      // 等待 1.2s：周期 2 的 900ms 定时器必须完整触发并标定停钟
      await vi.advanceTimersByTimeAsync(1200);
      expect(audioA.getDebugState().clockStallDetected).toBe(true);

      emit('pointerdown');
      await drainMicro();
      expect(FakeAudioContext.instances.length).toBe(2);
      expect(ctxA.closeCalled).toBe(1);
      expect(audioA.getDebugState().outputConnected).toBe(true);
      audioA.dispose();

      // 场景 B（Codex P1-4）：战斗 BGM 尚未解码完成 + 回前台 running 但时钟完全停走 + 每 100ms 连续触摸
      FakeAudioContext.instances = [];
      const bgmRunDecodes: Array<(b: AudioBuffer) => void> = [];
      let blockNextBgmDecode = false;
      FakeAudioContext.prototype.decodeAudioData = function () {
        if (blockNextBgmDecode) {
          return new Promise<AudioBuffer>((resolve) => {
            bgmRunDecodes.push(resolve);
          });
        }
        return Promise.resolve({ duration: 40.0 } as AudioBuffer);
      };

      const audioB = new AudioEngine(mixSettings);
      audioB.unlock();
      await drainMicro();
      const ctxB = FakeAudioContext.instances[0]!;
      ctxB.currentTime = 4.0;

      // 切到未加载的 bgm_run，阻塞其解码；随后切后台再回前台时 activeBgmKey 为 null（持续处于 needsBgm=true 状态）
      blockNextBgmDecode = true;
      audioB.setIntensity('run');
      await drainMicro();

      hidden = true;
      emit('visibilitychange');
      expect(audioB.getDebugState().activeBgmKey).toBeNull();
      hidden = false;
      emit('visibilitychange');
      expect(audioB.getDebugState().activeBgmKey).toBeNull();

      // 每 100ms 持续触屏，同时 ctxB.currentTime 纹丝不动；绝不得无限推迟停钟检测
      for (let i = 0; i < 6; i += 1) {
        await vi.advanceTimersByTimeAsync(100);
        emit('touchstart');
        await drainMicro();
        if (FakeAudioContext.instances.length >= 2) break;
      }
      expect(FakeAudioContext.instances.length).toBe(2);
      expect(ctxB.closeCalled).toBe(1);

      // 放行旧解码不应报错
      while (bgmRunDecodes.length > 0) bgmRunDecodes.shift()!({ duration: 40.0 } as AudioBuffer);
      audioB.dispose();
    } finally {
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      vi.useRealTimers();
    }
  });

  it('冷启动纯 SFX 首页短滑补播首发枪声、首次语音 6ms 零起音包络、BGM 切歌无缝淡出、静音立刻停振且后台不震动', async () => {
    const origDecode = FakeAudioContext.prototype.decodeAudioData;
    const vibrateSpy = vi.fn();
    vi.stubGlobal('navigator', { vibrate: vibrateSpy });
    try {
      // 1) 纯 SFX 冷启动首页短滑：试射资源解码中不丢首发枪声，且连滑不重复排队
      let resolveShot: ((b: AudioBuffer) => void) | null = null;
      let holdNextShot = false;
      FakeAudioContext.prototype.decodeAudioData = function () {
        if (holdNextShot) {
          holdNextShot = false;
          return new Promise<AudioBuffer>((resolve) => {
            resolveShot = resolve;
          });
        }
        return Promise.resolve({ duration: 40.0 } as AudioBuffer);
      };
      const sfxOnly = new AudioEngine({ bgmVolume: 0, sfxVolume: 0.9, voiceVolume: 0, hapticsEnabled: true, ecoMode: false });
      sfxOnly.unlock();
      await flushPromises();
      const ctx1 = FakeAudioContext.instances[0]!;
      (sfxOnly as unknown as { buffers: Map<string, AudioBuffer> }).buffers.delete('sfx_shot_rivet');
      holdNextShot = true;
      nowMs = 2000;
      sfxOnly.playPracticeShot('rivet_rifle', 0.2);
      nowMs = 2120;
      sfxOnly.playPracticeShot('rivet_rifle', 0.3);
      for (let i = 0; i < 16 && !resolveShot; i += 1) await Promise.resolve();
      expect(resolveShot).not.toBeNull();
      const beforeShotCount = ctx1.sources.length;
      nowMs = 2200;
      resolveShot!({ duration: 0.18 } as AudioBuffer);
      await flushPromises();
      const replayedShots = ctx1.sources.slice(beforeShotCount).filter((s) => s.buffer?.duration === 0.18);
      expect(replayedShots).toHaveLength(1);

      // 2) 切后台后触发事件绝不调用 navigator.vibrate
      vibrateSpy.mockClear();
      hidden = true;
      emit('visibilitychange');
      sfxOnly.playUiClick(true);
      expect(vibrateSpy).not.toHaveBeenCalled();
      sfxOnly.dispose();

      // 3) 首次语音零增益 6ms 淡入 + BGM 切歌使用 cancelAndHoldAtTime/linearRamp(0) + sfxVolume=0 立即停掉活跃振荡器与 SFX
      hidden = false;
      FakeAudioContext.instances = [];
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      const audio = new AudioEngine(mixSettings);
      audio.unlock();
      await flushPromises();
      const ctx2 = FakeAudioContext.instances[0]!;
      ctx2.currentTime = 2.0;

      // 切歌：bgm_map -> bgm_run，旧源必须通过 cancelAndHoldAtTime + linearRampToValueAtTime(0) 淡出
      const oldBgmGain = (audio as unknown as { activeBgmGain: { gain: FakeGainParam } }).activeBgmGain.gain;
      audio.setIntensity('run');
      await flushPromises();
      expect(oldBgmGain.calls.some((c) => c.method === 'cancelAndHoldAtTime')).toBe(true);
      expect(oldBgmGain.calls.some((c) => c.method === 'linearRampToValueAtTime' && c.v === 0)).toBe(true);

      // 首次语音（safeOffset === 0）必须先置 gain.value = 0 再 6ms 线性淡入至 1.22
      audio.triggerVoice('eng_start');
      await flushPromises();
      const voiceGain = (audio as unknown as { activeVoiceGain: { gain: FakeGainParam } }).activeVoiceGain.gain;
      expect(voiceGain.valueWrites[0]).toEqual({ v: 0, beforeCalls: 0 });
      expect(voiceGain.calls[0]).toEqual({ method: 'setValueAtTime', v: 0, t: 2.0 });
      expect(voiceGain.calls[1]).toEqual({ method: 'linearRampToValueAtTime', v: 1.22, t: 2.006 });

      // 静音 SFX 时立刻停掉正在发声的 SFX 与 SFX 合成振荡器（保留 voiceBus 上的 2 个语音提示音振荡器）
      const voiceOscCount = audio.getDebugState().activeOscillatorCount;
      expect(voiceOscCount).toBe(2);
      audio.consumeEvents([{ type: 'squad_damaged', x: 0, z: 0, lost: 4, shielded: false }]);
      expect(audio.getDebugState().activeOscillatorCount).toBeGreaterThan(voiceOscCount);
      audio.updateSettings({ ...mixSettings, sfxVolume: 0 });
      expect(audio.getDebugState().activeOscillatorCount).toBe(voiceOscCount);
      expect(audio.getDebugState().activeAudioNodes).toBe(2); // 仅保留 BGM + 活跃语音，活跃 SFX 归零

      // src.start() 抛异常时不泄漏 activeSfxCount 槽位
      audio.updateSettings(mixSettings);
      const nextSrcOrig = ctx2.createBufferSource.bind(ctx2);
      ctx2.createBufferSource = () => {
        const s = nextSrcOrig();
        s.start = () => { throw new Error('InvalidStateError'); };
        return s;
      };
      const nodesBeforeThrow = audio.getDebugState().activeAudioNodes;
      audio.playUiClick(false);
      expect(audio.getDebugState().activeAudioNodes).toBe(nodesBeforeThrow);
      audio.dispose();
    } finally {
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      vi.unstubAllGlobals();
    }
  });

  it('Round 3 专项闭环：异步自动开局不绕过后台/中断静音、BFCache 双恢复保留 900ms 探测、180ms 提前重建保 Ducking 0.42、纯 SFX 异步 resume 补播且静音不伤语音提示音', async () => {
    vi.useFakeTimers();
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).setTimeout =
      globalThis.setTimeout;
    (window as unknown as { setTimeout: typeof globalThis.setTimeout; clearTimeout: typeof globalThis.clearTimeout }).clearTimeout =
      globalThis.clearTimeout;
    const origDecode = FakeAudioContext.prototype.decodeAudioData;
    try {
      // 1) P1-1：非手势 unlock(false)（模拟撕单 380ms 定时器 / 章节承接自动倒计时）在 blur 或 interrupted（document.hidden=false）下绝不得恢复扬声器或起播 BGM
      const audio1 = new AudioEngine(mixSettings);
      audio1.unlock(true);
      await waitForMicro(() => audio1.getDebugState().activeBgmKey === 'bgm_map');
      const ctx1 = FakeAudioContext.instances[0]!;
      emit('blur');
      expect(audio1.getDebugState().outputConnected).toBe(false);
      audio1.unlock(false);
      audio1.setIntensity('run');
      audio1.playUiClick(true);
      expect(audio1.getDebugState().outputConnected).toBe(false);
      expect(audio1.getDebugState().activeBgmKey).toBeNull();
      expect((audio1 as unknown as { masterGain: { gain: FakeGainParam } }).masterGain.gain.value).toBe(0);

      // 手势回到前台后进入 interrupted（hidden 仍为 false），非手势 unlock(false) 同样被阻断
      emit('pointerdown');
      await waitForMicro(() => audio1.getDebugState().activeBgmKey === 'bgm_run');
      const resBeforeInt = ctx1.resumeCalled;
      ctx1.state = 'interrupted';
      ctx1.onstatechange?.();
      audio1.unlock(false);
      audio1.setIntensity('boss2');
      expect(ctx1.resumeCalled).toBe(resBeforeInt);
      expect(audio1.getDebugState().outputConnected).toBe(false);
      expect(audio1.getDebugState().activeBgmKey).toBeNull();
      audio1.dispose();

      // 2) P1-2：visibilitychange 发起 resume #1 -> pageshow(persisted=true) 发起永久 pending 的 resume #2 -> #1 迟到拒绝不得取消 900ms 探针
      FakeAudioContext.instances = [];
      const audio2 = new AudioEngine(mixSettings);
      audio2.unlock(true);
      audio2.setIntensity('run');
      await waitForMicro(() => audio2.getDebugState().activeBgmKey === 'bgm_run');
      const ctx2 = FakeAudioContext.instances[0]!;
      hidden = true;
      emit('pagehide');
      ctx2.state = 'interrupted';
      ctx2.onstatechange?.();
      ctx2.deferNextResume = true;

      hidden = false;
      emit('visibilitychange');
      expect(ctx2.deferredResumeQueue).toHaveLength(1);
      const firstResume = ctx2.deferredResumeQueue.shift()!;

      ctx2.hangResume = true;
      const persistedEv = new Event('pageshow') as Event & { persisted?: boolean };
      persistedEv.persisted = true;
      listeners.get('pageshow')?.forEach((fn) => fn(persistedEv));

      // 第一次 resume 迟到拒绝，此时第二次仍挂起，绝不得取消 900ms 计时器
      let firstSettled = false;
      firstResume.reject(new Error('first NotAllowedError'));
      queueMicrotask(() => {
        firstSettled = true;
      });
      await waitForMicro(() => firstSettled);

      await vi.advanceTimersByTimeAsync(1200);
      expect(audio2.getDebugState().clockStallDetected).toBe(true);
      emit('click');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && audio2.getDebugState().outputConnected);
      expect(ctx2.closeCalled).toBe(1);
      audio2.dispose();

      // 3) P1-3：连续剧情第二句解码中切后台回前台停钟，205ms（180ms 短窗先于 350ms 探针）触屏重建 -> 新上下文 duckGain 初始即保持 0.42，播完才回 1.0
      FakeAudioContext.instances = [];
      const pendingStoryDecodes: Array<(b: AudioBuffer) => void> = [];
      let holdStory2 = false;
      FakeAudioContext.prototype.decodeAudioData = function () {
        if (holdStory2) {
          return new Promise<AudioBuffer>((resolve) => {
            pendingStoryDecodes.push(resolve);
          });
        }
        return Promise.resolve({ duration: 40.0 } as AudioBuffer);
      };
      const audio3 = new AudioEngine(mixSettings);
      audio3.unlock(true);
      await waitForMicro(() => audio3.getDebugState().activeBgmKey === 'bgm_map');
      audio3.triggerVoice('route01_boss_defeat');
      audio3.triggerVoice('squad_victory');
      await waitForMicro(() => audio3.getDebugState().voiceState === 'playing');
      const ctx3 = FakeAudioContext.instances[0]!;
      ctx3.currentTime = 3.0;
      const story1Src = ctx3.sources.find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 10)!;
      holdStory2 = true;
      story1Src.onended?.();
      await waitForMicro(() => audio3.getDebugState().voiceState === 'decoding' && pendingStoryDecodes.length === 1);

      hidden = true;
      emit('visibilitychange');
      hidden = false;
      emit('visibilitychange');
      // 推进 205ms（命中 180ms 短窗，早于 350ms 探针）且 ctx3.currentTime 停走 -> 触屏立刻重建新上下文
      await vi.advanceTimersByTimeAsync(205);
      emit('touchstart');
      await waitForMicro(() => FakeAudioContext.instances.length === 2);
      const duckGainNew = (audio3 as unknown as { duckGain: { gain: FakeGainParam } }).duckGain.gain;
      expect(duckGainNew.value).toBeCloseTo(0.42, 4);
      // 放行第二句在旧上下文及新上下文的解码，播完后才恢复 1.0
      holdStory2 = false;
      while (pendingStoryDecodes.length > 0) pendingStoryDecodes.shift()!({ duration: 4.5 } as AudioBuffer);
      await waitForMicro(() => audio3.getDebugState().voiceState === 'playing');
      expect(duckGainNew.value).toBeCloseTo(0.42, 4);
      const ctx3New = FakeAudioContext.instances[1]!;
      const story2Src = ctx3New.sources.find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 4)!;
      story2Src.onended?.();
      expect(duckGainNew.calls.at(-1)?.v).toBe(1.0);
      audio3.dispose();

      // 4) P2-1：纯 SFX 冷启动两种竞态均完整补播首发枪声：
      //    4a) 异步 resume() 未完成且资源仍在解码；4b) 枪声在 10ms 提前解码完毕、20ms 试射、60ms resume 才完成
      FakeAudioContext.instances = [];
      FakeAudioContext.initialState = 'suspended';
      const shotResolvers = new Map<string, Array<(b: AudioBuffer) => void>>();
      let holdKeys = new Set<string>(['sfx_shot_rivet']);
      const decodeKeyOf = (arr?: ArrayBuffer) => (arr ? new TextDecoder().decode(new Uint8Array(arr)) : '');
      FakeAudioContext.prototype.decodeAudioData = function (arr?: ArrayBuffer) {
        const key = decodeKeyOf(arr);
        if (holdKeys.has(key)) {
          return new Promise<AudioBuffer>((resolve) => {
            const list = shotResolvers.get(key) ?? [];
            list.push(resolve);
            shotResolvers.set(key, list);
          });
        }
        return Promise.resolve({ duration: key === 'sfx_shot_rivet' ? 0.22 : 0.35 } as AudioBuffer);
      };
      const audio4 = new AudioEngine({ bgmVolume: 0, sfxVolume: 0.9, voiceVolume: 0, hapticsEnabled: false, ecoMode: false });
      const origResume = FakeAudioContext.prototype.resume;
      let coldResumeResolve: (() => void) | null = null;
      FakeAudioContext.prototype.resume = function () {
        this.resumeCalled += 1;
        return new Promise<void>((resolve) => {
          coldResumeResolve = () => {
            this.state = 'running';
            resolve();
          };
        });
      };
      try {
        // 4a) 试射时 resume 与解码均未完成
        emit('touchstart');
        const ctx4 = FakeAudioContext.instances[0]!;
        expect(ctx4.state).toBe('suspended');
        audio4.playPracticeShot('rivet_rifle', 0.15);
        await vi.advanceTimersByTimeAsync(60);
        coldResumeResolve!();
        await waitForMicro(() => audio4.isUnlocked() && (shotResolvers.get('sfx_shot_rivet')?.length ?? 0) > 0);
        const beforeShots = ctx4.sources.length;
        holdKeys.clear();
        const rivetList = shotResolvers.get('sfx_shot_rivet') ?? [];
        while (rivetList.length > 0) rivetList.shift()!({ duration: 0.22 } as AudioBuffer);
        await waitForMicro(() => ctx4.sources.slice(beforeShots).some((s) => s.buffer?.duration === 0.22));
        expect(ctx4.sources.slice(beforeShots).filter((s) => s.buffer?.duration === 0.22)).toHaveLength(1);
        audio4.dispose();

        // 4b) 枪声在 10ms 提前解码完毕，20ms 试射时 ctx 仍在 suspended，60ms resume 完成后照样补播一次
        FakeAudioContext.instances = [];
        holdKeys.clear();
        coldResumeResolve = null;
        const audio4b = new AudioEngine({ bgmVolume: 0, sfxVolume: 0.9, voiceVolume: 0, hapticsEnabled: false, ecoMode: false });
        emit('touchstart');
        const ctx4b = FakeAudioContext.instances[0]!;
        await vi.advanceTimersByTimeAsync(10);
        await waitForMicro(() => audio4b.getCachedBufferKeys().includes('sfx_shot_rivet'));
        expect(ctx4b.state).toBe('suspended');
        await vi.advanceTimersByTimeAsync(10);
        audio4b.playPracticeShot('rivet_rifle', -0.2);
        await vi.advanceTimersByTimeAsync(40);
        const beforeShots4b = ctx4b.sources.length;
        coldResumeResolve!();
        await waitForMicro(() => audio4b.isUnlocked() && ctx4b.sources.slice(beforeShots4b).some((s) => s.buffer?.duration === 0.22));
        expect(ctx4b.sources.slice(beforeShots4b).filter((s) => s.buffer?.duration === 0.22)).toHaveLength(1);
        audio4b.dispose();
      } finally {
        FakeAudioContext.prototype.resume = origResume;
        FakeAudioContext.initialState = 'running';
      }

      // 5) P2-4（按资源键精确控制解码）：静音再快速取消静音作废精确 sfx_shot_rivet 旧补播，并验证目标回调真实执行完毕
      FakeAudioContext.instances = [];
      shotResolvers.clear();
      holdKeys = new Set<string>(['sfx_shot_rivet']);
      const audio5 = new AudioEngine({ bgmVolume: 0, sfxVolume: 0.9, voiceVolume: 0.85, hapticsEnabled: false, ecoMode: false });
      audio5.unlock(true);
      await waitForMicro(() => audio5.isUnlocked() && (shotResolvers.get('sfx_shot_rivet')?.length ?? 0) === 1);
      const ctx5 = FakeAudioContext.instances[0]!;
      const beforeMutedShot = ctx5.sources.length;
      audio5.playPracticeShot('rivet_rifle', 0);
      const rivetPromise = (audio5 as unknown as { loadingPromises: Map<string, Promise<AudioBuffer | null>> }).loadingPromises.get('sfx_shot_rivet');
      expect(rivetPromise).toBeDefined();
      let rivetSettled = false;
      void rivetPromise!.finally(() => {
        rivetSettled = true;
      });
      audio5.updateSettings({ bgmVolume: 0, sfxVolume: 0, voiceVolume: 0.85, hapticsEnabled: false, ecoMode: false });
      audio5.updateSettings({ bgmVolume: 0, sfxVolume: 0.9, voiceVolume: 0.85, hapticsEnabled: false, ecoMode: false });
      shotResolvers.get('sfx_shot_rivet')!.shift()!({ duration: 0.25 } as AudioBuffer);
      await waitForMicro(() => rivetSettled && audio5.getCachedBufferKeys().includes('sfx_shot_rivet'));
      await Promise.resolve();
      expect(ctx5.sources.slice(beforeMutedShot).filter((s) => s.buffer?.duration === 0.25)).toHaveLength(0);

      // P2-3b：静音 SFX 仅停止 sfx 通道振荡器，保留正在发声的 voiceBus 语音提示音振荡器
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      audio5.triggerVoice('eng_start');
      await waitForMicro(() => audio5.getDebugState().voiceState === 'playing');
      const voiceOscs = ctx5.oscillators.slice();
      expect(voiceOscs.length).toBe(2);
      audio5.consumeEvents([{ type: 'squad_damaged', x: 0, z: 0, lost: 4, shielded: false }]);
      const sfxOscs = ctx5.oscillators.slice(voiceOscs.length);
      expect(sfxOscs.length).toBeGreaterThan(0);
      audio5.updateSettings({ bgmVolume: 0, sfxVolume: 0, voiceVolume: 0.85, hapticsEnabled: false, ecoMode: false });
      for (const osc of sfxOscs) expect(osc.stoppedImmediately).toBe(true);
      for (const osc of voiceOscs) expect(osc.stoppedImmediately).toBe(false);
      expect(audio5.getDebugState().activeOscillatorCount).toBe(voiceOscs.length);
      audio5.dispose();

      // 6) P2-2：旧上下文的迟到解码回调绝不得删除新上下文的同名 pendingSfxReplays 标记，防止同帧重复补播
      FakeAudioContext.instances = [];
      shotResolvers.clear();
      holdKeys = new Set<string>(['sfx_paper_rip']);
      FakeAudioContext.prototype.decodeAudioData = function (arr?: ArrayBuffer) {
        const key = decodeKeyOf(arr);
        if (holdKeys.has(key)) {
          return new Promise<AudioBuffer>((resolve) => {
            const list = shotResolvers.get(key) ?? [];
            list.push(resolve);
            shotResolvers.set(key, list);
          });
        }
        return Promise.resolve({ duration: 40.0 } as AudioBuffer);
      };
      const audio6 = new AudioEngine(mixSettings);
      audio6.unlock(true);
      await waitForMicro(() => audio6.isUnlocked() && (shotResolvers.get('sfx_paper_rip')?.length ?? 0) === 1);
      audio6.playPaperRip();
      const oldRipPromise = (audio6 as unknown as { loadingPromises: Map<string, Promise<AudioBuffer | null>> }).loadingPromises.get('sfx_paper_rip')!;
      let oldRipSettled = false;
      void oldRipPromise.finally(() => {
        oldRipSettled = true;
      });
      const oldRipResolve = shotResolvers.get('sfx_paper_rip')!.shift()!;
      // 触发停钟重建出 ctx6New，并在新上下文发起新的 sfx_paper_rip 补播
      await vi.advanceTimersByTimeAsync(950);
      emit('pointerdown');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && (shotResolvers.get('sfx_paper_rip')?.length ?? 0) === 1);
      const ctx6New = FakeAudioContext.instances[1]!;
      audio6.playPaperRip();
      const pendingMap = (audio6 as unknown as { pendingSfxReplays: Map<string, number> }).pendingSfxReplays;
      const newRipToken = pendingMap.get('sfx_paper_rip');
      expect(newRipToken).toBeDefined();
      // 显式等待旧解码回调完整执行完毕，并直接断言新令牌未被旧回调删除
      oldRipResolve({ duration: 0.31 } as AudioBuffer);
      await waitForMicro(() => oldRipSettled);
      await Promise.resolve();
      await Promise.resolve();
      expect(pendingMap.get('sfx_paper_rip')).toBe(newRipToken);
      // 再次发起 playPaperRip() 必须被尚存的新令牌去重，最终仅播放 1 次
      audio6.playPaperRip();
      const beforeNewRip = ctx6New.sources.length;
      shotResolvers.get('sfx_paper_rip')!.shift()!({ duration: 0.31 } as AudioBuffer);
      await waitForMicro(() => ctx6New.sources.slice(beforeNewRip).some((s) => s.buffer?.duration === 0.31));
      await Promise.resolve();
      expect(ctx6New.sources.slice(beforeNewRip).filter((s) => s.buffer?.duration === 0.31)).toHaveLength(1);
      audio6.dispose();

      // 7) P2-3 + Round 5 P2-1（纯字幕兜底与加载失败均不错误压低 BGM Ducking）
      FakeAudioContext.instances = [];
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      const audio7 = new AudioEngine({ bgmVolume: 0.8, sfxVolume: 0.9, voiceVolume: 0, hapticsEnabled: false, ecoMode: false });
      audio7.unlock(true);
      await waitForMicro(() => audio7.getDebugState().activeBgmKey === 'bgm_map');
      audio7.triggerVoice('eng_start');
      expect(audio7.getDebugState().voiceState).toBe('playing');
      await vi.advanceTimersByTimeAsync(950);
      emit('touchstart');
      await waitForMicro(() => FakeAudioContext.instances.length === 2 && audio7.getDebugState().activeBgmKey === 'bgm_map');
      expect((audio7 as unknown as { duckGain: { gain: FakeGainParam } }).duckGain.gain.value).toBe(1);
      audio7.dispose();

      // 7b) 连续剧情第二句解码失败进入纯字幕兜底 -> 立刻恢复 Duck=1.0；
      // 切后台停留 10s + 重复 blur/pagehide 不消耗字幕也不覆盖剩余时长，pendingVoicePlayback 保持 null，回前台按剩余时长完整展示
      FakeAudioContext.instances = [];
      FakeAudioContext.prototype.decodeAudioData = function (arr?: ArrayBuffer) {
        const key = decodeKeyOf(arr);
        if (key === 'voice_squad_victory') return Promise.reject(new Error('decode error'));
        return Promise.resolve({ duration: 40.0 } as AudioBuffer);
      };
      const subtitles7b: Array<string | null> = [];
      const audio7b = new AudioEngine(mixSettings, (sub) => subtitles7b.push(sub?.id ?? null));
      audio7b.unlock(true);
      await waitForMicro(() => audio7b.getDebugState().activeBgmKey === 'bgm_map');
      audio7b.triggerVoice('route01_boss_defeat');
      audio7b.triggerVoice('squad_victory');
      await waitForMicro(() => audio7b.getDebugState().voiceState === 'playing');
      const ctx7b = FakeAudioContext.instances[0]!;
      const duck7b = (audio7b as unknown as { duckGain: { gain: FakeGainParam } }).duckGain.gain;
      expect(duck7b.value).toBeCloseTo(0.42, 4);
      const firstStory7b = ctx7b.sources.find((s) => !s.loop && !s.stopped && (s.buffer?.duration ?? 0) > 10)!;
      firstStory7b.onended?.();
      await waitForMicro(() => audio7b.getDebugState().activeVoiceLineId === 'squad_victory' && audio7b.getDebugState().voiceState === 'playing');
      expect(duck7b.calls.at(-1)?.v).toBe(1.0);
      // 展示 500ms 后切后台停留 10s，期间叠加重复 blur/pagehide，不得消耗字幕或覆盖已存剩余时长
      await vi.advanceTimersByTimeAsync(500);
      hidden = true;
      emit('visibilitychange');
      expect(audio7b.getDebugState().pendingVoiceLineId).toBeNull();
      expect(audio7b.getDebugState().voiceState).toBe('paused_bg');
      await vi.advanceTimersByTimeAsync(5000);
      emit('blur');
      emit('pagehide');
      await vi.advanceTimersByTimeAsync(5000);
      expect(audio7b.getDebugState().activeVoiceLineId).toBe('squad_victory');
      expect(audio7b.getDebugState().pendingVoiceLineId).toBeNull();
      // 返回前台后恢复剩余约 3.55s 倒计时，Duck 保持 1.0；停钟重建与 BFCache pageshow 同样保持 1.0、不丢字幕且不重复派发 onSubtitle（避免重复写入暂停页无线电记录）
      hidden = false;
      emit('visibilitychange');
      expect(audio7b.getDebugState().voiceState).toBe('playing');
      expect(audio7b.getDebugState().activeVoiceLineId).toBe('squad_victory');
      expect(duck7b.calls.at(-1)?.v).toBe(1.0);
      emit('blur');
      emit('focus');
      emit('pagehide');
      const persistedShow = new Event('pageshow') as Event & { persisted?: boolean };
      persistedShow.persisted = true;
      listeners.get('pageshow')?.forEach((fn) => fn(persistedShow));
      expect(subtitles7b.filter((id) => id === 'squad_victory')).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(950);
      emit('touchstart');
      await waitForMicro(() => FakeAudioContext.instances.length === 2);
      expect((audio7b as unknown as { duckGain: { gain: FakeGainParam } }).duckGain.gain.value).toBe(1);
      expect(audio7b.getDebugState().activeVoiceLineId).toBe('squad_victory');
      expect(subtitles7b.filter((id) => id === 'squad_victory')).toHaveLength(1);
      // 剩余约 2.6s 尚未超时，再经过 1500ms 仍在展示，再经过 1500ms 才自然结束
      await vi.advanceTimersByTimeAsync(1500);
      expect(audio7b.getDebugState().activeVoiceLineId).toBe('squad_victory');
      await vi.advanceTimersByTimeAsync(1500);
      expect(audio7b.getDebugState().voiceState).toBe('idle');
      expect(subtitles7b.filter((id) => id === 'squad_victory')).toHaveLength(1);
      expect(subtitles7b.at(-1)).toBeNull();
      audio7b.dispose();

      // 7c) Round 6 P2-1 场景 1 & 2：
      //  (a) 关闭语音（voiceVolume=0，无 AudioContext）两句连续剧情后台停留 20s，两句均不消耗，回前台逐句完整播完；
      //  (b) 第一句加载失败进入纯字幕 + 第二句排队，期间发生 interrupted 停留 15s，不提前推进至第二句，恢复后顺序衔接。
      FakeAudioContext.instances = [];
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      const audio7cMute = new AudioEngine({ bgmVolume: 0, sfxVolume: 0, voiceVolume: 0, hapticsEnabled: false, ecoMode: false });
      audio7cMute.triggerVoice('route01_boss_defeat');
      audio7cMute.triggerVoice('squad_victory');
      expect(audio7cMute.getDebugState().activeVoiceLineId).toBe('route01_boss_defeat');
      expect((audio7cMute as unknown as { storyVoiceQueue: string[] }).storyVoiceQueue).toEqual(['squad_victory']);
      expect(audio7cMute.getDebugState().playedVoiceLogLength).toBe(1);
      await vi.advanceTimersByTimeAsync(400);
      hidden = true;
      emit('visibilitychange');
      await vi.advanceTimersByTimeAsync(20000);
      expect(audio7cMute.getDebugState().activeVoiceLineId).toBe('route01_boss_defeat');
      expect((audio7cMute as unknown as { storyVoiceQueue: string[] }).storyVoiceQueue).toEqual(['squad_victory']);
      expect(audio7cMute.getDebugState().playedVoiceLogLength).toBe(1);
      expect(audio7cMute.getDebugState().pendingVoiceLineId).toBeNull();
      hidden = false;
      emit('visibilitychange');
      expect(audio7cMute.getDebugState().voiceState).toBe('playing');
      expect(audio7cMute.getDebugState().activeVoiceLineId).toBe('route01_boss_defeat');
      await vi.advanceTimersByTimeAsync(9000);
      expect(audio7cMute.getDebugState().activeVoiceLineId).toBe('squad_victory');
      await vi.advanceTimersByTimeAsync(9000);
      expect(audio7cMute.getDebugState().voiceState).toBe('idle');
      audio7cMute.dispose();

      FakeAudioContext.instances = [];
      FakeAudioContext.prototype.decodeAudioData = function (arr?: ArrayBuffer) {
        const key = decodeKeyOf(arr);
        if (key === 'voice_route01_boss_defeat') return Promise.reject(new Error('decode error'));
        return Promise.resolve({ duration: 40.0 } as AudioBuffer);
      };
      const audio7cInt = new AudioEngine(mixSettings);
      audio7cInt.unlock(true);
      await waitForMicro(() => audio7cInt.getDebugState().activeBgmKey === 'bgm_map');
      audio7cInt.triggerVoice('route01_boss_defeat');
      audio7cInt.triggerVoice('squad_victory');
      await waitForMicro(() => audio7cInt.getDebugState().activeVoiceLineId === 'route01_boss_defeat' && audio7cInt.getDebugState().voiceState === 'playing');
      const ctx7c = FakeAudioContext.instances[0]!;
      await vi.advanceTimersByTimeAsync(300);
      ctx7c.state = 'interrupted';
      ctx7c.onstatechange?.();
      expect(audio7cInt.getDebugState().pendingVoiceLineId).toBeNull();
      expect(audio7cInt.getDebugState().voiceState).toBe('waiting_resume');
      await vi.advanceTimersByTimeAsync(15000);
      // 15 秒系统中断期间绝不提前推进到第二句 squad_victory
      expect(audio7cInt.getDebugState().activeVoiceLineId).toBe('route01_boss_defeat');
      expect((audio7cInt as unknown as { storyVoiceQueue: string[] }).storyVoiceQueue).toEqual(['squad_victory']);
      expect(audio7cInt.getDebugState().playedVoiceLogLength).toBe(1);
      ctx7c.state = 'running';
      ctx7c.onstatechange?.();
      expect(audio7cInt.getDebugState().voiceState).toBe('playing');
      expect(audio7cInt.getDebugState().activeVoiceLineId).toBe('route01_boss_defeat');
      await vi.advanceTimersByTimeAsync(9000);
      await waitForMicro(() => audio7cInt.getDebugState().activeVoiceLineId === 'squad_victory');
      expect(audio7cInt.getDebugState().activeVoiceLineId).toBe('squad_victory');
      audio7cInt.dispose();
    } finally {
      FakeAudioContext.initialState = 'running';
      FakeAudioContext.prototype.decodeAudioData = origDecode;
      vi.useRealTimers();
    }
  });
});
