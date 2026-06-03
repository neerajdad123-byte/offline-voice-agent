/* ============================================================
 * useVoicePipeline — Orchestration Hook
 *
 * Manages the complete state machine for:
 *   1️⃣ Download / verify models (called on app start)
 *   2️⃣ Record audio → WAV (triggered by user)
 *   3️⃣ Load whisper → Transcribe → Release whisper
 *   4️⃣ Load LLM → Summarize → Release LLM
 *   5️⃣ Show result
 *
 * NEW: Maintains an in-app log array so the phone screen
 *      shows real-time progress messages side-by-side with the UI.
 *
 * STATE MACHINE:
 *   Idle ──tap Record──▶ Recording ──tap Stop──▶ Transcribing
 *     ▲                                              │
 *     │                                    Summarizing ◀┘
 *     │                                              │
 *     └───────── Complete ◀──────────────────────────┘
 *     │
 *     └───────── Error ──tap Try Again──┘
 *
 * MODEL RUNNERS:
 *   ASR: whisper.rn v0.6.0 — ggml-small-q5_1.bin (181 MB)
 *   LLM: llama.rn  v0.12.4 — MiniCPM5-1B-Hindi-Instruct-Q3_K_M (534 MB)
 * ============================================================ */

import { useState, useCallback, useRef } from 'react';

import {
  type PipelineResult,
  type PipelineError,
  type ModelProgress,
  type LogEntry,
  PipelineState,
  ModelDownloadState,
  MODEL_RUNNERS,
} from '../types';

import {
  startRecording,
  stopRecording,
  initRecorder,
  requestMicPermission,
  resetRecorder,
} from '../lib/recorder';

import {
  loadWhisperModel,
  transcribeAudio,
  releaseWhisper,
} from '../lib/transcribe';

import {
  loadLlamaModel,
  summarizeTranscript,
  releaseLlama,
} from '../lib/summarize';

import {
  checkModels,
  downloadModel,
  type DownloadProgressCallback,
} from '../lib/model-manager';

// ── Log helpers ──────────────────────────────────────────────

let _logIdCounter = 0;

function makeLog(
  level: LogEntry['level'],
  message: string,
): LogEntry {
  const d = new Date();
  const ts = d.toTimeString().slice(0, 8);
  return { id: ++_logIdCounter, timestamp: ts, level, message };
}

// ── Hook Return Type ─────────────────────────────────────────

export interface UseVoicePipelineReturn {
  state: PipelineState;
  modelDownloadState: ModelDownloadState;
  modelProgress: ModelProgress[];
  result: PipelineResult | null;
  error: PipelineError | null;
  statusMessage: string;
  /** In-app logs for debug overlay */
  logs: LogEntry[];
  /** Info about which model runners the app uses */
  modelRunners: typeof MODEL_RUNNERS;

  initializeModels: (onProgress?: DownloadProgressCallback) => Promise<void>;
  beginRecording: () => Promise<void>;
  finishRecording: () => Promise<void>;
  reset: () => void;
  clearError: () => void;
  clearLogs: () => void;
}

// ── Hook ─────────────────────────────────────────────────────

