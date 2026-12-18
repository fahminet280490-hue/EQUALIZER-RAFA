export const ISO_BANDS_HZ = [
  25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000,
] as const;

export const ISO_BAND_LABELS = [
  '25',
  '40',
  '63',
  '100',
  '160',
  '250',
  '400',
  '630',
  '1k',
  '1.6k',
  '2.5k',
  '4k',
  '6.3k',
  '10k',
  '16k',
] as const;

export interface BandCutoffSpec {
  index: number;
  centerHz: number;
  label: string;
  lowCutoffHz: number;
  highCutoffHz: number;
}

/**
 * Computes geometric-mean cutoff frequencies between adjacent ISO 2/3-octave bands,
 * matching DynamicsProcessingEngine.kt (API 28+ Pre-EQ band boundary calculation).
 */
export function computeGeometricCutoffs(): BandCutoffSpec[] {
  return ISO_BANDS_HZ.map((centerHz, index) => {
    const lowCutoffHz =
      index === 0 ? 16 : Math.sqrt(ISO_BANDS_HZ[index - 1] * centerHz);
    const highCutoffHz =
      index === ISO_BANDS_HZ.length - 1
        ? 22000
        : Math.sqrt(centerHz * ISO_BANDS_HZ[index + 1]);
    return {
      index,
      centerHz,
      label: ISO_BAND_LABELS[index],
      lowCutoffHz,
      highCutoffHz,
    };
  });
}

export const GEOMETRIC_BAND_SPECS = computeGeometricCutoffs();

export interface LimiterParams {
  enabled: boolean;
  thresholdDb: number; // -30.0 to 0.0 dB
  ratio: number; // 1.0 to 20.0 (20 = brickwall ∞:1)
  attackMs: number; // 0.1 to 50.0 ms
  releaseMs: number; // 10 to 500 ms
  postGainDb: number; // -12.0 to +12.0 dB
  softClipCeiling: boolean; // tanh safety ceiling
}

export type DspEngineMode = 'biquad' | 'dynamics';
export type RafaSignalType =
  | 'bass-groove'
  | 'pink-noise'
  | 'transient-drums'
  | 'log-sweep'
  | 'white-noise';

export interface DspState {
  bypassAll: boolean;
  eqEnabled: boolean;
  engineMode: DspEngineMode;
  preAmpDb: number; // -15.0 to +15.0 dB
  bandGainsDb: number[]; // 15 bands, -15.0 to +15.0 dB
  limiter: LimiterParams;
}

export interface EqPreset {
  id: string;
  name: string;
  category: 'Factory' | 'Custom';
  preAmpDb: number;
  bandGainsDb: number[];
  limiter: LimiterParams;
}

export const DEFAULT_LIMITER: LimiterParams = {
  enabled: true,
  thresholdDb: -1.5,
  ratio: 10.0,
  attackMs: 1.5,
  releaseMs: 80,
  postGainDb: 0.0,
  softClipCeiling: true,
};

export const DEFAULT_DSP_STATE: DspState = {
  bypassAll: false,
  eqEnabled: true,
  engineMode: 'biquad',
  preAmpDb: 0.0,
  bandGainsDb: new Array(15).fill(0),
  limiter: { ...DEFAULT_LIMITER },
};

export const FACTORY_PRESETS: EqPreset[] = [
  {
    id: 'flat-reference',
    name: 'Flat Reference',
    category: 'Factory',
    preAmpDb: 0,
    bandGainsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    limiter: { ...DEFAULT_LIMITER, thresholdDb: -1.0, ratio: 12.0, postGainDb: 0 },
  },
  {
    id: 'sub-bass-headroom',
    name: 'Sub-Bass Headroom',
    category: 'Factory',
    preAmpDb: -2.0,
    bandGainsDb: [4.5, 5.5, 4.0, 2.0, 0.5, -1.0, -1.5, 0, 0.5, 1.0, 1.5, 2.0, 2.5, 2.0, 1.5],
    limiter: {
      enabled: true,
      thresholdDb: -2.5,
      ratio: 14.0,
      attackMs: 0.8,
      releaseMs: 95,
      postGainDb: 1.5,
      softClipCeiling: true,
    },
  },
  {
    id: 'studio-vocal-clarity',
    name: 'Studio Vocal Presence',
    category: 'Factory',
    preAmpDb: -1.0,
    bandGainsDb: [-3.0, -2.0, -1.0, 0, -0.5, -1.5, -1.0, 1.0, 2.5, 3.5, 4.0, 3.0, 2.0, 2.5, 1.5],
    limiter: {
      enabled: true,
      thresholdDb: -3.0,
      ratio: 8.0,
      attackMs: 2.5,
      releaseMs: 110,
      postGainDb: 1.0,
      softClipCeiling: true,
    },
  },
  {
    id: 'loudness-master',
    name: 'Club Loudness + Limiter',
    category: 'Factory',
    preAmpDb: 3.5,
    bandGainsDb: [3.5, 4.5, 3.5, 1.5, 0, -1.5, -2.0, -1.0, 0.5, 1.5, 2.5, 3.5, 4.0, 3.5, 2.5],
    limiter: {
      enabled: true,
      thresholdDb: -6.0,
      ratio: 20.0,
      attackMs: 0.4,
      releaseMs: 65,
      postGainDb: 4.5,
      softClipCeiling: true,
    },
  },
  {
    id: 'warm-acoustic',
    name: 'Warm Mastering Tilt',
    category: 'Factory',
    preAmpDb: 0.5,
    bandGainsDb: [2.0, 2.5, 2.0, 1.5, 1.0, 0.5, 0, 0, -0.5, -1.0, -1.5, -1.0, 0.5, 1.5, 1.0],
    limiter: {
      enabled: true,
      thresholdDb: -2.0,
      ratio: 6.0,
      attackMs: 3.0,
      releaseMs: 140,
      postGainDb: 0.5,
      softClipCeiling: true,
    },
  },
];
