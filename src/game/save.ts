export interface SaveData {
  version: number;
  unlocked: number;
  stars: Record<number, number>;
  best: Record<number, number>;
  totalScore: number;
  muted: boolean;
  haptics: boolean;
}

const KEY = 'deflect.save.v1';

const DEFAULT: SaveData = {
  version: 1,
  unlocked: 1,
  stars: {},
  best: {},
  totalScore: 0,
  muted: false,
  haptics: true,
};

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      ...DEFAULT,
      ...parsed,
      stars: { ...(parsed.stars ?? {}) },
      best: { ...(parsed.best ?? {}) },
    };
  } catch {
    return { ...DEFAULT };
  }
}

export function persist(save: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* storage can be blocked in private mode — the game still works */
  }
}

export function totalStars(save: SaveData): number {
  let n = 0;
  for (const k in save.stars) n += save.stars[k] ?? 0;
  return n;
}

export function resetSave(): SaveData {
  const fresh = { ...DEFAULT, stars: {}, best: {} };
  persist(fresh);
  return fresh;
}
