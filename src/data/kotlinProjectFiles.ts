import { DspState, ISO_BANDS_HZ } from '../dsp/constants';

export interface KotlinProjectFile {
  id: string;
  name: string;
  path: string;
  language: 'kotlin' | 'xml' | 'yaml' | 'gradle';
  summary: string;
  content: string;
}

export function generateKotlinProjectFiles(state: DspState): KotlinProjectFile[] {
  const formattedGains = state.bandGainsDb
    .map((g) => `${g.toFixed(1)}f`)
    .join(', ');

  const dynamicsProcessingKt = `package com.rafa.eq15dsp.dsp

import android.media.audiofx.DynamicsProcessing
import android.util.Log
import kotlin.math.sqrt

/**
 * Native Android DynamicsProcessing engine (API 28+ / Android 9+).
 * Configures:
 *  - Pre-Amp / Input Gain (-15 dB to +15 dB)
 *  - 15-Band ISO 2/3-octave Pre-EQ with geometric-mean cutoff frequencies
 *  - Stereo-Linked Peak Limiter (linkGroup = 0) with Threshold, Ratio, Attack, Release, Post-Gain
 */
class DynamicsProcessingEngine(
    private var audioSessionId: Int = 0
) {
    companion object {
        private const val TAG = "DynamicsProcessingEngine"
        const val BAND_COUNT = 15
        const val LINK_GROUP_STEREO = 0

        val CENTER_FREQUENCIES_HZ = floatArrayOf(
            25f, 40f, 63f, 100f, 160f, 250f, 400f, 630f,
            1000f, 1600f, 2500f, 4000f, 6300f, 10000f, 16000f
        )

        /**
         * Geometric-mean upper cutoff frequency for each band index i:
         * f_cutoff(i) = sqrt(f_i * f_{i+1}), with 22000 Hz upper bound on band 14.
         */
        fun computeCutoffFrequencies(): FloatArray {
            return FloatArray(BAND_COUNT) { index ->
                if (index == BAND_COUNT - 1) {
                    22000f
                } else {
                    sqrt(CENTER_FREQUENCIES_HZ[index] * CENTER_FREQUENCIES_HZ[index + 1])
                }
            }
        }
    }

    private var processor: DynamicsProcessing? = null
    private var isEnabled: Boolean = true
    private var preAmpDb: Float = ${state.preAmpDb.toFixed(1)}f
    private val bandGainsDb = floatArrayOf(${formattedGains})
    private var limiterEnabled: Boolean = ${state.limiter.enabled}
    private var limiterThresholdDb: Float = ${state.limiter.thresholdDb.toFixed(1)}f
    private var limiterRatio: Float = ${state.limiter.ratio.toFixed(1)}f
    private var limiterAttackMs: Float = ${state.limiter.attackMs.toFixed(2)}f
    private var limiterReleaseMs: Float = ${state.limiter.releaseMs.toFixed(0)}f
    private var limiterPostGainDb: Float = ${state.limiter.postGainDb.toFixed(1)}f

    fun initialize(sessionId: Int = audioSessionId): Boolean {
        release()
        audioSessionId = sessionId
        return try {
            val config = DynamicsProcessing.Config.Builder(
                DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                2,       // Stereo channel count
                true,    // preEqInUse
                BAND_COUNT,
                false,   // mbcInUse
                0,
                false,   // postEqInUse
                0,
                true     // limiterInUse
            ).build()

            val cutoffFreqs = computeCutoffFrequencies()
            val eqStage = DynamicsProcessing.Eq(true, true, BAND_COUNT)
            for (i in 0 until BAND_COUNT) {
                eqStage.getBand(i).apply {
                    isEnabled = true
                    cutoffFrequency = cutoffFreqs[i]
                    gain = bandGainsDb[i]
                }
            }
            config.setPreEqAllChannelsTo(eqStage)
            config.setInputGainAllChannelsTo(preAmpDb)

            val limiter = DynamicsProcessing.Limiter(
                true,
                limiterEnabled,
                LINK_GROUP_STEREO,
                limiterAttackMs,
                limiterReleaseMs,
                limiterRatio,
                limiterThresholdDb,
                limiterPostGainDb
            )
            config.setLimiterAllChannelsTo(limiter)

            processor = DynamicsProcessing(0, audioSessionId, config).apply {
                enabled = isEnabled
            }
            true
        } catch (t: Throwable) {
            Log.e(TAG, "Failed to initialize DynamicsProcessing on session $audioSessionId", t)
            false
        }
    }

    fun setPreAmpGain(gainDb: Float) {
        preAmpDb = gainDb.coerceIn(-15f, 15f)
        processor?.setInputGainAllChannelsTo(preAmpDb)
    }

    fun setBandGain(bandIndex: Int, gainDb: Float) {
        if (bandIndex !in 0 until BAND_COUNT) return
        val clamped = gainDb.coerceIn(-15f, 15f)
        bandGainsDb[bandIndex] = clamped
        val dp = processor ?: return
        val cutoffs = computeCutoffFrequencies()
        val band = DynamicsProcessing.EqBand(true, cutoffs[bandIndex], clamped)
        dp.setPreEqBandAllChannelsTo(bandIndex, band)
    }

    fun updateLimiter(
        enabled: Boolean,
        thresholdDb: Float,
        ratio: Float,
        attackMs: Float,
        releaseMs: Float,
        postGainDb: Float
    ) {
        limiterEnabled = enabled
        limiterThresholdDb = thresholdDb.coerceIn(-30f, 0f)
        limiterRatio = ratio.coerceIn(1f, 20f)
        limiterAttackMs = attackMs.coerceIn(0.1f, 50f)
        limiterReleaseMs = releaseMs.coerceIn(10f, 500f)
        limiterPostGainDb = postGainDb.coerceIn(-12f, 12f)

        val limiter = DynamicsProcessing.Limiter(
            true,
            limiterEnabled,
            LINK_GROUP_STEREO,
            limiterAttackMs,
            limiterReleaseMs,
            limiterRatio,
            limiterThresholdDb,
            limiterPostGainDb
        )
        processor?.setLimiterAllChannelsTo(limiter)
    }

    fun setBypass(bypass: Boolean) {
        isEnabled = !bypass
        processor?.enabled = isEnabled
    }

    fun release() {
        try {
            processor?.release()
        } catch (_: Throwable) {
        } finally {
            processor = null
        }
    }
}
`;

  const biquadDspKt = `package com.rafa.eq15dsp.dsp

import kotlin.math.*

/**
 * Pure Kotlin Double-precision software DSP engine:
 *  - 15 RBJ peaking biquad filters (Transposed Direct Form II) with 2/3-octave bandwidth compensation
 *  - Stereo-linked envelope-follower peak limiter + tanh soft-clip safety ceiling
 *  - Real-time OUT PEAK & LIMIT GR telemetry snapshots
 */
class BiquadDspEngine(
    private val sampleRate: Double = 48000.0
) {
    companion object {
        const val BAND_COUNT = 15
        const val BANDWIDTH_OCTAVES = 2.0 / 3.0
        val ISO_FREQUENCIES_HZ = doubleArrayOf(
            ${ISO_BANDS_HZ.map((f) => `${f}.0`).join(', ')}
        )
    }

    data class MeterSnapshot(
        val inPeakDb: Float,
        val outPeakDb: Float,
        val limitGrDb: Float
    )

    private class PeakingBiquad(val centerHz: Double, private val sr: Double) {
        var b0 = 1.0
        var b1 = 0.0
        var b2 = 0.0
        var a1 = 0.0
        var a2 = 0.0

        private var z1L = 0.0
        private var z2L = 0.0
        private var z1R = 0.0
        private var z2R = 0.0

        fun updateGain(gainDb: Double) {
            if (abs(gainDb) < 1e-4) {
                b0 = 1.0; b1 = 0.0; b2 = 0.0; a1 = 0.0; a2 = 0.0
                return
            }
            val fc = min(centerHz, sr * 0.475)
            val w0 = 2.0 * PI * fc / sr
            val cosW0 = cos(w0)
            val sinW0 = sin(w0)
            val alpha = sinW0 * sinh((ln(2.0) / 2.0) * BANDWIDTH_OCTAVES * (w0 / max(sinW0, 1e-6)))
            val amp = 10.0.pow(gainDb / 40.0)
            val a0 = 1.0 + alpha / amp

            b0 = (1.0 + alpha * amp) / a0
            b1 = (-2.0 * cosW0) / a0
            b2 = (1.0 - alpha * amp) / a0
            a1 = (-2.0 * cosW0) / a0
            a2 = (1.0 - alpha / amp) / a0
        }

        inline fun processL(x: Double): Double {
            val y = b0 * x + z1L
            z1L = b1 * x - a1 * y + z2L
            z2L = b2 * x - a2 * y
            return y
        }

        inline fun processR(x: Double): Double {
            val y = b0 * x + z1R
            z1R = b1 * x - a1 * y + z2R
            z2R = b2 * x - a2 * y
            return y
        }
    }

    private val filters = Array(BAND_COUNT) { PeakingBiquad(ISO_FREQUENCIES_HZ[it], sampleRate) }

    @Volatile var bypassAll: Boolean = ${state.bypassAll}
    @Volatile var eqEnabled: Boolean = ${state.eqEnabled}
    @Volatile private var preAmpLinear: Double = 10.0.pow(${state.preAmpDb.toFixed(1)} / 20.0)

    // Limiter state
    @Volatile var limiterEnabled: Boolean = ${state.limiter.enabled}
    @Volatile private var thresholdDb: Double = ${state.limiter.thresholdDb.toFixed(1)}
    @Volatile private var thresholdLinear: Double = 10.0.pow(${state.limiter.thresholdDb.toFixed(1)} / 20.0)
    @Volatile private var ratio: Double = ${state.limiter.ratio.toFixed(1)}
    @Volatile private var attackCoeff: Double = computeCoeff(${state.limiter.attackMs.toFixed(2)}, 0.00005)
    @Volatile private var releaseCoeff: Double = computeCoeff(${state.limiter.releaseMs.toFixed(0)}, 0.002)
    @Volatile private var postGainLinear: Double = 10.0.pow(${state.limiter.postGainDb.toFixed(1)} / 20.0)
    @Volatile var softClipCeiling: Boolean = ${state.limiter.softClipCeiling}

    private var envPeak = 0.0

    init {
        val initialGains = doubleArrayOf(${state.bandGainsDb.map((g) => g.toFixed(1)).join(', ')})
        for (i in 0 until BAND_COUNT) {
            filters[i].updateGain(initialGains[i])
        }
    }

    private fun computeCoeff(ms: Double, minSec: Double): Double {
        val sec = max(minSec, ms * 0.001)
        return exp(-1.0 / (sec * sampleRate))
    }

    fun setPreAmpDb(gainDb: Double) {
        preAmpLinear = 10.0.pow(gainDb.coerceIn(-15.0, 15.0) / 20.0)
    }

    fun setBandGainDb(bandIndex: Int, gainDb: Double) {
        if (bandIndex in 0 until BAND_COUNT) {
            filters[bandIndex].updateGain(gainDb.coerceIn(-15.0, 15.0))
        }
    }

    fun configureLimiter(
        enabled: Boolean,
        thresholdDb: Double,
        ratio: Double,
        attackMs: Double,
        releaseMs: Double,
        postGainDb: Double,
        softClip: Boolean
    ) {
        this.limiterEnabled = enabled
        this.thresholdDb = thresholdDb.coerceIn(-30.0, 0.0)
        this.thresholdLinear = 10.0.pow(this.thresholdDb / 20.0)
        this.ratio = ratio.coerceIn(1.0, 20.0)
        this.attackCoeff = computeCoeff(attackMs, 0.00005)
        this.releaseCoeff = computeCoeff(releaseMs, 0.002)
        this.postGainLinear = 10.0.pow(postGainDb.coerceIn(-12.0, 12.0) / 20.0)
        this.softClipCeiling = softClip
    }

    /**
     * Processes interleaved stereo PCM16/Float buffer in-place and returns peak/GR telemetry.
     */
    fun processStereoFloatBuffer(interleaved: FloatArray, frameCount: Int): MeterSnapshot {
        var maxIn = 0.0
        var maxOut = 0.0
        var maxGrDb = 0.0

        for (frame in 0 until frameCount) {
            val idxL = frame * 2
            val idxR = idxL + 1

            var l = interleaved[idxL].toDouble()
            var r = interleaved[idxR].toDouble()
            maxIn = max(maxIn, max(abs(l), abs(r)))

            if (!bypassAll) {
                l *= preAmpLinear
                r *= preAmpLinear

                if (eqEnabled) {
                    for (b in 0 until BAND_COUNT) {
                        l = filters[b].processL(l)
                        r = filters[b].processR(r)
                    }
                }

                if (limiterEnabled) {
                    val stereoPeak = max(abs(l), abs(r))
                    envPeak = if (stereoPeak > envPeak) {
                        attackCoeff * envPeak + (1.0 - attackCoeff) * stereoPeak
                    } else {
                        releaseCoeff * envPeak + (1.0 - releaseCoeff) * stereoPeak
                    }

                    var gain = 1.0
                    if (envPeak > thresholdLinear && envPeak > 1e-9) {
                        val envDb = 20.0 * log10(envPeak)
                        val overDb = envDb - thresholdDb
                        val grDb = overDb - (overDb / ratio)
                        if (grDb > maxGrDb) maxGrDb = grDb
                        gain = 10.0.pow(-grDb / 20.0)
                    }
                    l *= gain * postGainLinear
                    r *= gain * postGainLinear
                }

                if (softClipCeiling) {
                    l = tanh(l)
                    r = tanh(r)
                }
            }

            interleaved[idxL] = l.toFloat()
            interleaved[idxR] = r.toFloat()
            maxOut = max(maxOut, max(abs(l), abs(r)))
        }

        return MeterSnapshot(
            inPeakDb = if (maxIn > 1e-7) (20.0 * log10(maxIn)).toFloat() else -96f,
            outPeakDb = if (maxOut > 1e-7) (20.0 * log10(maxOut)).toFloat() else -96f,
            limitGrDb = maxGrDb.toFloat()
        )
    }
}
`;

  const testAudioGeneratorKt = `package com.rafa.eq15dsp.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import com.rafa.eq15dsp.dsp.BiquadDspEngine
import kotlinx.coroutines.*
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin
import kotlin.random.Random

/**
 * Rafa DSP Audio built-in stereo test signal generator wired directly to BiquadDspEngine.
 * Allows verifying the 15-band EQ curve and OUT PEAK / LIMIT GR meters without external apps.
 */
class TestAudioGenerator(
    private val dspEngine: BiquadDspEngine,
    private val onMeterUpdate: (BiquadDspEngine.MeterSnapshot) -> Unit
) {
    enum class SignalMode {
        BASS_GROOVE,
        PINK_NOISE,
        TRANSIENT_DRUMS,
        LOG_SWEEP
    }

    private var job: Job? = null
    private var audioTrack: AudioTrack? = null
    @Volatile var mode: SignalMode = SignalMode.BASS_GROOVE

    fun start(scope: CoroutineScope) {
        if (job?.isActive == true) return
        val sampleRate = 48000
        val framesPerBuffer = 512
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_STEREO,
            AudioFormat.ENCODING_PCM_FLOAT
        )

        val track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                    .build()
            )
            .setBufferSizeInBytes(maxOf(minBuf, framesPerBuffer * 8))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()

        audioTrack = track
        track.play()

        job = scope.launch(Dispatchers.Default) {
            val buffer = FloatArray(framesPerBuffer * 2)
            var sampleCursor = 0L
            val rng = Random(42)

            while (isActive) {
                fillBuffer(buffer, framesPerBuffer, sampleRate, sampleCursor, rng)
                sampleCursor += framesPerBuffer

                val meters = dspEngine.processStereoFloatBuffer(buffer, framesPerBuffer)
                onMeterUpdate(meters)

                track.write(buffer, 0, buffer.size, AudioTrack.WRITE_BLOCKING)
            }
        }
    }

    private fun fillBuffer(
        out: FloatArray,
        frames: Int,
        sr: Int,
        cursor: Long,
        rng: Random
    ) {
        val notes = doubleArrayOf(55.0, 65.41, 73.42, 82.41)
        for (i in 0 until frames) {
            val t = (cursor + i).toDouble() / sr
            val sampleL: Double
            val sampleR: Double

            when (mode) {
                SignalMode.PINK_NOISE -> {
                    val white = rng.nextDouble(-0.35, 0.35)
                    sampleL = white
                    sampleR = rng.nextDouble(-0.35, 0.35)
                }
                SignalMode.LOG_SWEEP -> {
                    val sweepT = t % 8.0
                    val k = kotlin.math.ln(20000.0 / 20.0) / 8.0
                    val phase = (2.0 * PI * 20.0 / k) * (exp(k * sweepT) - 1.0)
                    val s = sin(phase) * 0.5
                    sampleL = s; sampleR = s
                }
                SignalMode.TRANSIENT_DRUMS -> {
                    val beatT = t % 0.5
                    val pitch = 48.0 + 115.0 * exp(-beatT * 28.0)
                    val kick = sin(2.0 * PI * pitch * beatT) * exp(-beatT * 7.5) * 0.85
                    val hat = rng.nextDouble(-0.2, 0.2) * exp(-(t % 0.125) * 55.0)
                    sampleL = kick + hat
                    sampleR = kick + hat * 0.9
                }
                SignalMode.BASS_GROOVE -> {
                    val f = notes[t.toInt() % notes.size]
                    val beatT = t % 0.5
                    val env = exp(-beatT * 4.2)
                    val bass = sin(2.0 * PI * f * t) * 0.55 * (0.45 + 0.55 * env)
                    val pad = sin(2.0 * PI * 220.0 * t) * 0.12 + sin(2.0 * PI * 659.25 * t) * 0.08
                    sampleL = (bass + pad) * 0.65
                    sampleR = (bass + pad * 1.05) * 0.65
                }
            }

            out[i * 2] = sampleL.toFloat()
            out[i * 2 + 1] = sampleR.toFloat()
        }
    }

    fun stop() {
        job?.cancel()
        job = null
        try {
            audioTrack?.stop()
            audioTrack?.release()
        } catch (_: Throwable) {
        } finally {
            audioTrack = null
        }
    }
}
`;

  const equalizerServiceKt = `package com.rafa.eq15dsp.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.audiofx.AudioEffect
import android.os.Binder
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.rafa.eq15dsp.dsp.DynamicsProcessingEngine

/**
 * Foreground DSP service listening for system AudioEffect session open/close broadcasts
 * with automatic fallback to global Session 0 processing.
 */
class EqualizerService : Service() {

    companion object {
        private const val CHANNEL_ID = "eq15_dsp_service"
        private const val NOTIFICATION_ID = 1501
    }

    inner class LocalBinder : Binder() {
        fun getService(): EqualizerService = this@EqualizerService
    }

    private val binder = LocalBinder()
    private val activeSessions = linkedSetOf<Int>()
    val dynamicsEngine = DynamicsProcessingEngine(0)

    private val sessionReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val action = intent?.action ?: return
            val sessionId = intent.getIntExtra(AudioEffect.EXTRA_AUDIO_SESSION, 0)
            when (action) {
                AudioEffect.ACTION_OPEN_AUDIO_EFFECT_CONTROL_SESSION -> {
                    activeSessions.add(sessionId)
                    dynamicsEngine.initialize(sessionId)
                }
                AudioEffect.ACTION_CLOSE_AUDIO_EFFECT_CONTROL_SESSION -> {
                    activeSessions.remove(sessionId)
                    val fallbackSession = activeSessions.lastOrNull() ?: 0
                    dynamicsEngine.initialize(fallbackSession)
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
        dynamicsEngine.initialize(0) // Global Session 0 fallback

        val filter = IntentFilter().apply {
            addAction(AudioEffect.ACTION_OPEN_AUDIO_EFFECT_CONTROL_SESSION)
            addAction(AudioEffect.ACTION_CLOSE_AUDIO_EFFECT_CONTROL_SESSION)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(sessionReceiver, filter, RECEIVER_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(sessionReceiver, filter)
        }
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onDestroy() {
        try {
            unregisterReceiver(sessionReceiver)
        } catch (_: Throwable) {
        }
        dynamicsEngine.release()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        val mgr = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            CHANNEL_ID,
            "EQ-15 DSP Limiter",
            NotificationManager.IMPORTANCE_LOW
        )
        mgr.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("EQ-15 DSP Limiter Active")
            .setContentText("15-Band Pre-EQ & Stereo Peak Limiter running")
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setOngoing(true)
            .build()
    }
}
`;

  const mainActivityKt = `package com.rafa.eq15dsp.ui

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.graphics.Color
import android.os.Bundle
import android.os.IBinder
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import com.rafa.eq15dsp.audio.TestAudioGenerator
import com.rafa.eq15dsp.dsp.BiquadDspEngine
import com.rafa.eq15dsp.dsp.DynamicsProcessingEngine
import com.rafa.eq15dsp.service.EqualizerService
import kotlin.math.roundToInt

class MainActivity : ComponentActivity() {

    private var eqService: EqualizerService? = null
    private val biquadEngine = BiquadDspEngine(48000.0)
    private lateinit var rafaGenerator: TestAudioGenerator
    private var isPlaying = false

    private lateinit var outPeakText: TextView
    private lateinit var limitGrText: TextView
    private lateinit var outPeakBar: ProgressBar
    private lateinit var limitGrBar: ProgressBar

    private val bandLabels = arrayOf(
        "25 Hz", "40 Hz", "63 Hz", "100 Hz", "160 Hz",
        "250 Hz", "400 Hz", "630 Hz", "1 kHz", "1.6 kHz",
        "2.5 kHz", "4 kHz", "6.3 kHz", "10 kHz", "16 kHz"
    )

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val binder = service as? EqualizerService.LocalBinder ?: return
            eqService = binder.getService()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            eqService = null
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        rafaGenerator = TestAudioGenerator(biquadEngine) { snapshot ->
            runOnUiThread {
                val outDb = snapshot.outPeakDb.coerceIn(-60f, 0f)
                val grDb = snapshot.limitGrDb.coerceIn(0f, 24f)
                outPeakText.text = String.format("OUT PEAK: %.1f dBFS", snapshot.outPeakDb)
                limitGrText.text = String.format("LIMIT GR: -%.1f dB", snapshot.limitGrDb)
                outPeakBar.progress = (((outDb + 60f) / 60f) * 100f).roundToInt()
                limitGrBar.progress = ((grDb / 24f) * 100f).roundToInt()
            }
        }

        setContentView(buildUi())

        val intent = Intent(this, EqualizerService::class.java)
        startForegroundService(intent)
        bindService(intent, serviceConnection, Context.BIND_AUTO_CREATE)
    }

    private fun buildUi(): ScrollView {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#0A0D12"))
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(40, 48, 40, 64)
        }
        scroll.addView(root)

        val title = TextView(this).apply {
            text = "EQ-15 DSP Limiter"
            textSize = 22f
            setTextColor(Color.parseColor("#F1F5F9"))
        }
        root.addView(title)

        val playBtn = Button(this).apply {
            text = "Play Rafa DSP Audio"
            setOnClickListener {
                if (isPlaying) {
                    rafaGenerator.stop()
                    isPlaying = false
                    text = "Play Rafa DSP Audio"
                } else {
                    rafaGenerator.start(lifecycleScope)
                    isPlaying = true
                    text = "Stop Rafa DSP Audio"
                }
            }
        }
        root.addView(playBtn)

        outPeakText = TextView(this).apply {
            text = "OUT PEAK: -96.0 dBFS"
            setTextColor(Color.parseColor("#22D3EE"))
        }
        outPeakBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
        }
        limitGrText = TextView(this).apply {
            text = "LIMIT GR: 0.0 dB"
            setTextColor(Color.parseColor("#F59E0B"))
        }
        limitGrBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
        }
        root.addView(outPeakText)
        root.addView(outPeakBar)
        root.addView(limitGrText)
        root.addView(limitGrBar)

        // Pre-Amp (-15 to +15 dB)
        addGainSlider(root, "Pre-Amp Input Gain", ${state.preAmpDb.toFixed(1)}f) { db ->
            biquadEngine.setPreAmpDb(db.toDouble())
            eqService?.dynamicsEngine?.setPreAmpGain(db)
        }

        // 15 ISO Bands
        val initBands = floatArrayOf(${formattedGains})
        for (i in 0 until DynamicsProcessingEngine.BAND_COUNT) {
            addGainSlider(root, bandLabels[i], initBands[i]) { db ->
                biquadEngine.setBandGainDb(i, db.toDouble())
                eqService?.dynamicsEngine?.setBandGain(i, db)
            }
        }

        return scroll
    }

    private fun addGainSlider(
        parent: LinearLayout,
        label: String,
        initialDb: Float,
        onChanged: (Float) -> Unit
    ) {
        val header = TextView(this).apply {
            text = String.format("%s: %+.1f dB", label, initialDb)
            setTextColor(Color.parseColor("#CBD5E1"))
            setPadding(0, 18, 0, 4)
        }
        val seek = SeekBar(this).apply {
            max = 60 // -15.0 to +15.0 in 0.5 dB steps
            progress = ((initialDb + 15f) * 2f).roundToInt().coerceIn(0, 60)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    val db = (p / 2f) - 15f
                    header.text = String.format("%s: %+.1f dB", label, db)
                    if (fromUser) onChanged(db)
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        }
        parent.addView(header)
        parent.addView(seek)
    }

    override fun onDestroy() {
        rafaGenerator.stop()
        unbindService(serviceConnection)
        super.onDestroy()
    }
}
`;

  const buildGradleKts = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.rafa.eq15dsp"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.rafa.eq15dsp"
        minSdk = 28
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.4")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
}
`;

  const rootBuildGradleKts = `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}
