// 自动由 scripts/generate-audio-assets.mjs 生成：精确 BGM 音乐循环周期（秒）
// 搭配 AudioEngine 的 AAC 23.22ms 编码引导偏移（loopStart/loopEnd），彻底消除 WebAudio 循环接缝停顿。
export const AAC_PRIMING_SEC = 1024 / 44100;

export const BGM_LOOP_SEC = {
  bgm_map: 20.425533,
  bgm_run: 32.000000,
  bgm_boss: 28.235283,
  bgm_dam_run: 30.476190,
  bgm_dam_boss: 27.042245,
  bgm_sanctuary_run: 30.967732,
  bgm_omni_boss: 34.782608,
} as const;
