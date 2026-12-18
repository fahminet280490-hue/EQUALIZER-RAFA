import { DspState, ISO_BANDS_HZ, RafaSignalType } from './constants';
import { calculateRbjPeakingCoefficients, linearToDb } from './biquadMath';

export interface DspTelemetry {
  inPeakDb: number;
  outPeakDb: number;
  limitGrDb: number; // Negative or positive magnitude of gain reduction (0 to 30 dB)
  rmsLDb: number;
  rmsRDb: number;
  sampleRate: number;
  clipCount: number;
}

const WORKLET_PROCESSOR_CODE = `
class Eq15DspProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.numBands = 15;
    this.bandFreqs = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
    this.b0 = new Float64Array(15);
    this.b1 = new Float64Array(15);
    this.b2 = new Float64Array(15);
    this.a1 = new Float64Array(15);
    this.a2 = new Float64Array(15);
    // Transposed Direct Form II state arrays (L and R)
    this.z1L = new Float64Array(15);
    this.z2L = new Float64Array(15);
    this.z1R = new Float64Array(15);
    this.z2R = new Float64Array(15);

    this.bypassAll = false;
    this.eqEnabled = true;
    this.preAmpLinear = 1.0;

    this.limEnabled = true;
    this.limThreshold = Math.pow(10, -1.5 / 20);
    this.limThresholdDb = -1.5;
    this.limRatio = 10.0;
    this.limAttackCoeff = 0.99;
    this.limReleaseCoeff = 0.999;
    this.limPostGainLinear = 1.0;
    this.softClipCeiling = true;

    this.envPeak = 0.0;
    this.telemetryCounter = 0;
    this.maxInPeak = 0.0;
    this.maxOutPeak = 0.0;
    this.maxGrDb = 0.0;
    this.sumSqL = 0.0;
    this.sumSqR = 0.0;
    this.sampleAccum = 0;
    this.clipCount = 0;

    for (let i = 0; i < 15; i++) {
      this.b0[i] = 1.0;
    }

    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'params') {
        this.applyParams(e.data.payload);
      }
    };
  }

  applyParams(p) {
    this.bypassAll = !!p.bypassAll;
    this.eqEnabled = !!p.eqEnabled;
    this.preAmpLinear = Math.pow(10, p.preAmpDb / 20);

    const sr = sampleRate;
    const bw = 2 / 3;
    for (let i = 0; i < 15; i++) {
      const g = p.bandGainsDb[i] || 0;
      const fc = Math.min(this.bandFreqs[i], sr * 0.475);
      const w0 = (2 * Math.PI * fc) / sr;
      const cosW0 = Math.cos(w0);
      const sinW0 = Math.sin(w0);
      const alpha = sinW0 * Math.sinh((Math.LN2 / 2) * bw * (w0 / Math.max(sinW0, 1e-6)));

      if (Math.abs(g) < 1e-4) {
        this.b0[i] = 1;
        this.b1[i] = 0;
        this.b2[i] = 0;
        this.a1[i] = 0;
        this.a2[i] = 0;
      } else {
        const A = Math.pow(10, g / 40);
        const a0 = 1 + alpha / A;
        this.b0[i] = (1 + alpha * A) / a0;
        this.b1[i] = (-2 * cosW0) / a0;
        this.b2[i] = (1 - alpha * A) / a0;
        this.a1[i] = (-2 * cosW0) / a0;
        this.a2[i] = (1 - alpha / A) / a0;
      }
    }

    const lim = p.limiter;
    this.limEnabled = !!lim.enabled;
    this.limThresholdDb = lim.thresholdDb;
    this.limThreshold = Math.pow(10, lim.thresholdDb / 20);
    this.limRatio = Math.max(1.0, lim.ratio);
    const atkSec = Math.max(0.00005, lim.attackMs * 0.001);
    const relSec = Math.max(0.002, lim.releaseMs * 0.001);
    this.limAttackCoeff = Math.exp(-1 / (atkSec * sr));
    this.limReleaseCoeff = Math.exp(-1 / (relSec * sr));
    this.limPostGainLinear = Math.pow(10, lim.postGainDb / 20);
    this.softClipCeiling = !!lim.softClipCeiling;
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output[1] || output[0];
    const inL = input && input[0] ? input[0] : null;
    const inR = input && input[1] ? input[1] : inL;

    const len = outL.length;
    for (let n = 0; n < len; n++) {
      const rawL = inL ? inL[n] : 0;
      const rawR = inR ? inR[n] : 0;

      const absIn = Math.max(Math.abs(rawL), Math.abs(rawR));
      if (absIn > this.maxInPeak) this.maxInPeak = absIn;

      let l = rawL;
      let r = rawR;

      if (!this.bypassAll) {
        l *= this.preAmpLinear;
        r *= this.preAmpLinear;

        if (this.eqEnabled) {
          for (let b = 0; b < 15; b++) {
            const b0 = this.b0[b];
            const b1 = this.b1[b];
            const b2 = this.b2[b];
            const a1 = this.a1[b];
            const a2 = this.a2[b];

            const yL = b0 * l + this.z1L[b];
            this.z1L[b] = b1 * l - a1 * yL + this.z2L[b];
            this.z2L[b] = b2 * l - a2 * yL;
            l = yL;

            const yR = b0 * r + this.z1R[b];
            this.z1R[b] = b1 * r - a1 * yR + this.z2R[b];
            this.z2R[b] = b2 * r - a2 * yR;
            r = yR;
          }
        }

        // Stereo-linked envelope-follower peak limiter (linkGroup = 0)
        if (this.limEnabled) {
          const stereoPeak = Math.max(Math.abs(l), Math.abs(r));
          if (stereoPeak > this.envPeak) {
            this.envPeak = this.limAttackCoeff * this.envPeak + (1 - this.limAttackCoeff) * stereoPeak;
          } else {
            this.envPeak = this.limReleaseCoeff * this.envPeak + (1 - this.limReleaseCoeff) * stereoPeak;
          }

          let gain = 1.0;
          if (this.envPeak > this.limThreshold && this.envPeak > 1e-9) {
            const envDb = 20 * Math.log10(this.envPeak);
            const overDb = envDb - this.limThresholdDb;
            const targetOverDb = overDb / this.limRatio;
            const grDb = overDb - targetOverDb;
            if (grDb > this.maxGrDb) this.maxGrDb = grDb;
            gain = Math.pow(10, -grDb / 20);
          }

          l *= gain * this.limPostGainLinear;
          r *= gain * this.limPostGainLinear;
        }

        // tanh soft-clip safety ceiling (matching BiquadDspEngine.kt)
        if (this.softClipCeiling) {
          if (Math.abs(l) > 0.92 || Math.abs(r) > 0.92) {
            this.clipCount++;
          }
          l = Math.tanh(l);
          r = Math.tanh(r);
        }
      }

      outL[n] = l;
      if (output[1]) outR[n] = r;

      const absOut = Math.max(Math.abs(l), Math.abs(r));
      if (absOut > this.maxOutPeak) this.maxOutPeak = absOut;
      this.sumSqL += l * l;
      this.sumSqR += r * r;
      this.sampleAccum++;
    }

    this.telemetryCounter += len;
    if (this.telemetryCounter >= 1200) {
      const nSamples = Math.max(1, this.sampleAccum);
      this.port.postMessage({
        type: 'telemetry',
        inPeak: this.maxInPeak,
        outPeak: this.maxOutPeak,
        limitGrDb: this.maxGrDb,
        rmsL: Math.sqrt(this.sumSqL / nSamples),
        rmsR: Math.sqrt(this.sumSqR / nSamples),
        sampleRate,
        clipCount: this.clipCount,
      });
      this.telemetryCounter = 0;
      this.maxInPeak = 0;
      this.maxOutPeak = 0;
      this.maxGrDb = 0;
      this.sumSqL = 0;
      this.sumSqR = 0;
      this.sampleAccum = 0;
      this.clipCount = 0;
    }

    return true;
  }
}

registerProcessor('eq15-dsp-processor', Eq15DspProcessor);
`;