`;

  const settingsGradleKts = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "EQ15DspLimiter"
include(":app")
`;

  const gradleProperties = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`;

  const gradleWrapperProperties = `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;

  const proguardRules = `-keep class com.rafa.eq15dsp.dsp.** { *; }
-keep class com.rafa.eq15dsp.service.** { *; }
`;

  const buildLocalSh = `#!/usr/bin/env bash
set -euo pipefail

echo "[1/3] Building Debug APK..."
if [ -x "./gradlew" ]; then
  ./gradlew assembleDebug --no-daemon
else
  gradle assembleDebug --no-daemon
fi

APK_PATH="app/build/outputs/apk/debug/app-debug.apk"
echo "[2/3] APK ready at: $APK_PATH"

if command -v adb >/dev/null 2>&1; then
  echo "[3/3] Installing APK to connected Android device via ADB..."
  adb install -r "$APK_PATH"
  echo "Done! App installed on your phone."
else
  echo "[3/3] ADB not found. Copy $APK_PATH to your phone and open it to install."
fi
`;

  const buildLocalBat = `@echo off
setlocal
echo [1/3] Building Debug APK...
if exist gradlew.bat (
  call gradlew.bat assembleDebug --no-daemon
) else (
  gradle assembleDebug --no-daemon
)
if errorlevel 1 exit /b 1

set APK_PATH=app\\build\\outputs\\apk\\debug\\app-debug.apk
echo [2/3] APK ready at: %APK_PATH%

where adb >nul 2>nul
if %errorlevel%==0 (
  echo [3/3] Installing APK to connected Android device via ADB...
  adb install -r "%APK_PATH%"
) else (
  echo [3/3] ADB not found. Copy %APK_PATH% to your phone and tap to install.
)
`;

  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <application
        android:allowBackup="true"
        android:label="EQ-15 DSP Limiter"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.Material.NoActionBar">

        <activity
            android:name=".ui.MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".service.EqualizerService"
            android:exported="false"
            android:foregroundServiceType="mediaPlayback" />
    </application>
