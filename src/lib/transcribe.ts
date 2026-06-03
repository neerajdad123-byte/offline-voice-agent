/* ============================================================
 * On-Device Transcription — whisper.rn v0.6.0 binding
 *
 * Wraps whisper.rn (React Native binding of whisper.cpp) to
 * transcribe Hinglish/Hindi audio recordings on-device.
 *
 * AUDIO INPUT:
 *   Must be a WAV file with:
 *   - 16 kHz sample rate
 *   - Mono channel
 *   - 16-bit PCM encoding
 *   ── Exactly what recorder.ts produces.
 *
 * MODEL:
 *   ggml-small-q5_1.bin (181 MB, pre-quantized GGML)
 *   - Whisper "small" multilingual — supports 96 languages incl Hindi
 *   - Q5_1 quantization — good accuracy / size tradeoff
 *   - Download: ggerganov/whisper.cpp on HuggingFace
 *
 * LANGUAGE:
 *   We set `language: 'hi'` which activates the Hindi decoder
 *   in the multilingual model. It handles Hinglish code-switching
 *   reasonably well (English words are in the multilingual vocab).
 *
 * MEMORY MANAGEMENT:
 *   After transcribe(), call releaseWhisper() to free ~400-500 MB.
 *   This is CRITICAL before loading the LLM on 4 GB phones.
 *
 * API NOTE (whisper.rn v0.6.0):
 *   - initWhisper() takes { filePath, isBundleAsset?, useGpu? }
 *     No nThreads in init — it's a TranscribeOption now.
 *   - Thread count goes in transcribe() as `maxThreads`
 *   - transcribe() returns { promise, stop, halt } — we await promise
 *   - The result has { result, language, segments, isAborted }
 * ============================================================ */

import { initWhisper, releaseAllWhisper } from 'whisper.rn';
import type { WhisperContext } from 'whisper.rn';

import { DEFAULTS } from '../types';
import type { TranscribeOptions, TranscribeResult } from '../types';

// ── Internal State ────────────────────────────────────────────
let _whisperContext: WhisperContext | null = null;
let _currentModelPath: string | null = null;

// ── Public API ────────────────────────────────────────────────

/**
 * Load the whisper model into memory.
 *
 * MUST be called before `transcribe()`. After transcription,
 * call `releaseWhisper()` to free memory for the LLM.
 *
 * @param modelPath  - Absolute path to the GGML model file
 * @param useGpu     - Attempt GPU acceleration (iOS only, ignore on Android)
 */
export async function loadWhisperModel(
  modelPath: string,
  useGpu: boolean = false,
): Promise<void> {
  if (_whisperContext) {
    await _whisperContext.release();
    _whisperContext = null;
  }

  try {
    // Normalize file:// prefix
    const filePath = modelPath.startsWith('file://')
      ? modelPath
      : `file://${modelPath}`;

    // v0.6.0: initWhisper only takes these options (no nThreads here)
    _whisperContext = await initWhisper({
      filePath,
      // isBundleAsset: false,  // not bundled for v1
      useGpu, // iOS only, ignored on Android
    });

    _currentModelPath = modelPath;
    console.log('[Transcribe] Model loaded:', modelPath);
  } catch (error: any) {
    _whisperContext = null;
    _currentModelPath = null;
    console.error('[Transcribe] Load failed:', error.message);
    throw new Error(
      `Failed to load whisper model: ${error.message}. ` +
      `Make sure the model file exists at: ${modelPath}`,
    );
  }
}

/**
 * Transcribe a WAV audio file using the loaded whisper model.
 *
 * Pipeline:
 *   1. Validate model is loaded
 *   2. Call whisper.rn transcribe with Hindi language
 *   3. Extract result text
 *   4. Return transcribed text + timing info
 *
 * @param audioPath  - Absolute path to the WAV file
 * @param options    - TranscribeOptions (language, maxThreads, etc.)
 * @returns          - TranscribeResult with text and inference time
 */
export async function transcribeAudio(
  audioPath: string,
  options: TranscribeOptions = {},
): Promise<TranscribeResult> {
  if (!_whisperContext) {
    throw new Error('Whisper model not loaded. Call loadWhisperModel() first.');
  }

  const startTime = Date.now();

  try {
    // Normalize file path
    const filePath = audioPath.startsWith('file://')
      ? audioPath
      : `file://${audioPath}`;

    // v0.6.0: transcribe returns { promise, stop, halt }
    const { promise } = _whisperContext.transcribe(filePath, {
      language: options.language ?? DEFAULTS.ASR_LANGUAGE,
      maxThreads: options.maxThreads ?? DEFAULTS.ASR_MAX_THREADS,
      temperature: options.temperature ?? 0.0,
      beamSize: options.beamSize ?? 5,
      maxLen: options.maxLen,
      translate: options.translate ?? false,
      prompt: options.prompt,
    });

    // Await the result
    const result = await promise;

    const inferenceMs = Date.now() - startTime;

    if (!result.result || result.result.trim().length === 0) {
      console.warn('[Transcribe] Empty result — no speech detected?');
      // Return empty but don't throw — caller can decide
      return {
        text: '',
        inferenceMs,
        language: result.language,
      };
    }

    console.log(
      `[Transcribe] Done in ${(inferenceMs / 1000).toFixed(1)}s | ` +
      `${result.result.length} chars | lang: ${result.language}`,
    );

    return {
      text: result.result.trim(),
      inferenceMs,
      language: result.language,
    };
  } catch (error: any) {
    console.error('[Transcribe] Failed:', error.message);
    throw new Error(`Transcription failed: ${error.message}`);
  }
}

/**
 * Release the whisper model from memory.
 *
 * CRITICAL: Call this before loading the LLM model on
 * memory-constrained devices (< 4 GB RAM). Frees ~400-500 MB.
 */
export async function releaseWhisper(): Promise<void> {
  if (_whisperContext) {
    try {
      await _whisperContext.release();
    } catch (error: any) {
      console.warn('[Transcribe] Release error:', error.message);
    }
    _whisperContext = null;
    _currentModelPath = null;
    console.log('[Transcribe] Model released from memory');
  }
}

/**
 * Check whether the whisper model is currently loaded in memory.
 */
export function isWhisperLoaded(): boolean {
  return _whisperContext !== null;
}

/**
 * Get the model path of the currently loaded model.
 */
export function getLoadedModelPath(): string | null {
  return _currentModelPath;
}
