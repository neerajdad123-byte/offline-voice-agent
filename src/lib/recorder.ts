import { AudioStudioModule } from '@siteed/audio-studio';
import * as FileSystem from 'expo-file-system/legacy';
import { Haptics } from 'expo-haptics';

let isRecording = false;

/**
 * Normalize file URI to plain absolute filesystem path.
 *
 * `@siteed/audio-studio` returns `file:/data/...` (single slash after `file:`)
 * from `java.io.File.toURI().toString()`. We need a plain absolute path
 * (no scheme) so downstream consumers (whisper.rn, React Native FS, etc.)
 * can append the correct `file://` prefix themselves.
 */
function normalizePath(uri: string): string {
  if (!uri) return uri;
  let p = uri;
  if (p.startsWith('file://')) {
    p = p.slice('file://'.length);
  } else if (p.startsWith('file:/')) {
    p = '/' + p.slice('file:/'.length);
  }
  return p;
}

export async function initRecorder(): Promise<void> {
}

export async function requestMicPermission(): Promise<boolean> {
  const perm = await AudioStudioModule.requestPermissionsAsync();
  return perm?.granted ?? false;
}

export async function checkMicPermission(): Promise<boolean> {
  const perm = await AudioStudioModule.getPermissionsAsync();
  return perm?.granted ?? false;
}

export async function startRecording(): Promise<void> {
  if (isRecording) {
    throw new Error('Already recording. Stop first.');
  }

  try {
    // 🎯 HAPTIC: Medium impact on recording start
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const result = await AudioStudioModule.startRecording({
      sampleRate: 16000,
      channels: 1,
      encoding: 'pcm_16bit',
      output: { primary: { format: 'wav' } },
      interval: 0,
      keepAwake: false,
      showNotification: false,
    });
    isRecording = true;
    console.log('[Recorder] Recording started (16kHz mono PCM -> WAV)');
  } catch (error: any) {
    isRecording = false;
    // 🎯 HAPTIC: Error notification
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    throw new Error(`Failed to start recording: ${error.message}`);
  }
}

export async function stopRecording(): Promise<{
  filePath: string;
  durationMs: number;
  sampleRate: number;
}> {
  if (!isRecording) {
    throw new Error('Not recording. Start recording first.');
  }

  try {
    const result = await AudioStudioModule.stopRecording();
    isRecording = false;

    // 🎯 HAPTIC: Light impact on stop
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    const rawUri = result?.fileUri ?? '';
    const filePath = normalizePath(rawUri);
    const durationMs = result?.durationMs ?? 0;
    const sampleRate = result?.sampleRate ?? 16000;
    const reportedSize = (result as any)?.size ?? 0;

    // Use the size reported by AudioStudioModule directly.
    // FileSystem.getInfoAsync may not return size on some Android versions.
    let fileSize = reportedSize;
    try {
      const info = await FileSystem.getInfoAsync(filePath);
      if (info.exists && typeof (info as any).size === 'number') {
        fileSize = (info as any).size;
      }
    } catch (e) {
      console.warn('[Recorder] Could not stat file:', e);
    }

    console.log(
      `[Recorder] Stopped: ${filePath} | ${durationMs}ms @ ${sampleRate}Hz | ${fileSize} bytes (reported: ${reportedSize})`,
    );

    if (fileSize <= 44) {
      throw new Error(
        `Recording is empty (${fileSize} bytes — only WAV header, no audio). ` +
        `Try recording for longer.`,
      );
    }

    return { filePath, durationMs, sampleRate };
  } catch (error: any) {
    isRecording = false;
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    throw new Error(`Failed to stop recording: ${error.message}`);
  }
}

export function isRecordingActive(): boolean {
  return isRecording;
}

export function resetRecorder(): void {
  isRecording = false;
}