export class RafaDspAudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: AudioNode | null = null;
  private fileBufferSource: AudioBufferSourceNode | null = null;
  private uploadedBuffer: AudioBuffer | null = null;
  private isPlaying = false;
  private currentSignal: RafaSignalType = 'bass-groove';
  private useCustomFile = false;
  private lastDspState: DspState | null = null;
  private telemetryCallback: ((t: DspTelemetry) => void) | null = null;

  // Fallback ScriptProcessor DSP states
  private z1L = new Float64Array(15);
  private z2L = new Float64Array(15);
  private z1R = new Float64Array(15);
  private z2R = new Float64Array(15);
  private envPeak = 0;
  private fallbackCoeffs = ISO_BANDS_HZ.map((hz) =>
    calculateRbjPeakingCoefficients(hz, 0, 48000)
  );

  public setTelemetryListener(cb: ((t: DspTelemetry) => void) | null) {
    this.telemetryCallback = cb;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  private async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 4096;
      this.analyser.smoothingTimeConstant = 0.78;

      if (this.ctx.audioWorklet) {
        try {
          const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
          const url = URL.createObjectURL(blob);
          await this.ctx.audioWorklet.addModule(url);
          URL.revokeObjectURL(url);
          this.workletNode = new AudioWorkletNode(this.ctx, 'eq15-dsp-processor', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });
          this.workletNode.port.onmessage = (e) => {
            if (e.data?.type === 'telemetry' && this.telemetryCallback) {
              this.telemetryCallback({
                inPeakDb: linearToDb(e.data.inPeak),
                outPeakDb: linearToDb(e.data.outPeak),
                limitGrDb: e.data.limitGrDb,
                rmsLDb: linearToDb(e.data.rmsL),
                rmsRDb: linearToDb(e.data.rmsR),
                sampleRate: e.data.sampleRate,
                clipCount: e.data.clipCount,
              });
            }
          };
          this.workletNode.connect(this.analyser);
          this.analyser.connect(this.ctx.destination);
        } catch {
          this.setupFallbackScriptProcessor();
        }
      } else {
        this.setupFallbackScriptProcessor();
      }
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    if (this.lastDspState) {
      this.updateParams(this.lastDspState);
    }

    return this.ctx;
  }

  private setupFallbackScriptProcessor() {
    if (!this.ctx || !this.analyser) return;
    const node = this.ctx.createScriptProcessor(1024, 2, 2);
    node.onaudioprocess = (ev) => {
      const inL = ev.inputBuffer.getChannelData(0);
      const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
      const outL = ev.outputBuffer.getChannelData(0);
      const outR = ev.outputBuffer.getChannelData(1);
      const state = this.lastDspState;
      const sr = this.ctx?.sampleRate ?? 48000;

      let maxIn = 0;
      let maxOut = 0;
      let maxGr = 0;
      let sumL = 0;
      let sumR = 0;
      let clips = 0;

      const preLin = state && !state.bypassAll ? Math.pow(10, state.preAmpDb / 20) : 1;
      const lim = state?.limiter;
      const limThr = lim ? Math.pow(10, lim.thresholdDb / 20) : 1;
      const atkC = lim ? Math.exp(-1 / (Math.max(0.00005, lim.attackMs * 0.001) * sr)) : 0.99;
      const relC = lim ? Math.exp(-1 / (Math.max(0.002, lim.releaseMs * 0.001) * sr)) : 0.999;
      const postLin = lim ? Math.pow(10, lim.postGainDb / 20) : 1;

      for (let i = 0; i < inL.length; i++) {
        let l = inL[i];
        let r = inR[i];
        maxIn = Math.max(maxIn, Math.abs(l), Math.abs(r));

        if (state && !state.bypassAll) {
          l *= preLin;
          r *= preLin;

          if (state.eqEnabled) {
            for (let b = 0; b < 15; b++) {
              const c = this.fallbackCoeffs[b];
              const yL = c.b0 * l + this.z1L[b];
              this.z1L[b] = c.b1 * l - c.a1 * yL + this.z2L[b];
              this.z2L[b] = c.b2 * l - c.a2 * yL;
              l = yL;

              const yR = c.b0 * r + this.z1R[b];
              this.z1R[b] = c.b1 * r - c.a1 * yR + this.z2R[b];
              this.z2R[b] = c.b2 * r - c.a2 * yR;
              r = yR;
            }
          }

          if (lim?.enabled) {
            const pk = Math.max(Math.abs(l), Math.abs(r));
            this.envPeak = pk > this.envPeak ? atkC * this.envPeak + (1 - atkC) * pk : relC * this.envPeak + (1 - relC) * pk;
            let gain = 1;
            if (this.envPeak > limThr && this.envPeak > 1e-9) {
              const envDb = 20 * Math.log10(this.envPeak);
              const overDb = envDb - lim.thresholdDb;
              const grDb = overDb - overDb / Math.max(1, lim.ratio);
              if (grDb > maxGr) maxGr = grDb;
              gain = Math.pow(10, -grDb / 20);
            }
            l *= gain * postLin;
            r *= gain * postLin;
          }

          if (lim?.softClipCeiling) {
            if (Math.abs(l) > 0.92 || Math.abs(r) > 0.92) clips++;
            l = Math.tanh(l);
            r = Math.tanh(r);
          }
        }

        outL[i] = l;
        outR[i] = r;
        maxOut = Math.max(maxOut, Math.abs(l), Math.abs(r));
        sumL += l * l;
        sumR += r * r;
      }

      if (this.telemetryCallback) {
        this.telemetryCallback({
          inPeakDb: linearToDb(maxIn),
          outPeakDb: linearToDb(maxOut),
          limitGrDb: maxGr,
          rmsLDb: linearToDb(Math.sqrt(sumL / inL.length)),
          rmsRDb: linearToDb(Math.sqrt(sumR / inL.length)),
          sampleRate: sr,
          clipCount: clips,
        });
      }
    };
    this.scriptNode = node;
    this.scriptNode.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
  }

  public updateParams(state: DspState) {
    this.lastDspState = state;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'params', payload: state });
    }
    const sr = this.ctx?.sampleRate ?? 48000;
    this.fallbackCoeffs = ISO_BANDS_HZ.map((hz, i) =>
      calculateRbjPeakingCoefficients(hz, state.bandGainsDb[i] ?? 0, sr)
    );
  }

  /**
   * Generates a deterministic stereo test buffer matching TestAudioGenerator.kt
   */
  private createRafaSignalBuffer(ctx: AudioContext, signal: RafaSignalType): AudioBuffer {
    const sr = ctx.sampleRate;
    const durationSec = signal === 'log-sweep' ? 8 : 4;
    const length = Math.floor(sr * durationSec);
    const buf = ctx.createBuffer(2, length, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);

    if (signal === 'white-noise') {
      for (let i = 0; i < length; i++) {
        L[i] = (Math.random() * 2 - 1) * 0.35;
        R[i] = (Math.random() * 2 - 1) * 0.35;
      }
    } else if (signal === 'pink-noise') {
      // Paul Kellet's refined pink noise filter (equal energy per octave for 15-band EQ calibration)
      let b0L = 0, b1L = 0, b2L = 0, b3L = 0, b4L = 0, b5L = 0, b6L = 0;
      let b0R = 0, b1R = 0, b2R = 0, b3R = 0, b4R = 0, b5R = 0, b6R = 0;
      for (let i = 0; i < length; i++) {
        const wL = Math.random() * 2 - 1;
        b0L = 0.99886 * b0L + wL * 0.0555179;
        b1L = 0.99332 * b1L + wL * 0.0750759;
        b2L = 0.96900 * b2L + wL * 0.1538520;
        b3L = 0.86650 * b3L + wL * 0.3104856;
        b4L = 0.55000 * b4L + wL * 0.5329522;
        b5L = -0.7616 * b5L - wL * 0.0168980;
        L[i] = (b0L + b1L + b2L + b3L + b4L + b5L + b6L + wL * 0.5362) * 0.07;
        b6L = wL * 0.115926;

        const wR = Math.random() * 2 - 1;
        b0R = 0.99886 * b0R + wR * 0.0555179;
        b1R = 0.99332 * b1R + wR * 0.0750759;
        b2R = 0.96900 * b2R + wR * 0.1538520;
        b3R = 0.86650 * b3R + wR * 0.3104856;
        b4R = 0.55000 * b4R + wR * 0.5329522;
        b5R = -0.7616 * b5R - wR * 0.0168980;
        R[i] = (b0R + b1R + b2R + b3R + b4R + b5R + b6R + wR * 0.5362) * 0.07;
        b6R = wR * 0.115926;
      }
    } else if (signal === 'log-sweep') {
      const f0 = 20;
      const f1 = 20000;
      const k = Math.log(f1 / f0) / durationSec;
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const phase = ((2 * Math.PI * f0) / k) * (Math.exp(k * t) - 1);
        const env = Math.min(1, t * 20) * Math.min(1, (durationSec - t) * 20);
        const s = Math.sin(phase) * 0.5 * env;
        L[i] = s;
        R[i] = s;
      }
    } else if (signal === 'transient-drums') {
      // Synthesized kick, snare, and hi-hat transients ideal for testing Limiter Attack/Release & GR
      const bpm = 120;
      const beatSec = 60 / bpm;
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const beatPos = t % beatSec;
        const barStep = Math.floor(t / (beatSec / 2)) % 8;

        // Kick on 0, 2, 4, 6
        let kick = 0;
        if (barStep % 2 === 0) {
          const kt = beatPos;
          const pitchEnv = 48 + 115 * Math.exp(-kt * 28);
          kick = Math.sin(2 * Math.PI * pitchEnv * kt) * Math.exp(-kt * 7.5) * 0.85;
        }

        // Snare on 2, 6
        let snare = 0;
        if (barStep === 2 || barStep === 6) {
          const st = beatPos;
          snare =
            (Math.sin(2 * Math.PI * 195 * st) * 0.4 + (Math.random() * 2 - 1) * 0.5) *
            Math.exp(-st * 16) *
            0.75;
        }

        // Crisp 16th hi-hat
        const hatPos = t % (beatSec / 4);
        const hat = (Math.random() * 2 - 1) * Math.exp(-hatPos * 55) * 0.22;

        // Sub harmonic bed
        const sub = Math.sin(2 * Math.PI * 55 * t) * 0.16;

        L[i] = Math.max(-0.98, Math.min(0.98, kick + snare + hat * 0.9 + sub));
        R[i] = Math.max(-0.98, Math.min(0.98, kick + snare + hat * 1.1 + sub));
      }
    } else {
      // 'bass-groove': Full-spectrum musical test signal (Sub + Warm Chord Pad + Percussive Pulse)
      const notes = [55, 65.41, 73.42, 82.41]; // A1, C2, D2, E2
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        const noteIdx = Math.floor(t) % notes.length;
        const f = notes[noteIdx];
        const beatT = t % 0.5;
        const env = Math.exp(-beatT * 4.2);

        // Rich harmonic bass
        const bass =
          (Math.sin(2 * Math.PI * f * t) * 0.55 +
            Math.sin(2 * Math.PI * f * 2 * t) * 0.22 +
            Math.sin(2 * Math.PI * f * 3 * t) * 0.09) *
          (0.45 + 0.55 * env);

        // Stereo warm synth chord (220, 277.18, 329.63, 440, 659.25)
        const padL =
          (Math.sin(2 * Math.PI * 220 * t) +
            Math.sin(2 * Math.PI * 329.63 * t + 0.4) +
            Math.sin(2 * Math.PI * 659.25 * t + 0.8)) *
          0.11;
        const padR =
          (Math.sin(2 * Math.PI * 220.4 * t) +
            Math.sin(2 * Math.PI * 277.18 * t + 0.9) +
            Math.sin(2 * Math.PI * 659.25 * t + 1.4)) *
          0.11;

        // Air sparkle + transient click every 0.5s
        const pulse =
          (Math.sin(2 * Math.PI * 3800 * beatT) * 0.14 +
            (Math.random() * 2 - 1) * 0.06) *
          Math.exp(-beatT * 38);

        L[i] = (bass + padL + pulse) * 0.65;
        R[i] = (bass + padR + pulse) * 0.65;
      }
    }

    return buf;
  }

  public async loadCustomAudioFile(file: File): Promise<{ name: string; duration: number }> {
    const ctx = await this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    this.uploadedBuffer = decoded;
    this.useCustomFile = true;
    if (this.isPlaying) {
      await this.start();
    }
    return { name: file.name, duration: decoded.duration };
  }

  public async setSignalType(signal: RafaSignalType) {
    this.currentSignal = signal;
    this.useCustomFile = false;
    if (this.isPlaying) {
      await this.start();
    }
  }

  public async useUploadedAudio() {
    if (!this.uploadedBuffer) return;
    this.useCustomFile = true;
    if (this.isPlaying) {
      await this.start();
    }
  }

  public async start() {
    const ctx = await this.ensureContext();
    this.stopSourceOnly();

    const dspTarget = this.workletNode || this.scriptNode;
    if (!dspTarget) return;

    const buffer =
      this.useCustomFile && this.uploadedBuffer
        ? this.uploadedBuffer
        : this.createRafaSignalBuffer(ctx, this.currentSignal);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(dspTarget);
    src.start(0);

    this.fileBufferSource = src;
    this.sourceNode = src;
    this.isPlaying = true;
  }

  private stopSourceOnly() {
    if (this.fileBufferSource) {
      try {
        this.fileBufferSource.stop();
        this.fileBufferSource.disconnect();
      } catch {
        // Ignore already stopped source
      }
      this.fileBufferSource = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }
  }

  public stop() {
    this.stopSourceOnly();
    this.isPlaying = false;
    if (this.telemetryCallback) {
      this.telemetryCallback({
        inPeakDb: -96,
        outPeakDb: -96,
        limitGrDb: 0,
        rmsLDb: -96,
        rmsRDb: -96,
        sampleRate: this.ctx?.sampleRate ?? 48000,
        clipCount: 0,
      });
    }
  }
}

export const rafaAudioEngine = new RafaDspAudioEngine();
