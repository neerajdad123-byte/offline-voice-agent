/* ============================================================
 * Model Manager — Download & Verify Models on First Run
 *
 * Now tracks download speed (KB/s) and estimated time remaining
 * so the UI can show a real-time progress dashboard.
 *
 * STRATEGY:
 *   1. Check if model files exist with correct size
 *   2. If missing/corrupt → download from HuggingFace with progress
 *   3. Track speed: bytes delta / time delta (rolling 3s avg)
 *   4. Compute ETA: remaining bytes / speed
 *   5. Verify size for integrity
 *   6. Store in app sandbox: documents/models/
 *
 * MODEL RUNNERS:
 *   ASR:  whisper.rn v0.6.0 — ggml-small-q5_1.bin (181 MB)
 *   LLM:  llama.rn v0.12.4  — MiniCPM5-1B-Hindi-Instruct-Q3_K_M (560 MB)
 *
 * TOTAL DOWNLOAD: ~740 MB (needs WiFi for first run)
 * ============================================================ */

import * as FileSystem from 'expo-file-system/legacy';

import {
  type ModelInfo,
  type ModelProgress,
  ModelDownloadState,
} from '../types';

// ── Model Directory ───────────────────────────────────────────
const MODEL_DIR = `${FileSystem.documentDirectory}models/`;

// ── Model Definitions ─────────────────────────────────────────
const MODELS: ModelInfo[] = [
  {
    key: 'whisper',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
    filename: 'ggml-small-q5_1.bin',
    expectedSize: 189923328, // 181 MB
    sha256: '6fe57ddcfdd1c6b07cdcc73aaf620810ce5fc771',
    displayName: 'Speech Recognition (Whisper Small Q5_1)',
    diskSizeMB: 181,
  },
  {
    key: 'llm',
    url: 'https://huggingface.co/pankajpandey-dev/MiniCPM5-1B-Hindi-Instruct-v1-GGUF/resolve/main/MiniCPM5-1B-Hindi-Instruct-Q3_K_M.gguf',
    filename: 'MiniCPM5-1B-Hindi-Instruct-Q3_K_M.gguf',
    expectedSize: 559939584, // 560 MB
    sha256: null,
    displayName: 'Summarization (MiniCPM5 Hindi Q3_K_M)',
    diskSizeMB: 534,
  },
];

// ── Progress Callback ─────────────────────────────────────────
export type DownloadProgressCallback = (progress: ModelProgress) => void;

// ── Speed Tracker ─────────────────────────────────────────────
// Tracks bytes written vs time to compute download speed + ETA.
// Uses a rolling average to smooth out fluctuations.

class SpeedTracker {
  private samples: Array<{ time: number; bytes: number }> = [];
  private readonly WINDOW_MS = 3000; // 3-second rolling window

  reset() {
    this.samples = [];
  }

  /** Call on each progress update. Returns computed speed/eta. */
  update(bytesWritten: number, totalBytes: number): { speedBps: number; etaSeconds: number } {
    const now = Date.now();
    this.samples.push({ time: now, bytes: bytesWritten });

    // Keep only recent samples within the window
    this.samples = this.samples.filter((s) => now - s.time <= this.WINDOW_MS);

    if (this.samples.length < 3) {
      // Not enough samples yet — no reliable estimate
      return { speedBps: 0, etaSeconds: 0 };
    }

    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dt = (last.time - first.time) / 1000; // seconds
    const dBytes = last.bytes - first.bytes;

    const speedBps = dt > 0 ? Math.round(dBytes / dt) : 0;
    const remainingBytes = totalBytes - bytesWritten;
    const etaSeconds = speedBps > 0 ? Math.ceil(remainingBytes / speedBps) : 0;

    return { speedBps, etaSeconds };
  }
}

// ── Public API ────────────────────────────────────────────────

/**
 * Check if all model files exist with correct sizes.
 * Returns status + list of any missing/corrupt models.
 */
