/* ============================================================
 * Voice Agent V1 — Entry Point
 *
 * Wires useVoicePipeline hook to RecordScreen UI.
 *
 * APP ARCHITECTURE:
 *
 *   App.tsx ← stateless connector
 *     └─ useVoicePipeline ← state machine + business logic
 *     │    ├─ lib/recorder.ts        (WavRecorder module)
 *     │    ├─ lib/transcribe.ts      (whisper.rn v0.6.0)
 *     │    ├─ lib/summarize.ts       (llama.rn v0.12.4)
 *     │    └─ lib/model-manager.ts   (download/verify)
 *     └─ RecordScreen ← full UI with logs, video, progress
 *
 * MODEL RUNNERS:
 *   ASR: whisper.rn v0.6.0 — ggml-small-q5_1.bin (181 MB)
 *   LLM: llama.rn  v0.12.4 — MiniCPM5-1B-Hindi-Instruct-Q3_K_M (534 MB)
 *
 * BUILD:
 *   npx eas build --platform android --profile preview
 * ============================================================ */

import React, { useEffect, useCallback } from 'react';
import { StatusBar } from 'expo-status-bar';

import RecordScreen from './src/screens/RecordScreen';
import { useVoicePipeline } from './src/hooks/useVoicePipeline';

export default function App() {
  const {
    state: pipelineState,
    modelDownloadState,
    modelProgress,
    result,
    error,
    statusMessage,
    logs,
    modelRunners,
    initializeModels,
    beginRecording,
    finishRecording,
    reset,
    clearError,
    clearLogs,
  } = useVoicePipeline();

  // ── Initialize models on mount ─────────────────────────────
  useEffect(() => {
    initializeModels().catch((err: any) =>
      console.error('Model init failed:', err),
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Handlers ───────────────────────────────────────────────

  const handleRecordPress = useCallback(() => {
    beginRecording().catch(console.error);
  }, [beginRecording]);

  const handleStopPress = useCallback(() => {
    finishRecording().catch(console.error);
  }, [finishRecording]);

  const handleRetryDownload = useCallback(() => {
    initializeModels().catch(console.error);
  }, [initializeModels]);

  // ── Render ─────────────────────────────────────────────────
  return (
    <>
      <StatusBar style="light" />
      <RecordScreen
        pipelineState={pipelineState}
        modelDownloadState={modelDownloadState}
        modelProgress={modelProgress}
        result={result}
        error={error}
        statusMessage={statusMessage}
        logs={logs}
        modelRunners={modelRunners}
        onRecordPress={handleRecordPress}
        onStopPress={handleStopPress}
        onReset={reset}
        onClearError={clearError}
        onRetryDownload={handleRetryDownload}
        onClearLogs={clearLogs}
      />
    </>
  );
}
