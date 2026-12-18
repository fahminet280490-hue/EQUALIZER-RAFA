import React from 'react';
import { LimiterParams } from '../dsp/constants';
import { DspTelemetry } from '../dsp/audioEngine';

interface LimiterAndMetersPanelProps {
  limiter: LimiterParams;
  bypassAll: boolean;
  telemetry: DspTelemetry;
  isPlaying: boolean;
  onChangeLimiter: (next: LimiterParams) => void;
}

function dbToMeterPct(db: number, minDb = -60, maxDb = 0): number {
  const clamped = Math.max(minDb, Math.min(maxDb, db));
  return ((clamped - minDb) / (maxDb - minDb)) * 100;
}

export const LimiterAndMetersPanel: React.FC<LimiterAndMetersPanelProps> = ({
  limiter,
  bypassAll,
  telemetry,
  isPlaying,
  onChangeLimiter,
}) => {
  const outPeakPct = isPlaying ? dbToMeterPct(telemetry.outPeakDb, -60, 0) : 0;
  const inPeakPct = isPlaying ? dbToMeterPct(telemetry.inPeakDb, -60, 0) : 0;
  const rmsLPct = isPlaying ? dbToMeterPct(telemetry.rmsLDb, -60, 0) : 0;
  const rmsRPct = isPlaying ? dbToMeterPct(telemetry.rmsRDb, -60, 0) : 0;
  const grPct = isPlaying ? Math.min(100, (telemetry.limitGrDb / 24) * 100) : 0;

  const isCeilingNear = isPlaying && telemetry.outPeakDb > -0.5;
  const isLimiting = isPlaying && telemetry.limitGrDb > 0.2;

  // Build SVG transfer curve (-36 dB to 0 dB input vs output)
  const buildTransferPath = () => {
    const pts: string[] = [];
    const minDb = -36;
    const maxDb = 0;
    const size = 120;
    for (let i = 0; i <= 36; i++) {
      const inDb = minDb + (i / 36) * (maxDb - minDb);
      let outDb = inDb;
      if (limiter.enabled && !bypassAll) {
        if (inDb > limiter.thresholdDb) {
          const over = inDb - limiter.thresholdDb;
          outDb = limiter.thresholdDb + over / Math.max(1, limiter.ratio);
        }
        outDb += limiter.postGainDb;
        if (limiter.softClipCeiling) {
          // Soft ceiling visualization near 0 dBFS
          const lin = Math.pow(10, outDb / 20);
          const clipped = Math.tanh(lin);
          outDb = 20 * Math.log10(Math.max(1e-6, clipped));
        }
      }
      const x = ((inDb - minDb) / (maxDb - minDb)) * size;
      const clampedOut = Math.max(minDb, Math.min(maxDb, outDb));
      const y = size - ((clampedOut - minDb) / (maxDb - minDb)) * size;
      pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Live OUT PEAK / LIMIT GR Telemetry Meters */}
      <div className="border border-[#222B3A] bg-[#11161F] rounded-md p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-slate-200">Output &amp; Limiter Metering</span>
          <span className="text-[11px] font-mono text-slate-400">
            {isCeilingNear ? (
              <span className="text-rose-400">▲ CEILING</span>
            ) : isLimiting ? (
              <span className="text-amber-400">● LIMITING</span>
            ) : isPlaying ? (
              <span className="text-emerald-400">● NOMINAL</span>
            ) : (
              <span>IDLE</span>
            )}
          </span>
        </div>

        <div className="space-y-3">
          {/* OUT PEAK */}
          <div>
            <div className="flex items-baseline justify-between text-xs mb-1">
              <span className="font-mono text-slate-400">OUT PEAK</span>
              <span
                className={`font-mono font-semibold ${
                  isCeilingNear ? 'text-rose-400' : 'text-cyan-300'
                }`}
              >
                {isPlaying && telemetry.outPeakDb > -90
                  ? `${telemetry.outPeakDb.toFixed(1)} dBFS`
                  : '-∞ dBFS'}
              </span>
            </div>
            <div className="h-2.5 bg-[#0A0D12] border border-[#222B3A] rounded-sm overflow-hidden">
              <div
                className={`h-full transition-[width] duration-75 ${
                  isCeilingNear ? 'bg-rose-500' : 'bg-cyan-500'
                }`}
                style={{ width: `${outPeakPct}%` }}
              />
            </div>
          </div>

          {/* LIMIT GR */}
          <div>
            <div className="flex items-baseline justify-between text-xs mb-1">
              <span className="font-mono text-slate-400">LIMIT GR</span>
              <span
                className={`font-mono font-semibold ${
                  isLimiting ? 'text-amber-400' : 'text-slate-400'
                }`}
              >
                {isPlaying && telemetry.limitGrDb > 0.05
                  ? `-${telemetry.limitGrDb.toFixed(1)} dB`
                  : '0.0 dB'}
              </span>
            </div>
            <div className="h-2.5 bg-[#0A0D12] border border-[#222B3A] rounded-sm overflow-hidden flex justify-end">
              <div
                className="h-full bg-amber-500 transition-[width] duration-75"
                style={{ width: `${grPct}%` }}
              />
            </div>
          </div>

          {/* IN PEAK & Stereo RMS */}
          <div className="pt-2 border-t border-[#1C2432] grid grid-cols-3 gap-2 text-[11px] font-mono">
            <div>
              <div className="text-slate-500">IN PEAK</div>
              <div className="text-slate-300">
                {isPlaying && telemetry.inPeakDb > -90
                  ? `${telemetry.inPeakDb.toFixed(1)} dB`
                  : '-∞'}
              </div>
              <div className="mt-1 h-1 bg-[#0A0D12] rounded-sm overflow-hidden">
                <div className="h-full bg-slate-400" style={{ width: `${inPeakPct}%` }} />
              </div>
            </div>
            <div>
              <div className="text-slate-500">RMS L</div>
              <div className="text-slate-300">
                {isPlaying && telemetry.rmsLDb > -90
                  ? `${telemetry.rmsLDb.toFixed(1)} dB`
                  : '-∞'}
              </div>
              <div className="mt-1 h-1 bg-[#0A0D12] rounded-sm overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: `${rmsLPct}%` }} />
              </div>
            </div>
            <div>
              <div className="text-slate-500">RMS R</div>
              <div className="text-slate-300">
                {isPlaying && telemetry.rmsRDb > -90
                  ? `${telemetry.rmsRDb.toFixed(1)} dB`
                  : '-∞'}
              </div>
              <div className="mt-1 h-1 bg-[#0A0D12] rounded-sm overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: `${rmsRPct}%` }} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Stereo-Linked Peak Limiter Rack */}
      <div className="border border-[#222B3A] bg-[#11161F] rounded-md p-4">
        <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#1C2432]">
          <div>
            <div className="text-xs font-medium text-slate-200">Stereo-Linked Peak Limiter</div>
            <div className="text-[11px] font-mono text-slate-500">linkGroup = 0 · Envelope Follower</div>
          </div>
          <button
            type="button"
            onClick={() => onChangeLimiter({ ...limiter, enabled: !limiter.enabled })}
            className={`px-3 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              limiter.enabled
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-[#171E2B] text-slate-400 border-[#283345]'
            }`}
          >
            {limiter.enabled ? 'Active' : 'Bypassed'}
          </button>
        </div>

        <div className="flex items-start gap-4 mb-4">
          {/* Transfer Function Plot */}
          <div className="shrink-0 w-[108px] h-[108px] bg-[#0A0D12] border border-[#222B3A] rounded p-1.5">
            <svg viewBox="0 0 120 120" className="w-full h-full overflow-visible">
              <line x1="0" y1="120" x2="120" y2="0" stroke="#243042" strokeDasharray="3 3" strokeWidth="1" />
              <line x1="0" y1="60" x2="120" y2="60" stroke="#18202D" strokeWidth="1" />
              <line x1="60" y1="0" x2="60" y2="120" stroke="#18202D" strokeWidth="1" />
              <path
                d={buildTransferPath()}
                fill="none"
                stroke={limiter.enabled && !bypassAll ? '#F59E0B' : '#64748B'}
                strokeWidth="2"
              />
            </svg>
          </div>

          {/* Quick Readouts */}
          <div className="flex-1 grid grid-cols-2 gap-y-2 gap-x-3 text-xs font-mono">
            <div>
              <div className="text-[10px] text-slate-500">THRESHOLD</div>
              <div className="text-amber-300 font-semibold">{limiter.thresholdDb.toFixed(1)} dB</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">RATIO</div>
              <div className="text-slate-200 font-semibold">
                {limiter.ratio >= 20 ? '∞ : 1' : `${limiter.ratio.toFixed(1)} : 1`}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">ATTACK / REL</div>
              <div className="text-slate-200">
                {limiter.attackMs.toFixed(1)} / {limiter.releaseMs.toFixed(0)} ms
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">POST-GAIN</div>
              <div className="text-cyan-300 font-semibold">
                {limiter.postGainDb > 0 ? '+' : ''}
                {limiter.postGainDb.toFixed(1)} dB
              </div>
            </div>
          </div>
        </div>

        {/* Sliders */}
        <div className="space-y-3 text-xs">
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-slate-400">Threshold</span>
              <span className="font-mono text-slate-200">{limiter.thresholdDb.toFixed(1)} dB</span>
            </div>
            <input
              type="range"
              min={-30}
              max={0}
              step={0.5}
              value={limiter.thresholdDb}
              onChange={(e) =>
                onChangeLimiter({ ...limiter, thresholdDb: parseFloat(e.target.value) })
              }
              className="dsp-slider-h w-full"
            />
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <span className="text-slate-400">Ratio</span>
              <span className="font-mono text-slate-200">
                {limiter.ratio >= 20 ? '20.0:1 (Brickwall)' : `${limiter.ratio.toFixed(1)}:1`}
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={20}
              step={0.5}
              value={limiter.ratio}
              onChange={(e) => onChangeLimiter({ ...limiter, ratio: parseFloat(e.target.value) })}
              className="dsp-slider-h w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-400">Attack</span>
                <span className="font-mono text-slate-200">{limiter.attackMs.toFixed(1)} ms</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={50}
                step={0.1}
                value={limiter.attackMs}
                onChange={(e) =>
                  onChangeLimiter({ ...limiter, attackMs: parseFloat(e.target.value) })
                }
                className="dsp-slider-h w-full"
              />
            </div>

            <div>
              <div className="flex justify-between mb-1">
                <span className="text-slate-400">Release</span>
                <span className="font-mono text-slate-200">{limiter.releaseMs.toFixed(0)} ms</span>
              </div>
              <input
                type="range"
                min={10}
                max={500}
                step={5}
                value={limiter.releaseMs}
                onChange={(e) =>
                  onChangeLimiter({ ...limiter, releaseMs: parseFloat(e.target.value) })
                }
                className="dsp-slider-h w-full"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <span className="text-slate-400">Post-Gain (Makeup)</span>
              <span className="font-mono text-slate-200">
                {limiter.postGainDb > 0 ? '+' : ''}
                {limiter.postGainDb.toFixed(1)} dB
              </span>
            </div>
            <input
              type="range"
              min={-12}
              max={12}
              step={0.5}
              value={limiter.postGainDb}
              onChange={(e) =>
                onChangeLimiter({ ...limiter, postGainDb: parseFloat(e.target.value) })
              }
              className="dsp-slider-h w-full"
            />
          </div>

          <div className="pt-2 border-t border-[#1C2432] flex items-center justify-between">
            <div>
              <div className="text-slate-300 font-medium">tanh Soft-Clip Safety Ceiling</div>
              <div className="text-[11px] text-slate-500">BiquadDspEngine output saturation guard</div>
            </div>
            <button
              type="button"
              onClick={() =>
                onChangeLimiter({ ...limiter, softClipCeiling: !limiter.softClipCeiling })
              }
              className={`px-3 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                limiter.softClipCeiling
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                  : 'bg-[#171E2B] text-slate-400 border-[#283345]'
              }`}
            >
              {limiter.softClipCeiling ? 'Enabled' : 'Off'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
