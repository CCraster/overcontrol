import type { ActId, PlayableSquadId, StageId } from './campaign';
import type { VoiceId } from './voices';

interface StageVoices {
  start: VoiceId;
  squadStart?: Partial<Record<PlayableSquadId, VoiceId>>;
  intro: VoiceId;
  mid: VoiceId;
  entry: VoiceId;
  clear: VoiceId;
  squadClear?: Partial<Record<PlayableSquadId, VoiceId>>;
  /** 解放演出后半段接续的队友对白。 */
  followUp?: VoiceId;
}

export const STAGE_VOICES: Record<StageId, StageVoices> = {
  '1-1': {
    start: 'act1_1_start', intro: 'route01_intro_1_1', mid: 'act1_1_mid',
    entry: 'act1_1_elite_entry', clear: 'act1_1_clear',
  },
  '1-2': {
    start: 'act1_2_start', intro: 'route01_intro_1_2', mid: 'act1_2_mid',
    entry: 'act1_2_elite_entry', clear: 'act1_2_clear',
    squadStart: { couriers: 'act1_2_start_courier' },
    squadClear: { couriers: 'act1_2_clear_courier' },
  },
  '1-3': {
    start: 'eng_start', intro: 'route01_intro', mid: 'act1_3_mid',
    entry: 'route01_boss_entry', clear: 'route01_boss_defeat', followUp: 'squad_victory',
    squadStart: { couriers: 'act1_3_start_courier', electricians: 'act1_3_start_electrician' },
  },
  '2-1': {
    start: 'act2_1_start', intro: 'volt02_intro', mid: 'act2_1_mid',
    entry: 'act2_1_elite_entry', clear: 'act2_1_clear',
  },
  '2-2': {
    start: 'act2_2_start', intro: 'volt02_intro_2_2', mid: 'act2_2_mid',
    entry: 'act2_2_elite_entry', clear: 'act2_2_clear',
  },
  '2-3': {
    start: 'act2_3_start', intro: 'volt02_intro_2_3', mid: 'act2_3_mid',
    entry: 'volt02_boss_entry', clear: 'volt02_boss_defeat', followUp: 'act2_manifesto_victory',
  },
  '3-1': {
    start: 'act3_1_start', intro: 'omni99_intro', mid: 'act3_1_mid',
    entry: 'act3_1_elite_entry', clear: 'act3_1_clear',
  },
  '3-2': {
    start: 'act3_2_start', intro: 'omni99_intro_3_2', mid: 'act3_2_mid',
    entry: 'act3_2_elite_entry', clear: 'act3_2_clear',
  },
  '3-3': {
    start: 'act3_3_start', intro: 'omni99_intro_3_3', mid: 'act3_3_mid',
    entry: 'omni99_boss_entry', clear: 'omni99_epilogue',
  },
};

export function resolveStageStartVoice(stageId: StageId, squadId: PlayableSquadId) {
  const voices = STAGE_VOICES[stageId];
  return voices.squadStart?.[squadId] ?? voices.start;
}

export function resolveStageIntroVoice(stageId: StageId) {
  return STAGE_VOICES[stageId].intro;
}

export function resolveStageClearVoice(stageId: StageId, squadId: PlayableSquadId) {
  const voices = STAGE_VOICES[stageId];
  return voices.squadClear?.[squadId] ?? voices.clear;
}

export type CombatVoiceCue =
  | 'gate_flipped' | 'golden_gate' | 'heavy_loss' | 'player_defeat' | 'friendly_fire' | 'camera_broken';

export const ACT_COMBAT_VOICES: Record<ActId, Record<CombatVoiceCue, VoiceId>> = {
  act1: {
    gate_flipped: 'route01_gate_flipped', golden_gate: 'route01_golden_gate',
    heavy_loss: 'route01_nap_archived', player_defeat: 'route01_player_defeat',
    friendly_fire: 'route01_friendly_fire', camera_broken: 'route01_camera_broken',
  },
  act2: {
    gate_flipped: 'volt02_gate_flipped', golden_gate: 'volt02_golden_gate',
    heavy_loss: 'volt02_nap_archived', player_defeat: 'volt02_player_defeat',
    friendly_fire: 'volt02_friendly_fire', camera_broken: 'volt02_camera_broken',
  },
  act3: {
    gate_flipped: 'omni99_gate_flipped', golden_gate: 'omni99_golden_gate',
    heavy_loss: 'omni99_nap_archived', player_defeat: 'omni99_player_defeat',
    friendly_fire: 'omni99_friendly_fire', camera_broken: 'omni99_camera_broken',
  },
};
