import { mulberry32 } from './util';

export type EnemyKind =
  | 'drifter' | 'shooter' | 'charger' | 'spinner' | 'tank'
  | 'lancer' | 'splitter' | 'boss';

export interface Biome {
  name: string;
  bg: string;
  bg2: string;
  accent: string;
  accent2: string;
  enemy: string;
  core: string;
  /** extra ambient layer flavour */
  motes: string;
}

export interface Wave {
  delay: number;
  type: EnemyKind;
  count: number;
  gap: number;
}

export interface LevelDef {
  index: number;
  name: string;
  biome: Biome;
  biomeIndex: number;
  local: number;
  waves: Wave[];
  boss: boolean;
  bossHp: number;
  /** 0..1 progression knob used for speeds and fire rates */
  difficulty: number;
}

export const BIOMES: Biome[] = [
  {
    name: 'NEBULA',
    bg: '#06030e',
    bg2: '#180a33',
    accent: '#a855f7',
    accent2: '#22d3ee',
    enemy: '#f472b6',
    core: '#c4b5fd',
    motes: '#7c3aed',
  },
  {
    name: 'CRYO',
    bg: '#020810',
    bg2: '#062a3f',
    accent: '#22d3ee',
    accent2: '#a5f3fc',
    enemy: '#38bdf8',
    core: '#a5f3fc',
    motes: '#0ea5e9',
  },
  {
    name: 'MAGMA',
    bg: '#0c0302',
    bg2: '#33100a',
    accent: '#f97316',
    accent2: '#fbbf24',
    enemy: '#fb7185',
    core: '#fdba74',
    motes: '#dc2626',
  },
  {
    name: 'VOID',
    bg: '#030109',
    bg2: '#0d0626',
    accent: '#8b5cf6',
    accent2: '#e879f9',
    enemy: '#a78bfa',
    core: '#d8b4fe',
    motes: '#6d28d9',
  },
  {
    name: 'SOLAR',
    bg: '#090600',
    bg2: '#2e1c03',
    accent: '#fbbf24',
    accent2: '#fef3c7',
    enemy: '#f59e0b',
    core: '#fde68a',
    motes: '#d97706',
  },
];

const NAMES = [
  'First Light', 'Drift', 'Tide', 'Shardfall', 'Pulse', 'Halo',
  'Static', 'Warp', 'Bloom', 'Cascade', 'Echo', 'Nebula Gate',
  'Cold Open', 'Frostbite', 'Rime', 'Glacier', 'Sleet', 'Whiteout',
  'Icefall', 'Permafrost', 'Hail', 'Crystal', 'Zero Point', 'Cryo Gate',
  'Ember', 'Kindling', 'Ashfall', 'Furnace', 'Cinder', 'Backdraft',
  'Molten', 'Inferno', 'Pyre', 'Sulfur', 'Caldera', 'Magma Gate',
  'Hollow', 'Null', 'Hush', 'Abyss', 'Whisper', 'Entropy',
  'Blackout', 'Collapse', 'Singularity', 'Umbra', 'Nightfall', 'Void Gate',
  'Corona', 'Flare', 'Apex', 'Zenith', 'Helios', 'Radiant',
  'Supernova', 'Ascendant', 'Aphelion', 'Solstice', 'Eclipse', 'Solar Gate',
];

export const LEVEL_COUNT = 60;

const WEIGHT: Record<EnemyKind, number> = {
  drifter: 3,
  shooter: 6,
  charger: 2,
  spinner: 2,
  tank: 1,
  lancer: 3,
  splitter: 3,
  boss: 0,
};

function weightedPick(pool: EnemyKind[], r: () => number): EnemyKind {
  const total = pool.reduce((n, k) => n + WEIGHT[k], 0);
  let t = r() * total;
  for (const k of pool) {
    t -= WEIGHT[k];
    if (t <= 0) return k;
  }
  return pool[pool.length - 1];
}

