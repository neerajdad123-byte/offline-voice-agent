import * as FileSystem from 'expo-file-system/legacy';

import {
  type ModelInfo,
  type ModelProgress,
  ModelDownloadState,
} from '../types';

const MODEL_DIR = `${FileSystem.documentDirectory}models/`;

export type DownloadProgressCallback = (progress: ModelProgress) => void;

class SpeedTracker {
  private samples: Array<{ time: number; bytes: number }> = [];
  private readonly WINDOW_MS = 5000;
  private smoothedSpeedBps = 0;
  private readonly SMOOTHING_ALPHA = 0.4;

  reset() {
    this.samples = [];
    this.smoothedSpeedBps = 0;
  }

  update(bytesWritten: number, totalBytes: number): { speedBps: number; etaSeconds: number } {
    const now = Date.now();
    this.samples.push({ time: now, bytes: bytesWritten });

    this.samples = this.samples.filter((s) => now - s.time <= this.WINDOW_MS);

    if (this.samples.length < 2) {
      return { speedBps: Math.round(this.smoothedSpeedBps), etaSeconds: 0 };
    }

    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dt = (last.time - first.time) / 1000;
    const dBytes = last.bytes - first.bytes;
    const instantBps = dt > 0 ? dBytes / dt : 0;

    this.smoothedSpeedBps =
      this.smoothedSpeedBps === 0
        ? instantBps
        : this.SMOOTHING_ALPHA * instantBps + (1 - this.SMOOTHING_ALPHA) * this.smoothedSpeedBps;

    const speedBps = Math.max(0, Math.round(this.smoothedSpeedBps));
    const remainingBytes = Math.max(0, totalBytes - bytesWritten);
    const etaSeconds = speedBps > 0 ? Math.ceil(remainingBytes / speedBps) : 0;

    return { speedBps, etaSeconds };
  }
}

export async function checkModels(models: ModelInfo[]): Promise<{
  status: ModelDownloadState;
  missingModels: ModelInfo[];
  details: { [key: string]: { exists: boolean; sizeMatch: boolean; path: string } };
}> {
  const details: Record<string, { exists: boolean; sizeMatch: boolean; path: string }> = {};
  const missing: ModelInfo[] = [];

  const dirInfo = await FileSystem.getInfoAsync(MODEL_DIR);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(MODEL_DIR, { intermediates: true });
  }

  for (const model of models) {
    const filePath = `${MODEL_DIR}${model.filename}`;
    const fileInfo = await FileSystem.getInfoAsync(filePath);

    const exists = fileInfo.exists;
    // On some Android versions, FileSystem.getInfoAsync doesn't return `size`.
    // If size is reported, check it's close to expected (>= 80% to tolerate variations).
    // If size is not reported, trust the file exists to avoid re-downloading every launch.
    const sizeValid = exists
      ? fileInfo.size == null
        ? true
        : fileInfo.size >= model.expectedSize * 0.8
      : false;

    details[model.key] = { exists, sizeMatch: sizeValid, path: filePath };

    if (!exists || !sizeValid) {
      if (exists && fileInfo.size != null) {
        console.log(
          `[ModelManager] ${model.key}: file exists but size mismatch ` +
            `(${(fileInfo.size / 1024 / 1024).toFixed(1)} MB vs expected ${model.diskSizeMB} MB), re-downloading`,
        );
        await FileSystem.deleteAsync(filePath, { idempotent: true });
      }
      missing.push(model);
    } else {
      const sizeMB = fileInfo.size
        ? (fileInfo.size / 1024 / 1024).toFixed(1)
        : '~';
      console.log(`[ModelManager] ${model.key}: found (${sizeMB} MB)`);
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

export async function downloadModel(
  model: ModelInfo,
  onProgress?: DownloadProgressCallback,
): Promise<string> {
  const destPath = `${MODEL_DIR}${model.filename}`;
  const speedTracker = new SpeedTracker();
  const total = model.expectedSize;
  let maxBytesWritten = 0;
  let lastEmittedPercent = -1;
  const MIN_INTERVAL_MS = 500;
  let lastCallbackTime = 0;

  const downloadResumable = FileSystem.createDownloadResumable(
    model.url,
    destPath,
    {},
    (downloadProgress) => {
      const rawBytes = downloadProgress.totalBytesWritten;
      if (rawBytes > maxBytesWritten) {
        maxBytesWritten = rawBytes;
      }

      const percent = total > 0
        ? Math.round((maxBytesWritten / total) * 100)
        : 0;

      if (percent < lastEmittedPercent) return;

      const now = Date.now();
      const isMilestone = percent !== lastEmittedPercent;
      const isTimeElapsed = now - lastCallbackTime >= MIN_INTERVAL_MS;
      const isComplete = percent >= 100;

      if (!isMilestone && !isTimeElapsed && !isComplete) return;

      lastEmittedPercent = percent;
      lastCallbackTime = now;

      const { speedBps, etaSeconds } = speedTracker.update(maxBytesWritten, total);

      onProgress?.({
        modelKey: model.key,
        bytesWritten: maxBytesWritten,
        totalBytes: total,
        percent,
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

    onProgress?.({
      modelKey: model.key,
      bytesWritten: total,
      totalBytes: total,
      percent: 100,
      speedBps: 0,
      etaSeconds: 0,
    });

    return destPath;
  } catch (error: any) {
    await FileSystem.deleteAsync(destPath, { idempotent: true });
    throw new Error(
      `Failed to download ${model.displayName}: ${error.message}`,
    );
  }
}

export async function getModelPath(
  filename: string,
): Promise<string | null> {
  const filePath = `${MODEL_DIR}${filename}`;
  const fileInfo = await FileSystem.getInfoAsync(filePath);
  return fileInfo.exists ? filePath : null;
}

export function getTotalDownloadSize(models: ModelInfo[]): number {
  return models.reduce((sum, m) => sum + m.expectedSize, 0);
}
