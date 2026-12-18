import { ISO_BANDS_HZ } from './constants';

export interface BiquadCoefficients {
  centerHz: number;
  gainDb: number;
  qFactor: number;
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * 2/3-octave bandwidth expressed in octaves (~0.6667 oct) corresponds to Q ≈ 2.144
 * RBJ Peaking EQ with bandwidth compensation near Nyquist.
 */
export const TWO_THIRDS_OCTAVE_BW = 2 / 3;

export function calculateRbjPeakingCoefficients(
  centerHz: number,
  gainDb: number,
  sampleRate: number,
  bandwidthOctaves: number = TWO_THIRDS_OCTAVE_BW
): BiquadCoefficients {
  const clampedFreq = Math.min(centerHz, sampleRate * 0.475);
  const w0 = (2 * Math.PI * clampedFreq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);

  // Bandwidth compensation (matching BiquadDspEngine.kt RBJ formula)
  const sinhArg = (Math.LN2 / 2) * bandwidthOctaves * (w0 / Math.max(sinW0, 1e-6));
  const alpha = sinW0 * Math.sinh(sinhArg);
  const effectiveQ = sinW0 / (2 * Math.max(alpha, 1e-9));

  if (Math.abs(gainDb) < 1e-4) {
    return {
      centerHz,
      gainDb,
      qFactor: effectiveQ,
      b0: 1,
      b1: 0,
      b2: 0,
      a1: 0,
      a2: 0,
    };
  }

  const A = Math.pow(10, gainDb / 40);
  const a0 = 1 + alpha / A;

  const b0 = (1 + alpha * A) / a0;
  const b1 = (-2 * cosW0) / a0;
  const b2 = (1 - alpha * A) / a0;
  const a1 = (-2 * cosW0) / a0;
  const a2 = (1 - alpha / A) / a0;

  return {
    centerHz,
    gainDb,
    qFactor: effectiveQ,
    b0,
    b1,
    b2,
    a1,
    a2,
  };
}

export function computeAllBandCoefficients(
  bandGainsDb: number[],
  sampleRate = 48000
): BiquadCoefficients[] {
  return ISO_BANDS_HZ.map((hz, i) =>
    calculateRbjPeakingCoefficients(hz, bandGainsDb[i] ?? 0, sampleRate)
  );
}

/**
 * Evaluates exact magnitude response in dB at frequency f (Hz)
 * for a biquad section: H(z) = (b0 + b1*z^-1 + b2*z^-2) / (1 + a1*z^-1 + a2*z^-2)
 */
export function evaluateBiquadMagnitudeDb(
  coeff: BiquadCoefficients,
  freqHz: number,
  sampleRate = 48000
): number {
  const w = (2 * Math.PI * freqHz) / sampleRate;
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cos2W = Math.cos(2 * w);
  const sin2W = Math.sin(2 * w);

  const numRe = coeff.b0 + coeff.b1 * cosW + coeff.b2 * cos2W;
  const numIm = -coeff.b1 * sinW - coeff.b2 * sin2W;
  const denRe = 1 + coeff.a1 * cosW + coeff.a2 * cos2W;
  const denIm = -coeff.a1 * sinW - coeff.a2 * sin2W;

  const magSq = (numRe * numRe + numIm * numIm) / Math.max(denRe * denRe + denIm * denIm, 1e-18);
  return 10 * Math.log10(Math.max(magSq, 1e-18));
}

export function computeCompositeResponseCurve(
  bandGainsDb: number[],
  preAmpDb: number,
  eqEnabled: boolean,
  bypassAll: boolean,
  sampleRate = 48000,
  numPoints = 220
): { freqHz: number; db: number }[] {
  const coeffs = computeAllBandCoefficients(bandGainsDb, sampleRate);
  const points: { freqHz: number; db: number }[] = [];
  const fMin = 18;
  const fMax = 21000;
  const logMin = Math.log10(fMin);
  const logMax = Math.log10(fMax);

  for (let i = 0; i < numPoints; i++) {
    const t = i / (numPoints - 1);
    const freqHz = Math.pow(10, logMin + t * (logMax - logMin));
    let db = 0;
    if (!bypassAll) {
      db += preAmpDb;
      if (eqEnabled) {
        for (let b = 0; b < coeffs.length; b++) {
          db += evaluateBiquadMagnitudeDb(coeffs[b], freqHz, sampleRate);
        }
      }
    }
    points.push({ freqHz, db });
  }
  return points;
}

export function linearToDb(linear: number): number {
  if (linear <= 1e-7) return -120;
  return 20 * Math.log10(linear);
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}
