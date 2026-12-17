export type DomainId =
  | 'domain-01-logistics'
  | 'domain-02-energy'
  | 'domain-03-assembly'
  | 'domain-04-ecology'
  | 'domain-05-hazard'
  | 'domain-06-medical'
  | 'domain-07-culture'
  | 'domain-08-finance'
  | 'domain-09-singularity'
  | 'domain-10-sandbox';

export type SquadId =
  | 'engineers'
  | 'couriers'
  | 'electricians'
  | 'machinists'
  | 'agronomists'
  | 'firefighters'
  | 'medics'
  | 'artisans'
  | 'actuaries';

export type WeaponId =
  | 'rivet_rifle'
  | 'dual_pulse'
  | 'overload_gatling'
  | 'breach_shotgun'
  | 'micro_missiles'
  | 'arc_coil'
  | 'sonic_cannon';

export type TriggerEventKind =
  | 'onBlueGate'
  | 'onGateFlipped'
  | 'onLaneSwitch'
  | 'onCrateOrHazardBroken'
  | 'onSquadPromoteOrLoss'
  | 'onEliteKilled';

export type BlueprintArchetype = 'turret' | 'dash' | 'mech';

export interface DomainPalette {
  skyTop: string;
  skyBottom: string;
  fog: string;
  sunLight: string;
  hemiSky: string;
  hemiGround: string;
  road: string;
  curb: string;
  rail: string;
  cliff: string;
  foliage: string;
  accent: string;
}

export interface DomainDef {
  id: DomainId;
  order: number;
  name: string;
  subtitle: string;
  archonCode: string;
  archonTitle: string;
  summary: string;
  mechanicTag: string;
  unlocksSquadId?: SquadId;
  implemented: boolean;
  /** 3D 沙盘世界地图上的归一化位置（x, z） */
  mapPos: [number, number];
  prerequisites: DomainId[];
  palette: DomainPalette;
}

export interface SquadDef {
  id: SquadId;
  code: string;
  name: string;
  roleTag: string;
  archetype: BlueprintArchetype;
  weaponId: WeaponId;
  passiveName: string;
  passiveDesc: string;
  implemented: boolean;
  unlockedByDefault: boolean;
  primaryColor: string;
  accentColor: string;
  baseMoveSpeed: number;
  baseTroops: number;
  mechThreshold: number;
  gateChargeBonus: number;
  crateDamageBonus: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortTag: string;
  damage: number;
  fireInterval: number;
  projectileSpeed: number;
  pellets: number;
  spread: number;
  pierce: number;
  color: string;
  homing?: boolean;
}

export interface BlueprintDef {
  id: string;
  name: string;
  shortEffect: string;
  detail: string;
  archetype: BlueprintArchetype;
  rarity: 'common' | 'rare' | 'epic';
  trigger?: TriggerEventKind;
  maxStacks: number;
}

export interface VoiceLineDef {
  id: string;
  speaker: 'omni' | 'route01' | 'volt02' | 'omni99' | 'engineers' | 'couriers' | 'electricians' | 'tieshu' | 'sunian';
  speakerName: string;
  text: string;
  priority: number;
  cooldownSec: number;
}
