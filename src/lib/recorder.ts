/* ============================================================
 * WAV Recorder — Wraps WavRecorder native module
 *
 * Provides a simple recording API with permission handling.
 * Under the hood uses Android AudioRecord via the WavRecorder
 * Kotlin native module (Expo Modules API).
 *
 * AUDIO OUTPUT (WAV):
 *   - 16 kHz sample rate (native whisper.cpp rate)
 *   - Mono channel
 *   - 16-bit PCM (signed little-endian)
 *   - WAV container format (RIFF/WAVE header)
 *
 * WHY NOT expo-audio:
 *   expo-audio records to compressed M4A/AAC. whisper.cpp
 *   can only read raw PCM (WAV) or optionally MP3. We'd need
 *   to decode AAC → PCM which requires a native decoder.
 *
 * FLOW:
 *   1. App requests mic permission
 *   2. User taps Record → startRecording()
 *   3. AudioRecord captures raw PCM into memory buffer
 *   4. User taps Stop → stopRecording() writes WAV & returns path
 *   5. WAV path → whisper.rn transcribe()
 * ============================================================ */

import {
  startWavRecording,
  stopWavRecording,
  hasMicPermission,
  requestMicPermissionNative,
} from '../modules/WavRecorder';

// ── State ────────────────────────────────────────────────────
let isRecording = false;

// ── Public API ───────────────────────────────────────────────

/**
 * Initialize the recorder.
 *
 * Currently a no-op (initialization happens on first start()),
 * but exists as a hook point for future prep work.
 */
export async function initRecorder(): Promise<void> {
  // No-op for now
}

/**
 * Request microphone permission from the user.
 *
 * On Android, this triggers the system permission dialog.
 * Must be called before startRecording().
 *
 * @returns true if permission is granted
 */
export async function requestMicPermission(): Promise<boolean> {
  const alreadyGranted = await hasMicPermission();
  if (alreadyGranted) return true;

  const granted = await requestMicPermissionNative();
  return granted;
}

/**
 * Check if microphone permission is currently granted.
 */
export async function checkMicPermission(): Promise<boolean> {
  return hasMicPermission();
}

/**
 * Start recording audio from the microphone.
 *
 * Non-blocking. The audio data accumulates in an internal buffer
 * until stopRecording() is called.
 *
 * Must call requestMicPermission() first.
 *
 * @throws if called while already recording
 */
export async function startRecording(): Promise<void> {
  if (isRecording) {
    throw new Error('Already recording. Stop first.');
  }

  try {
    startWavRecording();
    isRecording = true;
    console.log('[Recorder] Recording started (16kHz mono PCM → WAV)');
  } catch (error: any) {
    isRecording = false;
    throw new Error(`Failed to start recording: ${error.message}`);
  }
}

/**
 * Stop recording and return the WAV file path and metadata.
 *
 * This blocks briefly while the WAV file is written to disk.
 *
 * @returns { filePath, durationMs, sampleRate }
 */
export async function stopRecording(): Promise<{
  filePath: string;
  durationMs: number;
  sampleRate: number;
}> {
  if (!isRecording) {
    throw new Error('Not recording. Start recording first.');
  }

  try {
    const result = await stopWavRecording();
    isRecording = false;

    console.log(
      `[Recorder] Stopped: ${result.filePath} | ${result.durationMs}ms @ ${result.sampleRate}Hz`,
    );

    return result;
  } catch (error: any) {
    isRecording = false;
    throw new Error(`Failed to stop recording: ${error.message}`);
  }
}

/**
 * Check if the recorder is currently active.
 */
export function isRecordingActive(): boolean {
  return isRecording;
}

/**
 * Reset the recorder state.
 */
export function resetRecorder(): void {
  isRecording = false;
}
