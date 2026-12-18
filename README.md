EQ-15 DSP Limiter (Android Kotlin)
Android 15-Band Graphic Equalizer DSP + Stereo Peak Limiter app written in Kotlin (minSdk 28 / Android 9+, targetSdk 34 / Android 14).
Dual DSP Architecture
DynamicsProcessingEngine.kt — Native Android android.media.audiofx.DynamicsProcessing (API 28+):
15-Band Pre-EQ (ISO 2/3-octave: 25, 40, 63, 100, 160, 250, 400, 630, 1k, 1.6k, 2.5k, 4k, 6.3k, 10k, 16k Hz) with geometric-mean cutoff frequencies.
Pre-Amp / Input Gain (-15 dB to +15 dB).
Stereo-Linked Peak Limiter (linkGroup = 0) with Threshold, Ratio, Attack, Release, and Post-Gain (Makeup Gain).
Hosted inside EqualizerService (foreground service listening for ACTION_OPEN_AUDIO_EFFECT_CONTROL_SESSION / ACTION_CLOSE_AUDIO_EFFECT_CONTROL_SESSION with global Session 0 fallback).
BiquadDspEngine.kt + TestAudioGenerator.kt — Pure Kotlin software DSP (Double precision):
15 RBJ peaking biquad filters (Transposed Direct Form II) with bandwidth compensation.
Stereo-linked envelope-follower limiter + tanh soft-clip safety ceiling.
Wired directly to Rafa DSP Audio so the 15-band EQ and OUT PEAK / LIMIT GR meters can be verified without external apps.