export async function checkModels(): Promise<{
  status: ModelDownloadState;
  missingModels: ModelInfo[];
  details: { [key: string]: { exists: boolean; sizeMatch: boolean; path: string } };
}> {
  const details: Record<string, { exists: boolean; sizeMatch: boolean; path: string }> = {};
  const missing: ModelInfo[] = [];

  // Ensure models directory exists
  const dirInfo = await FileSystem.getInfoAsync(MODEL_DIR);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(MODEL_DIR, { intermediates: true });
  }

  for (const model of MODELS) {
    const filePath = `${MODEL_DIR}${model.filename}`;
    const fileInfo = await FileSystem.getInfoAsync(filePath);

    const exists = fileInfo.exists;
    const sizeMatch = exists && fileInfo.size === model.expectedSize;

    details[model.key] = { exists, sizeMatch, path: filePath };

    if (!exists || !sizeMatch) {
      if (exists && !sizeMatch) {
        console.log(
          `[ModelManager] Deleting partial ${model.filename}: ` +
          `expected ${model.expectedSize}, got ${fileInfo.size}`,
        );
        await FileSystem.deleteAsync(filePath, { idempotent: true });
      }
      missing.push(model);
    } else {
      console.log(
        `[ModelManager] ${model.key}: found (${(fileInfo.size! / 1024 / 1024).toFixed(1)} MB)`,
      );
    }
  }

  return {
    status: missing.length === 0
      ? ModelDownloadState.Ready
      : ModelDownloadState.Downloading,
    missingModels: missing,
    details,
  };
}

/**
 * Download a single model file with progress tracking + speed/ETA.
 */
export async function downloadModel(
  model: ModelInfo,
  onProgress?: DownloadProgressCallback,
): Promise<string> {
  const destPath = `${MODEL_DIR}${model.filename}`;
  const speedTracker = new SpeedTracker();

  console.log(`[ModelManager] Downloading ${model.displayName}...`);

  const downloadResumable = FileSystem.createDownloadResumable(
    model.url,
    destPath,
    {}, // headers
    (downloadProgress) => {
      const { totalBytesExpectedToWrite, totalBytesWritten } = downloadProgress;
      const total = totalBytesExpectedToWrite || model.expectedSize;

      // Compute speed + ETA
      const { speedBps, etaSeconds } = speedTracker.update(totalBytesWritten, total);

      onProgress?.({
        modelKey: model.key,
        bytesWritten: totalBytesWritten,
        totalBytes: total,
        percent: total > 0
          ? Math.round((totalBytesWritten / total) * 100)
          : 0,
        speedBps,
        etaSeconds,
      });
    },
  );

  try {
    const result = await downloadResumable.downloadAsync();
    if (!result?.uri) {
      throw new Error(`No URI returned for ${model.key}`);
    }

    console.log(
      `[ModelManager] Downloaded ${model.displayName}: ${destPath}`,
    );

    return destPath;
  } catch (error: any) {
    await FileSystem.deleteAsync(destPath, { idempotent: true });
    throw new Error(
      `Failed to download ${model.displayName}: ${error.message}`,
    );
  }
}

/**
 * Get the file path for a model, or null if not downloaded.
 */
export async function getModelPath(
  modelKey: 'whisper' | 'llm',
): Promise<string | null> {
  const model = MODELS.find((m) => m.key === modelKey);
  if (!model) return null;

  const filePath = `${MODEL_DIR}${model.filename}`;
  const fileInfo = await FileSystem.getInfoAsync(filePath);

  return fileInfo.exists ? filePath : null;
}

/**
 * Get total download size in bytes.
 */
export function getTotalDownloadSize(): number {
  return MODELS.reduce((sum, m) => sum + m.expectedSize, 0);
}

/**
 * Get human-readable list of models for the download UI.
 */
export function getModelInfoList(): Array<{
  key: string;
  name: string;
  sizeMB: number;
  sizeLabel: string;
}> {
  return MODELS.map((m) => ({
    key: m.key,
    name: m.displayName,
    sizeMB: m.diskSizeMB,
    sizeLabel: `${m.diskSizeMB} MB`,
  }));
}
