/** Réglages graphiques (persistés). Modifiables à chaud depuis le panneau de performance. */
export interface QualitySettings {
  renderScale: number;            // 0.5 .. 1 (multiplie la résolution)
  shadows: 'off' | 'low' | 'high';
  fogLayers: 1 | 2 | 4;
  lampLights: 0 | 3;              // lumières dynamiques des réverbères la nuit
  antialias: boolean;             // nécessite un redémarrage
  maxFps: 0 | 30 | 60;            // 0 = illimité (synchro écran)
}

const KEY = 'aeronautes.quality';
export const DEFAULT_QUALITY: QualitySettings = { renderScale: 1, shadows: 'low', fogLayers: 2, lampLights: 3, antialias: true, maxFps: 0 };

export function loadQuality(): QualitySettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_QUALITY, ...(JSON.parse(raw) as Partial<QualitySettings>) };
  } catch { /* réglages corrompus : valeurs par défaut */ }
  return { ...DEFAULT_QUALITY };
}

export function saveQuality(q: QualitySettings) {
  localStorage.setItem(KEY, JSON.stringify(q));
}
