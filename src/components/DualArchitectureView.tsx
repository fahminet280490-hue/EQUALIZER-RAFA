import React from 'react';
import { DspState, GEOMETRIC_BAND_SPECS, ISO_BAND_LABELS } from '../dsp/constants';
import { computeAllBandCoefficients } from '../dsp/biquadMath';

interface DualArchitectureViewProps {
  dspState: DspState;
  sampleRate: number;
}

export const DualArchitectureView: React.FC<DualArchitectureViewProps> = ({
  dspState,
  sampleRate,
}) => {
  const coeffs = computeAllBandCoefficients(dspState.bandGainsDb, sampleRate);

  return (
    <div className="space-y-6">
      {/* Architecture Comparison Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Native Android DynamicsProcessingEngine */}
        <section className="border border-[#222B3A] bg-[#11161F] rounded-md p-6">
          <div className="flex items-baseline justify-between gap-4 pb-4 mb-4 border-b border-[#1C2432]">
            <h2 className="text-lg font-semibold text-slate-100">
              01. DynamicsProcessingEngine.kt
            </h2>
            <span className="text-xs font-mono text-cyan-300">API 28+ · Native HAL</span>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed mb-5">
            Delegates system-wide audio shaping to Android&apos;s hardware-accelerated{' '}
            <code className="font-mono text-cyan-300">android.media.audiofx.DynamicsProcessing</code>{' '}
            pipeline inside <code className="font-mono text-slate-200">EqualizerService</code>.
          </p>

          <dl className="space-y-3 text-xs border-t border-[#1C2432] pt-4">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-400">Pre-EQ Topology</dt>
              <dd className="font-mono text-slate-200 text-right">15-Band ISO 2/3-Octave · Geometric Cutoffs</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-400">Pre-Amp / Input Gain</dt>
              <dd className="font-mono text-slate-200 text-right">
                -15.0 to +15.0 dB (Active: {dspState.preAmpDb > 0 ? '+' : ''}
                {dspState.preAmpDb.toFixed(1)} dB)
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-400">Stereo Peak Limiter</dt>
              <dd className="font-mono text-slate-200 text-right">
                linkGroup = 0 · Thr {dspState.limiter.thresholdDb.toFixed(1)} dB · {dspState.limiter.ratio.toFixed(1)}:1
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-400">Session Binding</dt>
              <dd className="font-mono text-slate-200 text-right">
                ACTION_OPEN / CLOSE_AUDIO_EFFECT_CONTROL_SESSION · Session 0 fallback
              </dd>
            </div>
          </dl>
        </section>

        {/* Pure Kotlin BiquadDspEngine */}
        <section className="border border-[#222B3A] bg-[#11161F] rounded-md p-6">
          <div className="flex items-baseline justify-between gap-4 pb-4 mb-4 border-b border-[#1C2432]">
            <h2 className="text-lg font-semibold text-slate-100">
              02. BiquadDspEngine.kt + TestAudioGenerator.kt
            </h2>
            <span className="text-xs font-mono text-amber-300">Double Precision · Kotlin DSP</span>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed mb-5">
            Pure Kotlin 64-bit IEEE-754 software DSP engine executing 15 cascaded RBJ peaking biquads
            wired directly to <strong className="text-slate-100">Rafa DSP Audio</strong> for standalone metering.
          </p>

          <dl className="space-y-3 text-xs border-t border-[#1C2432] pt-4">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-400">Filter Structure</dt>
              <dd className="font-mono text-slate-200 text-right">
                Transposed Direct Form II · 2/3-Oct Bandwidth Comp
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-400">Limiter Detector</dt>
              <dd className="font-mono text-slate-200 text-right">
                Stereo-Linked Envelope Follower (Atk {dspState.limiter.attackMs.toFixed(1)} ms / Rel {dspState.limiter.releaseMs} ms)
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-400">Safety Ceiling</dt>
              <dd className="font-mono text-slate-200 text-right">
                tanh(x) Soft-Clip ({dspState.limiter.softClipCeiling ? 'Enabled' : 'Bypassed'})
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-400">Verification Loop</dt>
              <dd className="font-mono text-slate-200 text-right">
                AudioTrack PCM Float · Live OUT PEAK &amp; LIMIT GR
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Live 15-Band Geometric Cutoffs & Double-Precision Biquad Coefficients Table */}
      <section className="border border-[#222B3A] bg-[#11161F] rounded-md overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-[#1C2432]">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Live 15-Band Cutoff &amp; RBJ Coefficient Matrix
            </h3>
            <p className="text-xs text-slate-400">
              Real-time coefficients computed at {sampleRate} Hz from your active EQ fader settings
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">
            BW = 2/3 Oct · Transposed Direct Form II
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1C2432] bg-[#0D1219] text-slate-400 font-mono">
                <th className="py-2.5 px-4 font-medium">Band</th>
                <th className="py-2.5 px-3 font-medium text-right">Center (Hz)</th>
                <th className="py-2.5 px-3 font-medium text-right">Geometric Cutoffs (Hz)</th>
                <th className="py-2.5 px-3 font-medium text-right">Gain (dB)</th>
                <th className="py-2.5 px-3 font-medium text-right">Q Comp</th>
                <th className="py-2.5 px-3 font-medium text-right">b0</th>
                <th className="py-2.5 px-3 font-medium text-right">b1 / a1</th>
                <th className="py-2.5 px-3 font-medium text-right">b2</th>
                <th className="py-2.5 px-4 font-medium text-right">a2</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A2230] font-mono">
              {GEOMETRIC_BAND_SPECS.map((spec, idx) => {
                const c = coeffs[idx];
                const gain = dspState.bandGainsDb[idx];
                const isModified = Math.abs(gain) > 0.05;
                return (
                  <tr
                    key={spec.centerHz}
                    className="hover:bg-[#161D2A] transition-colors h-9"
                  >
                    <td className="px-4 text-slate-300 font-medium">
                      #{idx + 1} ({ISO_BAND_LABELS[idx]})
                    </td>
                    <td className="px-3 text-right text-slate-200">{spec.centerHz}</td>
                    <td className="px-3 text-right text-slate-400">
                      {spec.lowCutoffHz.toFixed(1)} – {spec.highCutoffHz.toFixed(1)}
                    </td>
                    <td
                      className={`px-3 text-right font-semibold ${
                        gain > 0.05
                          ? 'text-cyan-300'
                          : gain < -0.05
                          ? 'text-amber-300'
                          : 'text-slate-500'
                      }`}
                    >
                      {gain > 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)}
                    </td>
                    <td className="px-3 text-right text-slate-400">{c.qFactor.toFixed(3)}</td>
                    <td className={`px-3 text-right ${isModified ? 'text-slate-100' : 'text-slate-500'}`}>
                      {c.b0.toFixed(6)}
                    </td>
                    <td className={`px-3 text-right ${isModified ? 'text-slate-100' : 'text-slate-500'}`}>
                      {c.b1.toFixed(6)}
                    </td>
                    <td className={`px-3 text-right ${isModified ? 'text-slate-100' : 'text-slate-500'}`}>
                      {c.b2.toFixed(6)}
                    </td>
                    <td className={`px-4 text-right ${isModified ? 'text-slate-100' : 'text-slate-500'}`}>
                      {c.a2.toFixed(6)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
