import { VOICE_MAP, VOICE_VARIANT_POOLS } from '../../content/voices';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../AudioEngine';

class FakeGainParam {
  value = 1;
  calls: Array<{ method: string; v?: number; t?: number }> = [];
  setValueAtTime(v: number, t = 0) {
    this.value = v;
    this.calls.push({ method: 'setValueAtTime', v, t });
  }
  setTargetAtTime(v: number, t = 0) {
    this.value = v;
    this.calls.push({ method: 'setTargetAtTime', v, t });
  }
  linearRampToValueAtTime(v: number, t = 0) {
    this.value = v;
    this.calls.push({ method: 'linearRampToValueAtTime', v, t });
  }
  exponentialRampToValueAtTime(v: number, t = 0) {
    this.value = v;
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

  connect() {}
  disconnect() {}
  start(when = 0, offset = 0) {
    this.startedAt = when;
    this.startedOffset = offset;
  }
  stop() {
    this.stopped = true;
  }
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: string = 'running';
  sampleRate = 48000;
  currentTime = 0;
  destination = {};
  onstatechange: (() => void) | null = null;
  suspendCalled = 0;
  resumeCalled = 0;
  closeCalled = 0;
  failNextResume = false;
  sources: FakeAudioBufferSourceNode[] = [];

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createGain() {
    return { gain: new FakeGainParam(), connect() {}, disconnect() {} };
  }
  createOscillator() {
    return {
      onended: null as (() => void) | null,
      type: 'sine',
      frequency: new FakeGainParam(),
      detune: new FakeGainParam(),
      connect() {},
      disconnect() {},
      start() {},
      stop() {},
    };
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
    return {
      threshold: new FakeGainParam(),
      knee: new FakeGainParam(),
      ratio: new FakeGainParam(),
      attack: new FakeGainParam(),
      release: new FakeGainParam(),
      connect() {},
      disconnect() {},
    };
  }
  createBuffer(_ch: number, len: number, sr: number) {
    return { duration: len / sr } as unknown as AudioBuffer;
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
      vi.fn(async () => ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(16),
      })),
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
});
