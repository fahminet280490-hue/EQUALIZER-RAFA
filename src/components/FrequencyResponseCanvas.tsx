import React, { useEffect, useRef, useState } from 'react';
import { ISO_BANDS_HZ, ISO_BAND_LABELS } from '../dsp/constants';
import { computeCompositeResponseCurve } from '../dsp/biquadMath';
import { rafaAudioEngine } from '../dsp/audioEngine';

interface FrequencyResponseCanvasProps {
  bandGainsDb: number[];
  preAmpDb: number;
  eqEnabled: boolean;
  bypassAll: boolean;
  isPlaying: boolean;
  activeBandIndex: number | null;
  onSelectBand: (index: number | null) => void;
  onChangeBandGain: (index: number, gainDb: number) => void;
}

const F_MIN = 18;
const F_MAX = 21000;
const DB_MIN = -18;
const DB_MAX = 18;

function freqToX(freq: number, width: number): number {
  const minLog = Math.log10(F_MIN);
  const maxLog = Math.log10(F_MAX);
  return ((Math.log10(freq) - minLog) / (maxLog - minLog)) * width;
}

function xToFreq(x: number, width: number): number {
  const minLog = Math.log10(F_MIN);
  const maxLog = Math.log10(F_MAX);
  const t = Math.max(0, Math.min(1, x / width));
  return Math.pow(10, minLog + t * (maxLog - minLog));
}

function dbToY(db: number, height: number): number {
  const clamped = Math.max(DB_MIN, Math.min(DB_MAX, db));
  return ((DB_MAX - clamped) / (DB_MAX - DB_MIN)) * height;
}

function yToDb(y: number, height: number): number {
  const t = Math.max(0, Math.min(1, y / height));
  return DB_MAX - t * (DB_MAX - DB_MIN);
}