</manifest>
`;

  const workflowYml = `name: Build Android APK

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:
    inputs:
      build_target:
        description: 'Build target (debug-apk, release-aab, or both)'
        required: true
        default: 'debug-apk'
        type: choice
        options:
          - debug-apk
          - release-aab
          - both

jobs:
  build-debug-apk:
    name: Build Debug APK
    runs-on: ubuntu-latest
    if: github.event_name != 'workflow_dispatch' || github.event.inputs.build_target != 'release-aab'

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3

      - name: Setup Gradle
        uses: gradle/actions/setup-gradle@v4

      - name: Grant execute permission for gradlew
        run: chmod +x gradlew

      - name: Build Debug APK
        run: ./gradlew assembleDebug --no-daemon

      - name: Upload Debug APK
        uses: actions/upload-artifact@v4
        with:
          name: eq15-dsp-limiter-debug-apk
          path: app/build/outputs/apk/debug/*.apk
          if-no-files-found: error

  build-release-aab:
    name: Build Release App Bundle (.aab)
    runs-on: ubuntu-latest
    if: github.event_name == 'workflow_dispatch' && (github.event.inputs.build_target == 'release-aab' || github.event.inputs.build_target == 'both')

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3

      - name: Setup Gradle
        uses: gradle/actions/setup-gradle@v4

      - name: Grant execute permission for gradlew
        run: chmod +x gradlew

      - name: Build Release App Bundle (.aab)
        run: ./gradlew bundleRelease --no-daemon

      - name: Upload Release AAB
        uses: actions/upload-artifact@v4
        with:
          name: eq15-dsp-limiter-release-aab
          path: app/build/outputs/bundle/release/*.aab
          if-no-files-found: error
`;

  return [
    {
      id: 'dynamics-engine',
      name: 'DynamicsProcessingEngine.kt',
      path: 'app/src/main/java/com/rafa/eq15dsp/dsp/DynamicsProcessingEngine.kt',
      language: 'kotlin',
      summary: 'Native Android API 28+ 15-Band Pre-EQ, geometric-mean cutoffs, Pre-Amp, and Stereo Peak Limiter (linkGroup = 0).',
      content: dynamicsProcessingKt,
    },
    {
      id: 'biquad-engine',
      name: 'BiquadDspEngine.kt',
      path: 'app/src/main/java/com/rafa/eq15dsp/dsp/BiquadDspEngine.kt',
      language: 'kotlin',
      summary: 'Pure Kotlin Double-precision 15 RBJ peaking biquads (Transposed Direct Form II) + stereo-linked limiter & tanh safety ceiling.',
      content: biquadDspKt,
    },
    {
      id: 'test-generator',
      name: 'TestAudioGenerator.kt',
      path: 'app/src/main/java/com/rafa/eq15dsp/audio/TestAudioGenerator.kt',
      language: 'kotlin',
      summary: 'Rafa DSP Audio signal synthesizer wired directly to BiquadDspEngine for standalone EQ and OUT PEAK / LIMIT GR metering.',
      content: testAudioGeneratorKt,
    },
    {
      id: 'eq-service',
      name: 'EqualizerService.kt',
      path: 'app/src/main/java/com/rafa/eq15dsp/service/EqualizerService.kt',
      language: 'kotlin',
      summary: 'Foreground service listening for ACTION_OPEN/CLOSE_AUDIO_EFFECT_CONTROL_SESSION with global Session 0 fallback.',
      content: equalizerServiceKt,
    },
    {
      id: 'main-activity',
      name: 'MainActivity.kt',
      path: 'app/src/main/java/com/rafa/eq15dsp/ui/MainActivity.kt',
      language: 'kotlin',
      summary: 'Full Android UI controller with 15-band EQ faders, Pre-Amp, Rafa DSP Audio playback, and OUT PEAK / LIMIT GR meters.',
      content: mainActivityKt,
    },
    {
      id: 'gradle',
      name: 'app/build.gradle.kts',
      path: 'app/build.gradle.kts',
      language: 'gradle',
      summary: 'App module Gradle config targeting minSdk 28 / targetSdk 34 with release bundle optimization.',
      content: buildGradleKts,
    },
    {
      id: 'root-gradle',
      name: 'build.gradle.kts (root)',
      path: 'build.gradle.kts',
      language: 'gradle',
      summary: 'Root Gradle plugin declarations for AGP 8.5.2 and Kotlin 1.9.24.',
      content: rootBuildGradleKts,
    },
    {
      id: 'settings-gradle',
      name: 'settings.gradle.kts',
      path: 'settings.gradle.kts',
      language: 'gradle',
      summary: 'Gradle repository & :app module include configuration.',
      content: settingsGradleKts,
    },
    {
      id: 'gradle-props',
      name: 'gradle.properties',
      path: 'gradle.properties',
      language: 'gradle',
      summary: 'AndroidX and JVM memory flags for Gradle builds.',
      content: gradleProperties,
    },
    {
      id: 'gradle-wrapper-props',
      name: 'gradle-wrapper.properties',
      path: 'gradle/wrapper/gradle-wrapper.properties',
      language: 'gradle',
      summary: 'Gradle 8.7 distribution wrapper settings.',
      content: gradleWrapperProperties,
    },
    {
      id: 'proguard',
      name: 'proguard-rules.pro',
      path: 'app/proguard-rules.pro',
      language: 'gradle',
      summary: 'ProGuard keep rules for DSP engines and EqualizerService.',
      content: proguardRules,
    },
    {
      id: 'manifest',
      name: 'AndroidManifest.xml',
      path: 'app/src/main/AndroidManifest.xml',
      language: 'xml',
      summary: 'Permissions for MODIFY_AUDIO_SETTINGS and mediaPlayback foreground service registration.',
      content: manifestXml,
    },
    {
      id: 'build-sh',
      name: 'build-local-apk.sh',
      path: 'build-local-apk.sh',
      language: 'yaml',
      summary: 'One-command Linux/macOS script to build app-debug.apk and install via ADB.',
      content: buildLocalSh,
    },
    {
      id: 'build-bat',
      name: 'build-local-apk.bat',
      path: 'build-local-apk.bat',
      language: 'yaml',
      summary: 'One-command Windows script to build app-debug.apk and install via ADB.',
      content: buildLocalBat,
    },
    {
      id: 'workflow',
      name: 'build-apk.yml',
      path: '.github/workflows/build-apk.yml',
      language: 'yaml',
      summary: 'GitHub Actions workflow for Debug APK and Release App Bundle (.aab) builds.',
      content: workflowYml,
    },
  ];
}
