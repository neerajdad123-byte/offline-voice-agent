/* ============================================================
 * WavRecorder — Expo Module for WAV Audio Recording (Android)
 *
 * Uses Android's AudioRecord API directly to capture raw 16-bit
 * PCM audio and saves it as a WAV file — exactly what whisper.cpp
 * expects (16 kHz, mono, 16-bit PCM WAV).
 *
 * WHY THIS MODULE EXISTS:
 *   - whisper.rn (whisper.cpp) requires WAV files as input
 *   - expo-audio outputs M4A/AAC (compressed) which whisper can't read
 *   - No existing RN library cleanly supports RN 0.85 + New Architecture
 *   - This is the simplest way to get clean WAV on Android
 *
 * MODULE STRUCTURE:
 *   index.ts                   ← JS/TS API (this file)
 *   expo-module.config.json    ← Module registration
 *   android/src/main/java/expo/modules/wavrecorder/
 *     ├── WavRecorderModule.kt ← Expo Module definition
 *     └── WavRecorder.kt       ← AudioRecord + WAV encoder
 *
 * USAGE:
 *   import { startWavRecording, stopWavRecording } from '../modules/WavRecorder';
 *
 *   startWavRecording();
 *   // ... wait ...
 *   const { filePath, durationMs } = await stopWavRecording();
 *   // filePath → whisper.rn transcribe()
 * ============================================================ */

import { requireNativeModule } from 'expo-modules-core';

import type { RecordingResult } from '../../types';

// The native module loaded by Expo Modules API.
// Name must match what's registered in the Kotlin module:
//   ModuleDefinition { Name("WavRecorder") }
const WavRecorder = requireNativeModule('WavRecorder');

// ── Public API ───────────────────────────────────────────────

/**
 * Start recording audio from the phone's microphone.
 *
 * Configures AudioRecord with:
 *   - Sample rate: 16000 Hz (whisper.cpp native)
 *   - Channel: mono
 *   - Encoding: 16-bit PCM
 *   - Source: CAMCORDER (front mic) or MIC (falls back)
 *
 * Call stopWavRecording() to get the WAV file.
 */
export function startWavRecording(): void {
  WavRecorder.startRecording();
}

/**
 * Stop the current recording session and save the captured PCM
 * data as a WAV file in the app's cache directory.
 *
 * @returns RecordingResult with file path, duration, and sample rate
 */
export async function stopWavRecording(): Promise<RecordingResult> {
  const result: RecordingResult = await WavRecorder.stopRecording();
  return result;
}

/**
 * Check if the app has microphone permission on Android.
 * iOS always returns true in this module.
 *
 * @returns true if permission is granted
 */
export async function hasMicPermission(): Promise<boolean> {
  return await WavRecorder.hasMicPermission();
}

/**
 * Request microphone permission from the user.
 * On Android, this shows the system permission dialog.
 *
 * @returns true if permission was granted
 */
export async function requestMicPermissionNative(): Promise<boolean> {
  return await WavRecorder.requestMicPermission();
}