export const FrequencyResponseCanvas: React.FC<FrequencyResponseCanvasProps> = ({
  bandGainsDb,
  preAmpDb,
  eqEnabled,
  bypassAll,
  isPlaying,
  activeBandIndex,
  onSelectBand,
  onChangeBandGain,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingBandRef = useRef<number | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ freq: number; db: number; x: number; y: number } | null>(null);

  useEffect(() => {
    let rafId = 0;
    const freqData = new Uint8Array(2048);

    const render = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const dpr = window.devicePixelRatio || 1;
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) {
        rafId = requestAnimationFrame(render);
        return;
      }

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const padLeft = 40;
      const padRight = 16;
      const padTop = 14;
      const padBottom = 26;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      ctx.clearRect(0, 0, width, height);

      // Background
      ctx.fillStyle = '#0D1219';
      ctx.fillRect(0, 0, width, height);

      // Horizontal dB Grid
      const dbLines = [-15, -10, -5, 0, 5, 10, 15];
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      for (const db of dbLines) {
        const y = padTop + dbToY(db, plotH);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.strokeStyle = db === 0 ? 'rgba(148, 163, 184, 0.35)' : 'rgba(148, 163, 184, 0.09)';
        ctx.lineWidth = db === 0 ? 1.2 : 1;
        ctx.stroke();

        ctx.fillStyle = db === 0 ? '#94A3B8' : '#475569';
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, padLeft - 8, y);
      }

      // Vertical ISO Band Frequency Grid
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let i = 0; i < ISO_BANDS_HZ.length; i++) {
        const f = ISO_BANDS_HZ[i];
        const x = padLeft + freqToX(f, plotW);
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + plotH);
        ctx.strokeStyle =
          activeBandIndex === i ? 'rgba(245, 158, 11, 0.25)' : 'rgba(148, 163, 184, 0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = activeBandIndex === i ? '#F59E0B' : '#64748B';
        ctx.fillText(ISO_BAND_LABELS[i], x, padTop + plotH + 7);
      }

      // Real-Time FFT Spectrum Analyzer
      const analyser = rafaAudioEngine.getAnalyser();
      if (isPlaying && analyser) {
        analyser.getByteFrequencyData(freqData);
        const sr = rafaAudioEngine.getSampleRate();
        const binCount = analyser.frequencyBinCount;
        const nyquist = sr / 2;

        ctx.save();
        ctx.beginPath();
        ctx.rect(padLeft, padTop, plotW, plotH);
        ctx.clip();

        ctx.beginPath();
        ctx.moveTo(padLeft, padTop + plotH);

        const steps = 160;
        for (let s = 0; s <= steps; s++) {
          const px = (s / steps) * plotW;
          const freq = xToFreq(px, plotW);
          const bin = Math.min(binCount - 1, Math.max(0, Math.round((freq / nyquist) * binCount)));
          const mag = freqData[bin] / 255;
          const y = padTop + plotH - mag * plotH * 0.88;
          ctx.lineTo(padLeft + px, y);
        }
        ctx.lineTo(padLeft + plotW, padTop + plotH);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
        grad.addColorStop(0, 'rgba(245, 158, 11, 0.26)');
        grad.addColorStop(0.65, 'rgba(6, 182, 212, 0.14)');
        grad.addColorStop(1, 'rgba(6, 182, 212, 0.02)');
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      // Composite 15-Band RBJ Biquad Frequency Response Curve
      const sr = rafaAudioEngine.getSampleRate();
      const curve = computeCompositeResponseCurve(
        bandGainsDb,
        preAmpDb,
        eqEnabled,
        bypassAll,
        sr,
        220
      );

      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop, plotW, plotH);
      ctx.clip();

      const zeroY = padTop + dbToY(0, plotH);

      // Area fill between curve and 0 dB
      ctx.beginPath();
      curve.forEach((pt, idx) => {
        const x = padLeft + freqToX(pt.freqHz, plotW);
        const y = padTop + dbToY(pt.db, plotH);
        if (idx === 0) {
          ctx.moveTo(x, zeroY);
          ctx.lineTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.lineTo(padLeft + plotW, zeroY);
      ctx.closePath();
      ctx.fillStyle = bypassAll ? 'rgba(100, 116, 139, 0.08)' : 'rgba(6, 182, 212, 0.12)';
      ctx.fill();

      // Stroke curve
      ctx.beginPath();
      curve.forEach((pt, idx) => {
        const x = padLeft + freqToX(pt.freqHz, plotW);
        const y = padTop + dbToY(pt.db, plotH);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = bypassAll ? '#64748B' : '#06B6D4';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Interactive Band Nodes
      for (let i = 0; i < ISO_BANDS_HZ.length; i++) {
        const x = padLeft + freqToX(ISO_BANDS_HZ[i], plotW);
        const gain = bypassAll || !eqEnabled ? 0 : bandGainsDb[i];
        const y = padTop + dbToY(gain + (bypassAll ? 0 : preAmpDb), plotH);
        const isActive = activeBandIndex === i;

        ctx.beginPath();
        ctx.arc(x, y, isActive ? 5.5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = isActive ? '#F59E0B' : Math.abs(gain) > 0.05 ? '#06B6D4' : '#94A3B8';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#0A0D12';
        ctx.stroke();
      }

      ctx.restore();

      if (isPlaying) {
        rafId = requestAnimationFrame(render);
      }
    };

    render();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [bandGainsDb, preAmpDb, eqEnabled, bypassAll, isPlaying, activeBandIndex]);

  const getPlotMetrics = () => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const padLeft = 40;
    const padRight = 16;
    const padTop = 14;
    const padBottom = 26;
    return {
      rect,
      padLeft,
      padTop,
      plotW: rect.width - padLeft - padRight,
      plotH: rect.height - padTop - padBottom,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const m = getPlotMetrics();
    if (!m) return;
    const localX = e.clientX - m.rect.left - m.padLeft;
    const localY = e.clientY - m.rect.top - m.padTop;
    if (localX < 0 || localX > m.plotW || localY < 0 || localY > m.plotH) return;

    // Find closest band within 22px horizontally
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < ISO_BANDS_HZ.length; i++) {
      const bx = freqToX(ISO_BANDS_HZ[i], m.plotW);
      const d = Math.abs(localX - bx);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0 && bestDist <= 28) {
      draggingBandRef.current = bestIdx;
      onSelectBand(bestIdx);
      e.currentTarget.setPointerCapture(e.pointerId);
      const rawDb = yToDb(localY, m.plotH) - preAmpDb;
      const clamped = Math.max(-15, Math.min(15, Math.round(rawDb * 2) / 2));
      onChangeBandGain(bestIdx, clamped);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const m = getPlotMetrics();
    if (!m) return;
    const localX = e.clientX - m.rect.left - m.padLeft;
    const localY = e.clientY - m.rect.top - m.padTop;

    if (draggingBandRef.current !== null) {
      const rawDb = yToDb(localY, m.plotH) - preAmpDb;
      const clamped = Math.max(-15, Math.min(15, Math.round(rawDb * 2) / 2));
      onChangeBandGain(draggingBandRef.current, clamped);
    }

    if (localX >= 0 && localX <= m.plotW && localY >= 0 && localY <= m.plotH) {
      setHoverInfo({
        freq: xToFreq(localX, m.plotW),
        db: yToDb(localY, m.plotH),
        x: e.clientX - m.rect.left,
        y: e.clientY - m.rect.top,
      });
    } else {
      setHoverInfo(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingBandRef.current !== null) {
      draggingBandRef.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="relative flex flex-col border border-[#222B3A] bg-[#0D1219] rounded-md overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1C2432] bg-[#11161F]">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-medium text-slate-200">Composite Frequency Response &amp; Spectrum</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-slate-400 font-mono">20 Hz – 20 kHz · ±15 dB</span>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-400 font-mono">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-cyan-400" />
            EQ Curve
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-amber-400" />
            Live FFT
          </span>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full h-56 sm:h-64 select-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            if (draggingBandRef.current === null) setHoverInfo(null);
          }}
          className="w-full h-full block cursor-crosshair touch-none"
        />

        {hoverInfo && (
          <div className="pointer-events-none absolute top-2 right-3 px-2.5 py-1 bg-[#0A0D12]/90 border border-[#242F40] rounded text-[11px] font-mono text-slate-300">
            {hoverInfo.freq >= 1000
              ? `${(hoverInfo.freq / 1000).toFixed(2)} kHz`
              : `${Math.round(hoverInfo.freq)} Hz`}{' '}
            · {hoverInfo.db >= 0 ? '+' : ''}
            {hoverInfo.db.toFixed(1)} dB
          </div>
        )}
      </div>
    </div>
  );
};