export function useVoicePipeline(): UseVoicePipelineReturn {
  const [state, setState] = useState<PipelineState>(PipelineState.Idle);
  const [modelDownloadState, setModelDownloadState] =
    useState<ModelDownloadState>(ModelDownloadState.Checking);
  const [modelProgress, setModelProgress] = useState<ModelProgress[]>([]);
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [error, setError] = useState<PipelineError | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  // Guard against concurrent runs
  const isProcessingRef = useRef(false);
  // Track which step we're on for error reporting
  const currentStepRef = useRef<'transcribing' | 'summarizing'>('transcribing');

  // ── Log helpers ────────────────────────────────────────────

  const addLog = useCallback((level: LogEntry['level'], message: string) => {
    const entry = makeLog(level, message);
    setLogs((prev) => [...prev.slice(-99), entry]); // keep last 100
  }, []);

  // ── 1. Model Initialization ───────────────────────────────

  const initializeModels = useCallback(
    async (externalOnProgress?: DownloadProgressCallback) => {
      addLog('info', 'Checking model files...');
      setModelDownloadState(ModelDownloadState.Checking);
      setStatusMessage('Checking model files...');

      try {
        addLog('info', `ASR runner: ${MODEL_RUNNERS.asr.name} (${MODEL_RUNNERS.asr.model})`);
        addLog('info', `LLM runner: ${MODEL_RUNNERS.llm.name} (${MODEL_RUNNERS.llm.model})`);

        const { status, missingModels } = await checkModels();

        if (status === ModelDownloadState.Ready) {
          addLog('success', 'All models already on device ✓');
          setModelDownloadState(ModelDownloadState.Ready);
          setStatusMessage('All models ready ✓');
          return;
        }

        // Download missing models
        setModelDownloadState(ModelDownloadState.Downloading);
        addLog('info', `${missingModels.length} model(s) need downloading (${missingModels.reduce((s, m) => s + m.diskSizeMB, 0)} MB total)`);

        for (const model of missingModels) {
          addLog('info', `Downloading ${model.displayName} (${model.diskSizeMB} MB)...`);
          setStatusMessage(`Downloading ${model.displayName} (${model.diskSizeMB} MB)...`);

          await downloadModel(model, (progress) => {
            setModelProgress((prev) => {
              const filtered = prev.filter((p) => p.modelKey !== model.key);
              return [...filtered, progress];
            });

            // Log every 10% for visible progress
            if (progress.percent % 10 === 0 || progress.percent === 100) {
              const speedKbps = progress.speedBps
                ? ` @ ${(progress.speedBps / 1024).toFixed(0)} KB/s`
                : '';
              const eta = progress.etaSeconds
                ? ` — ${Math.ceil(progress.etaSeconds / 60)}m ${progress.etaSeconds % 60}s remaining`
                : '';
              addLog('info', `${model.displayName}: ${progress.percent}%${speedKbps}${eta}`);
            }

            externalOnProgress?.(progress);
          });

          addLog('success', `${model.displayName} downloaded ✓`);
        }

        setModelDownloadState(ModelDownloadState.Ready);
        addLog('success', 'All models ready! Tap record to start. ✓');
        setStatusMessage('All models ready ✓');
      } catch (err: any) {
        addLog('error', `Model download failed: ${err.message}`);
        setModelDownloadState(ModelDownloadState.Failed);
        setError({
          step: 'model_prep',
          message: `Model download failed: ${err.message}. Check internet and storage.`,
        });
      }
    },
    [addLog],
  );

  // ── 2. Recording ──────────────────────────────────────────

  const beginRecording = useCallback(async () => {
    if (state !== PipelineState.Idle) return;

    try {
      addLog('info', 'Requesting microphone permission...');
      const hasPermission = await requestMicPermission();
      if (!hasPermission) {
        addLog('error', 'Microphone permission denied ❌');
        throw new Error('Microphone permission is required to record audio');
      }
      addLog('success', 'Mic permission granted ✓');

      await initRecorder();
      await startRecording();

      setState(PipelineState.Recording);
      addLog('info', 'Recording started... tap stop when done 🎙️');
      setStatusMessage('Recording... tap stop when done');
    } catch (err: any) {
      addLog('error', `Recording failed: ${err.message}`);
      setState(PipelineState.Error);
      setError({ step: 'recording', message: err.message });
    }
  }, [state, addLog]);

  // ── 3+4. Process Recording → Transcribe → Summarize ──────

  const finishRecording = useCallback(async () => {
    if (state !== PipelineState.Recording || isProcessingRef.current) return;

    isProcessingRef.current = true;

    try {
      // Stop recording and get WAV file
      addLog('info', 'Stopping recording...');
      const { filePath, durationMs } = await stopRecording();
      addLog('info', `Recorded ${(durationMs / 1000).toFixed(1)}s audio ✓`);
      addLog('info', `Audio saved: ${filePath}`);

      // ── Transcribe ──
      setState(PipelineState.Transcribing);
      addLog('info', `Loading ASR model (${MODEL_RUNNERS.asr.model})...`);
      setStatusMessage('Transcribing audio...');

      const whisperPath = await getModelPath('whisper');
      if (!whisperPath) throw new Error('Whisper model not found');

      await loadWhisperModel(whisperPath);
      const transcribeStart = Date.now();
      addLog('info', 'Running transcription...');
      currentStepRef.current = 'transcribing';
      const transcribeResult = await transcribeAudio(filePath);
      await releaseWhisper();

      const transcribeMs = Date.now() - transcribeStart;
      addLog('success', `Transcription done in ${transcribeMs}ms ✓`);

      if (!transcribeResult.text || transcribeResult.text.length === 0) {
        addLog('warn', 'No speech detected — try speaking closer 🔊');
        throw new Error('No speech detected. Try speaking closer to the mic.');
      }
      addLog('info', `Transcript: "${transcribeResult.text.slice(0, 80)}..."`);

      // ── Summarize ──
      setState(PipelineState.Summarizing);
      setStatusMessage('Summarizing...');
      addLog('info', `Loading LLM (${MODEL_RUNNERS.llm.model})...`);

      const llmPath = await getModelPath('llm');
      if (!llmPath) throw new Error('LLM model not found');

      await loadLlamaModel(llmPath);
      const summarizeStart = Date.now();
      addLog('info', 'Running summarization...');
      currentStepRef.current = 'summarizing';
      const summaryResult = await summarizeTranscript(transcribeResult.text);
      await releaseLlama();

      const summarizeMs = Date.now() - summarizeStart;
      addLog('success', `Summarization done in ${summarizeMs}ms (${summaryResult.tokensGenerated} tokens) ✓`);

      // ── Parse result ──
      let parsed: Partial<PipelineResult> = {};
      try {
        parsed = JSON.parse(summaryResult.text);
        addLog('info', `Key points: ${parsed.keyPoints?.length || 0} | Decisions: ${parsed.decisions?.length || 0} | Actions: ${parsed.actionItems?.length || 0}`);
        if (parsed.phoneNumbers?.length) addLog('info', `📞 Phones found: ${parsed.phoneNumbers.join(', ')}`);
        if (parsed.emails?.length) addLog('info', `📧 Emails found: ${parsed.emails.join(', ')}`);
        if (parsed.importantDates?.length) addLog('info', `📅 Dates found: ${parsed.importantDates.join(', ')}`);
      } catch {
        addLog('warn', 'Could not parse JSON — showing raw summary');
      }

      // ── Complete ──
      setState(PipelineState.Complete);
      addLog('success', `Done! ${(durationMs / 1000).toFixed(0)}s audio → ${transcribeMs}ms transcribe → ${summarizeMs}ms summarize ✓`);
      setStatusMessage('Done ✓');

      setResult({
        transcript: transcribeResult.text,
        summary: parsed.summary || summaryResult.text,
        keyPoints: parsed.keyPoints || [],
        decisions: parsed.decisions || [],
        actionItems: parsed.actionItems || [],
        phoneNumbers: parsed.phoneNumbers || [],
        emails: parsed.emails || [],
        importantDates: parsed.importantDates || [],
        audioDurationSec: Math.round(durationMs / 1000),
        transcriptionMs: transcribeMs,
        summarizationMs: summarizeMs,
      });
    } catch (err: any) {
      await releaseWhisper().catch(() => {});
      await releaseLlama().catch(() => {});

      addLog('error', `Pipeline error: ${err.message}`);
      setState(PipelineState.Error);
      setError({
        step: currentStepRef.current,
        message: err.message,
      });
    } finally {
      isProcessingRef.current = false;
    }
  }, [state, addLog]);

  // ── Reset ─────────────────────────────────────────────────

  const reset = useCallback(() => {
    setState(PipelineState.Idle);
    setResult(null);
    setError(null);
    setStatusMessage('');
    resetRecorder();
    isProcessingRef.current = false;
    addLog('info', 'Reset — ready for new recording');
  }, [addLog]);

  const clearError = useCallback(() => {
    setState(PipelineState.Idle);
    setError(null);
    setStatusMessage('');
    addLog('info', 'Error cleared — try again');
  }, [addLog]);

  const clearLogs = useCallback(() => {
    setLogs([]);
  }, []);

  return {
    state,
    modelDownloadState,
    modelProgress,
    result,
    error,
    statusMessage,
    logs,
    modelRunners: MODEL_RUNNERS,
    initializeModels,
    beginRecording,
    finishRecording,
    reset,
    clearError,
    clearLogs,
  };
}

// ── Internal Helper ──────────────────────────────────────────

async function getModelPath(
  modelKey: 'whisper' | 'llm',
): Promise<string | null> {
  const { getModelPath } = await import('../lib/model-manager');
  return getModelPath(modelKey);
}
