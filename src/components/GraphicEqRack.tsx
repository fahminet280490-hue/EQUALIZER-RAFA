import React, { useRef } from 'react';
import { GEOMETRIC_BAND_SPECS, ISO_BAND_LABELS } from '../dsp/constants';

interface GraphicEqRackProps {
  preAmpDb: number;
  bandGainsDb: number[];
  eqEnabled: boolean;
  bypassAll: boolean;
  activeBandIndex: number | null;
  onSelectBand: (index: number | null) => void;
  onChangePreAmp: (db: number) => void;
  onChangeBandGain: (index: number, db: number) => void;
  onResetAll: () => void;
}

interface VerticalFaderProps {
  label: string;
  subLabel?: string;
  valueDb: number;
  isAccent?: boolean;
  isSelected?: boolean;
  disabled?: boolean;
  onChange: (db: number) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

const VerticalFader: React.FC<VerticalFaderProps> = ({
  label,
  subLabel,
  valueDb,
  isAccent = false,
  isSelected = false,
  disabled = false,
  onChange,
  onFocus,
  onBlur,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);

  const updateFromClientY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const rawDb = 15 - t * 30;
    const stepped = Math.round(rawDb * 2) / 2; // 0.5 dB steps
    onChange(Math.max(-15, Math.min(15, stepped)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    onFocus?.();
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    updateFromClientY(e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(Math.min(15, Math.round((valueDb + 0.5) * 2) / 2));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(Math.max(-15, Math.round((valueDb - 0.5) * 2) / 2));
    } else if (e.key === '0' || e.key === 'Backspace') {
      e.preventDefault();
      onChange(0);
    }
  };

  // Normalized 0..1 from top (+15 dB) to bottom (-15 dB)
  const norm = (15 - valueDb) / 30;
  const zeroPct = 50;
  const thumbPct = norm * 100;
  const fillTop = Math.min(zeroPct, thumbPct);
  const fillHeight = Math.abs(thumbPct - zeroPct);

  return (
    <div
      className={`flex flex-col items-center py-2 px-0.5 rounded transition-colors ${
        isSelected ? 'bg-[#18202C]' : 'hover:bg-[#141A24]'
      }`}
    >
      <span
        className={`text-[11px] font-mono mb-2 h-4 leading-4 ${
          disabled
            ? 'text-slate-600'
            : Math.abs(valueDb) > 0.05
            ? isAccent
              ? 'text-amber-400 font-semibold'
              : 'text-cyan-300 font-semibold'
            : 'text-slate-500'
        }`}
      >
        {valueDb > 0 ? `+${valueDb.toFixed(1)}` : valueDb.toFixed(1)}
      </span>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={`${label} gain in decibels`}
        aria-valuemin={-15}
        aria-valuemax={15}
        aria-valuenow={valueDb}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => !disabled && onChange(0)}
        onKeyDown={handleKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
        className="relative w-8 h-44 flex items-center justify-center cursor-ns-resize touch-none select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
        title="Drag to adjust · Double-click to reset to 0.0 dB"
      >
        {/* Rail */}
        <div className="relative w-1.5 h-full bg-[#0A0D12] border border-[#242E3E] rounded-sm overflow-hidden">
          {/* Center 0 dB tick */}
          <div className="absolute left-0 right-0 top-1/2 h-px bg-slate-500/60" />
          {/* Active excursion fill from 0 dB */}
          <div
            className={`absolute left-0 right-0 ${
              disabled
                ? 'bg-slate-700'
                : isAccent
                ? 'bg-amber-500'
                : 'bg-cyan-500'
            }`}
            style={{
              top: `${fillTop}%`,
              height: `${fillHeight}%`,
            }}
          />
        </div>

        {/* Side scale ticks */}
        <div className="pointer-events-none absolute inset-y-0 left-1 flex flex-col justify-between py-0.5">
          {[0, 1, 2, 3, 4].map((t) => (
            <span key={t} className="w-1 h-px bg-slate-700" />
          ))}
        </div>

        {/* Precision hardware fader cap */}
        <div
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-3.5 rounded-[2px] border flex items-center justify-center ${
            disabled
              ? 'bg-slate-800 border-slate-700'
              : isSelected
              ? 'bg-amber-400 border-amber-200 shadow-sm'
              : isAccent
              ? 'bg-amber-500 border-amber-200'
              : 'bg-[#2B3547] border-slate-400/60 hover:border-cyan-300'
          }`}
          style={{ top: `${thumbPct}%` }}
        >
          <span className="w-3.5 h-px bg-[#0A0D12]/80" />
        </div>
      </div>

      <span
        className={`mt-2 text-[11px] font-mono font-medium whitespace-nowrap ${
          isSelected ? 'text-amber-400' : isAccent ? 'text-amber-300' : 'text-slate-300'
        }`}
      >
        {label}
      </span>
      {subLabel && (
        <span className="text-[10px] font-mono text-slate-500 whitespace-nowrap">{subLabel}</span>
      )}
    </div>
  );
};

export const GraphicEqRack: React.FC<GraphicEqRackProps> = ({
  preAmpDb,
  bandGainsDb,
  eqEnabled,
  bypassAll,
  activeBandIndex,
  onSelectBand,
  onChangePreAmp,
  onChangeBandGain,
  onResetAll,
}) => {
  const activeSpec = activeBandIndex !== null ? GEOMETRIC_BAND_SPECS[activeBandIndex] : null;

  return (
    <div className="border border-[#222B3A] bg-[#11161F] rounded-md overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-2.5 border-b border-[#1C2432]">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-medium text-slate-200">15-Band ISO 2/3-Octave Graphic Equalizer</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-400 font-mono">
            {activeSpec
              ? `Band ${activeSpec.index + 1} (${activeSpec.label} Hz) · Cutoffs ${Math.round(
                  activeSpec.lowCutoffHz
                )}–${Math.round(activeSpec.highCutoffHz)} Hz`
              : 'Double-click any fader to zero'}
          </span>
        </div>

        <button
          type="button"
          onClick={onResetAll}
          className="px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#171E2B] hover:bg-[#1E2738] border border-[#283345] rounded transition-colors whitespace-nowrap shrink-0"
        >
          Zero All Bands
        </button>
      </div>

      <div className="p-3 overflow-x-auto">
        <div className="min-w-[740px] flex items-stretch gap-2">
          {/* Pre-Amp / Input Gain Strip */}
          <div className="pr-3 mr-1 border-r border-[#222B3A] flex flex-col justify-center">
            <VerticalFader
              label="PRE"
              subLabel="Input"
              valueDb={preAmpDb}
              isAccent
              disabled={bypassAll}
              onChange={onChangePreAmp}
            />
          </div>

          {/* 15 ISO Bands */}
          <div className="flex-1 grid grid-cols-15 gap-0.5">
            {ISO_BAND_LABELS.map((label, idx) => (
              <VerticalFader
                key={label}
                label={label}
                subLabel="Hz"
                valueDb={bandGainsDb[idx]}
                isSelected={activeBandIndex === idx}
                disabled={bypassAll || !eqEnabled}
                onChange={(val) => onChangeBandGain(idx, val)}
                onFocus={() => onSelectBand(idx)}
                onBlur={() => onSelectBand(null)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
