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
Build a Release App Bundle (.aab)
Debug APK Build
GitHub Actions: run the Build Android APK workflow (.github/workflows/build-apk.yml).
Gemini 4 Hydrogen
Running for Ran for 3m 33s

Thinking…
Configure branding, typography, and theme styles
In progress
Implement double-precision biquad and limiter DSP engine
Not started
Build interactive 15-band EQ console and live meters
Not started
Add dual-architecture analyzer and Kotlin build suite
Not started
Verify compilation and lint checks
Not started
Built the EQ-15 DSP Limiter workstation featuring a real-time 15-band ISO 2/3-octave graphic equalizer (25 Hz to 16 kHz), Pre-Amp (-15 to +15 dB), Stereo-Linked Peak Limiter (linkGroup = 0), tanh soft-clip safety ceiling, and Rafa DSP Audio signal playback with live OUT PEAK, LIMIT GR, and FFT spectrum metering.
You can switch to Dual Architecture to inspect live geometric-mean cutoffs and double-precision Transposed Direct Form II RBJ biquad coefficients, or open Kotlin Source and Release Build to view, copy, or download the complete Android Kotlin project (.zip) including DynamicsProcessingEngine.kt, BiquadDspEngine.kt, TestAudioGenerator.kt, EqualizerService.kt, and .github/workflows/build-apk.yml.
Tambahkan github/workflows/build-apk.yml
Gemini 4 Hydrogen
Ran for 34s

Worked for 34s
Workflow GitHub Actions Build Android APK telah ditambahkan di .github/workflows/build-apk.yml dan disinkronkan ke paket proyek Android yang dapat diunduh dari tab Release Build.
Workflow ini menyiapkan JDK 17, Android SDK, dan Gradle untuk membangun Debug APK (./gradlew assembleDebug) maupun Release App Bundle (./gradlew bundleRelease) melalui workflow_dispatch, lalu mengunggah artefak .apk dan .aab secara otomatis.
Build apk lokal untuk di pasang di hp
Gemini 4 Hydrogen
Ran for 1m 13s

Worked for 1m 13s
Lingkungan sandbox ini hanya menjalankan Node.js tanpa JDK 17, Gradle, atau Android SDK, sehingga file biner .apk tidak dapat dikompilasi langsung di sini.
Sebagai solusinya, paket proyek Android pada tombol Download Android Project (.zip) di tab Release Build kini sudah dilengkapi konfigurasi Gradle root (settings.gradle.kts, build.gradle.kts, gradle.properties, gradle-wrapper.properties), antarmuka penuh di MainActivity.kt, serta skrip build-local-apk.sh / build-local-apk.bat untuk membangun app-debug.apk di komputer Anda (atau melalui workflow GitHub Actions Build Android APK) dan memasangnya ke HP via ADB atau salin file .apk.