export function buildLevel(idx: number): LevelDef {
  const i = Math.max(1, Math.min(LEVEL_COUNT, idx));
  const biomeIndex = Math.floor((i - 1) / 12);
  const biome = BIOMES[biomeIndex];
  const local = (i - 1) % 12;
  const boss = i % 10 === 0;
  const difficulty = (i - 1) / (LEVEL_COUNT - 1);
  const r = mulberry32(i * 9176 + 137);
  const waves: Wave[] = [];

  if (boss) {
    waves.push({ delay: 1.1, type: 'boss', count: 1, gap: 0 });
    const adds = 2 + Math.floor(i / 15);
    for (let k = 0; k < adds; k++) {
      // escorts escalate from lone drifters to ranged support: something to
      // shoot at while the boss controls the space
      const kind: EnemyKind = i >= 30 && k % 3 === 2 ? 'lancer'
        : i >= 20 && k % 2 === 1 ? 'shooter'
          : 'drifter';
      waves.push({ delay: 9 + k * 6.5, type: kind, count: kind === 'drifter' ? 2 : 1, gap: 0.7 });
    }
    return {
      index: i,
      name: NAMES[i - 1],
      biome,
      biomeIndex,
      local,
      waves,
      boss: true,
      bossHp: 10 + Math.floor(i * 0.42),
      difficulty,
    };
  }

  // Every level opens with the loop the whole game is built on: a couple of
  // targets that can only die to deflected fire, and the shooters that supply
  // that fire. Without this, early levels have no ammo at all.
  let remaining = Math.min(42, 6 + Math.round(i * 1.02));
  waves.push({ delay: 1.0, type: 'drifter', count: 2, gap: 0.9 });
  remaining -= 2;
  waves.push({ delay: 3.1, type: 'shooter', count: 2, gap: 1.1 });
  remaining -= 2;

  const avail: EnemyKind[] = ['drifter', 'shooter'];
  if (i >= 5) avail.push('charger');
  if (i >= 7) avail.push('lancer');
  if (i >= 9) avail.push('spinner');
  if (i >= 11) avail.push('splitter');
  if (i >= 16) avail.push('tank');

  let drifters = 2;
  let t = 6.4;
  let guard = 0;

  while (remaining > 0 && guard++ < 24) {
    // drifters cannot be killed without ammo, so keep them a minority
    const pool = drifters > Math.ceil(remaining * 0.45)
      ? avail.filter((k) => k !== 'drifter')
      : avail;
    const kind = weightedPick(pool, r);

    let count: number;
    if (kind === 'drifter') count = 2 + Math.floor(r() * 2);
    else if (kind === 'tank' || kind === 'lancer') count = 1;
    else if (kind === 'charger') count = 1 + Math.floor(r() * 2);
    else count = 1 + Math.floor(r() * 2);
    count = Math.min(count, remaining);

    const base = kind === 'drifter' ? 0.5 : kind === 'tank' ? 1.7 : kind === 'lancer' ? 1.2 : 0.9;
    const gap = base * (1 - difficulty * 0.45);
    waves.push({ delay: t, type: kind, count, gap });
    if (kind === 'drifter') drifters += count;
    remaining -= count;
    t += (kind === 'drifter' ? 1.7 : 2.1) + r() * 1.0;

    // a pair of mutually-supporting shooters arrives as one beat
    if (i >= 13 && r() < 0.3 && remaining >= 2) {
      waves.push({ delay: t, type: i >= 22 && r() < 0.4 ? 'spinner' : 'shooter', count: 2, gap: 0.35 });
      remaining -= 2;
      t += 2.6 + r();
    }
  }

  return {
    index: i,
    name: NAMES[i - 1],
    biome,
    biomeIndex,
    local,
    waves,
    boss: false,
    bossHp: 0,
    difficulty,
  };
}

export function levelTitle(idx: number): string {
  return `${String(idx).padStart(2, '0')} · ${NAMES[idx - 1]}`;
}
