import { useState, useCallback, useRef, useEffect, useMemo } from 'react';

import {
  type PipelineResult,
  type PipelineError,
  type ModelProgress,
  type ModelInfo,
  type LogEntry,
  type ModelRunnerInfo,
  PipelineState,
  ModelDownloadState,
  getDefaultModels,
  getRunnerInfo,
  ASR_MODEL_CHOICES,
  LLM_MODEL_CHOICES,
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
} from '../lib/model-manager';

const PROGRESS_FLUSH_MS = 500;
const PROGRESS_BUFFER_MAX = 8;

let _logIdCounter = 0;

function makeLog(level: LogEntry['level'], message: string): LogEntry {
  const d = new Date();
  const ts = d.toTimeString().slice(0, 8);
  return { id: ++_logIdCounter, timestamp: ts, level, message };
}

export interface UseVoicePipelineReturn {
  state: PipelineState;
  modelDownloadState: ModelDownloadState;
  modelProgress: ModelProgress[];
  result: PipelineResult | null;
  error: PipelineError | null;
  statusMessage: string;
  logs: LogEntry[];
  modelRunners: ModelRunnerInfo;
  selectedAsrModel: ModelInfo;
  selectedLlmModel: ModelInfo;
  asrModelChoices: typeof ASR_MODEL_CHOICES;
  llmModelChoices: typeof LLM_MODEL_CHOICES;

  initializeModels: () => Promise<void>;
  setAsrModel: (model: ModelInfo) => void;
  setLlmModel: (model: ModelInfo) => void;
  beginRecording: () => Promise<void>;
  finishRecording: () => Promise<void>;
  processAudioFile: (uri: string, filename: string) => Promise<void>;
  reset: () => void;
  clearError: () => void;
  clearLogs: () => void;
}

function parseLLMOutput(text: string): Partial<PipelineResult> {
  try {
    const cleaned = text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
    const parsed = JSON.parse(cleaned);

    return {
      title: String(parsed.title || 'Meeting Summary'),
      summary: String(parsed.summary || parsed.summary || text.slice(0, 200)),
      keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [],
      decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
      actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems : [],
      openQuestions: Array.isArray(parsed.openQuestions) ? parsed.openQuestions : [],
      speaker1: parsed.speaker1 || null,
      speaker2: parsed.speaker2 || null,
      contactInfo: Array.isArray(parsed.contactInfo) ? parsed.contactInfo : [],
      phoneNumbers: Array.isArray(parsed.phoneNumbers) ? parsed.phoneNumbers : [],
      emails: Array.isArray(parsed.emails) ? parsed.emails : [],
      importantDates: Array.isArray(parsed.importantDates) ? parsed.importantDates : [],
      interactionType: parsed.interactionType || null,
      tone: parsed.tone || null,
      meetingDetails: parsed.meetingDetails || null,
    };
  } catch {
    return {
      title: 'Meeting Summary',
      summary: text.slice(0, 200),
      keyPoints: [],
      decisions: [],
      actionItems: [],
      openQuestions: [],
      speaker1: null,
      speaker2: null,
      contactInfo: [],
      phoneNumbers: [],
      emails: [],
      importantDates: [],
      interactionType: null,
      tone: null,
      meetingDetails: null,
    };
  }
}

export function useVoicePipeline(): UseVoicePipelineReturn {
  const [state, setState] = useState<PipelineState>(PipelineState.Idle);
  const [modelDownloadState, setModelDownloadState] =
    useState<ModelDownloadState>(ModelDownloadState.Checking);
  const [modelProgress, setModelProgress] = useState<ModelProgress[]>([]);
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [error, setError] = useState<PipelineError | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [selectedAsrModel, setSelectedAsrModel] = useState<ModelInfo>(getDefaultModels().asr);
  const [selectedLlmModel, setSelectedLlmModel] = useState<ModelInfo>(getDefaultModels().llm);

  const isProcessingRef = useRef(false);
  const currentStepRef = useRef<'transcribing' | 'summarizing'>('transcribing');
  const progressBufferRef = useRef<Map<'whisper' | 'llm', ModelProgress>>(new Map());
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastLoggedPercentRef = useRef<Map<'whisper' | 'llm', number>>(new Map());
  const initInFlightRef = useRef(false);

  const stopFlushTimer = useCallback(() => {
    if (flushTimerRef.current) {
      clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

  const flushProgress = useCallback(() => {
    const buffer = progressBufferRef.current;
    if (buffer.size === 0) return;
    const snapshot = Array.from(buffer.values());
    buffer.clear();
    setModelProgress((prev) => {
      const next = prev.slice();
      for (const p of snapshot) {
        const idx = next.findIndex((x) => x.modelKey === p.modelKey);
        if (idx >= 0) next[idx] = p;
        else next.push(p);
      }
      return next;
    });
  }, []);

  const startFlushTimer = useCallback(() => {
    if (flushTimerRef.current) return;
    flushTimerRef.current = setInterval(flushProgress, PROGRESS_FLUSH_MS);
  }, [flushProgress]);

  useEffect(() => {
    return () => stopFlushTimer();
  }, [stopFlushTimer]);

  const addLog = useCallback((level: LogEntry['level'], message: string) => {
    const entry = makeLog(level, message);
    setLogs((prev) => [...prev.slice(-99), entry]);
  }, []);

  const modelRunners = getRunnerInfo(selectedAsrModel, selectedLlmModel);

  const modelsToDownload = useMemo<ModelInfo[]>(
    () => [selectedAsrModel, selectedLlmModel],
    [selectedAsrModel, selectedLlmModel],
  );

  const initializeModels = useCallback(async () => {
    if (initInFlightRef.current) {
      addLog('warn', 'Model init already in progress, skipping duplicate call');
      return;
    }
    initInFlightRef.current = true;

    addLog('info', 'Checking model files...');
    setModelDownloadState(ModelDownloadState.Checking);
    setStatusMessage('Checking model files...');

    stopFlushTimer();
    progressBufferRef.current.clear();
    lastLoggedPercentRef.current.clear();

    try {
      addLog('info', `ASR: ${selectedAsrModel.displayName}`);
      addLog('info', `LLM: ${selectedLlmModel.displayName}`);

      const { status, missingModels } = await checkModels(modelsToDownload);

      if (status === ModelDownloadState.Ready) {
        addLog('success', 'All models ready ✓');
        setModelDownloadState(ModelDownloadState.Ready);
        setStatusMessage('All models ready ✓');
        return;
      }

      setModelDownloadState(ModelDownloadState.Downloading);
      const totalMB = missingModels.reduce((s, m) => s + m.diskSizeMB, 0);
      addLog('info', `${missingModels.length} model(s) need downloading (${totalMB} MB total)`);

      // Download all missing models IN PARALLEL for maximum speed
      setStatusMessage(`Downloading ${missingModels.length} model(s) (${totalMB} MB total)...`);

      await Promise.all(missingModels.map(async (model) => {
        addLog('info', `Downloading ${model.displayName} (${model.diskSizeMB} MB)...`);

        await downloadModel(model, (progress) => {
          if (progressBufferRef.current.size >= PROGRESS_BUFFER_MAX) {
            flushProgress();
          }
          progressBufferRef.current.set(progress.modelKey, progress);
          startFlushTimer();

          const last = lastLoggedPercentRef.current.get(progress.modelKey) ?? -10;
          if (progress.percent - last >= 10 || progress.percent === 100) {
            lastLoggedPercentRef.current.set(progress.modelKey, progress.percent);
            const speed = progress.speedBps
              ? ` @ ${(progress.speedBps / 1024).toFixed(0)} KB/s`
              : '';
            addLog('info', `${model.displayName}: ${progress.percent}%${speed}`);
          }
        });

        addLog('success', `${model.displayName} downloaded ✓`);
      }));

      stopFlushTimer();
      flushProgress();
      setModelDownloadState(ModelDownloadState.Ready);
      addLog('success', 'All models ready! Tap record to start. ✓');
      setStatusMessage('All models ready ✓');
    } catch (err: any) {
      stopFlushTimer();
      flushProgress();
      addLog('error', `Model download failed: ${err.message}`);
      setModelDownloadState(ModelDownloadState.Failed);
      setError({
        step: 'model_prep',
        message: `Model download failed: ${err.message}. Check internet and storage.`,
      });
    } finally {
      initInFlightRef.current = false;
    }
  }, [selectedAsrModel, selectedLlmModel, addLog, modelsToDownload, flushProgress, startFlushTimer, stopFlushTimer]);

  const setAsrModel = useCallback((model: ModelInfo) => {
    setSelectedAsrModel(model);
    setModelDownloadState(ModelDownloadState.Checking);
    setModelProgress([]);
  }, []);

  const setLlmModel = useCallback((model: ModelInfo) => {
    setSelectedLlmModel(model);
    setModelDownloadState(ModelDownloadState.Checking);
    setModelProgress([]);
  }, []);

  const processTranscription = useCallback(async (audioPath: string, durationMs: number) => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;

    try {
      setState(PipelineState.Transcribing);
      addLog('info', `Loading ASR model (${selectedAsrModel.displayName})...`);
      setStatusMessage('Transcribing audio...');

      const whisperPath = await import('../lib/model-manager').then(m => m.getModelPath(selectedAsrModel.filename));
      if (!whisperPath) throw new Error('Whisper model not found');

      await loadWhisperModel(whisperPath);
      const transcribeStart = Date.now();
      addLog('info', 'Running transcription...');
      currentStepRef.current = 'transcribing';
      const transcribeResult = await transcribeAudio(audioPath);
      await releaseWhisper();

      const transcribeMs = Date.now() - transcribeStart;
      addLog('success', `Transcription done in ${transcribeMs}ms ✓`);

      if (!transcribeResult.text || transcribeResult.text.length === 0) {
        throw new Error('No speech detected. Try speaking closer to the mic.');
      }
      addLog('info', `Transcript: "${transcribeResult.text.slice(0, 80)}..."`);

      setState(PipelineState.Summarizing);
      setStatusMessage('Summarizing...');
      addLog('info', `Loading LLM (${selectedLlmModel.filename})...`);

      const llmPath = await import('../lib/model-manager').then(m => m.getModelPath(selectedLlmModel.filename));
      if (!llmPath) throw new Error('LLM model not found');

      await loadLlamaModel(llmPath);
      const summarizeStart = Date.now();
      addLog('info', 'Running summarization...');
      currentStepRef.current = 'summarizing';
      const summaryResult = await summarizeTranscript(transcribeResult.text);
      await releaseLlama();

      const summarizeMs = Date.now() - summarizeStart;
      addLog('success', `Summarization done in ${summarizeMs}ms (${summaryResult.tokensGenerated} tokens) ✓`);

      const parsed = parseLLMOutput(summaryResult.text);
      addLog('info', `Title: ${parsed.title}`);
      addLog('info', `Key points: ${parsed.keyPoints?.length || 0} | Decisions: ${parsed.decisions?.length || 0} | Actions: ${parsed.actionItems?.length || 0}`);

      setState(PipelineState.Complete);
      addLog('success', `Done! ${(durationMs / 1000).toFixed(0)}s audio processed ✓`);
      setStatusMessage('Done ✓');

      setResult({
        transcript: transcribeResult.text,
        title: parsed.title || 'Meeting Summary',
        summary: parsed.summary || summaryResult.text,
        keyPoints: parsed.keyPoints || [],
        decisions: parsed.decisions || [],
        actionItems: parsed.actionItems || [],
        openQuestions: parsed.openQuestions || [],
        speaker1: parsed.speaker1 || null,
        speaker2: parsed.speaker2 || null,
        contactInfo: parsed.contactInfo || [],
        phoneNumbers: parsed.phoneNumbers || [],
        emails: parsed.emails || [],
        importantDates: parsed.importantDates || [],
        interactionType: parsed.interactionType || null,
        tone: parsed.tone || null,
        meetingDetails: parsed.meetingDetails || null,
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
  }, [selectedAsrModel, selectedLlmModel, addLog]);

  const beginRecording = useCallback(async () => {
    if (state !== PipelineState.Idle || isProcessingRef.current) return;

    try {
      addLog('info', 'Requesting microphone permission...');
      const hasPermission = await requestMicPermission();
      if (!hasPermission) {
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

  const finishRecording = useCallback(async () => {
    if (state !== PipelineState.Recording || isProcessingRef.current) return;

    try {
      addLog('info', 'Stopping recording...');
      const { filePath, durationMs } = await stopRecording();
      addLog('info', `Recorded ${(durationMs / 1000).toFixed(1)}s audio ✓`);

      await processTranscription(filePath, durationMs);
    } catch (err: any) {
      await releaseWhisper().catch(() => {});
      await releaseLlama().catch(() => {});

      addLog('error', `Pipeline error: ${err.message}`);
      setState(PipelineState.Error);
      setError({
        step: currentStepRef.current,
        message: err.message,
      });
    }
  }, [state, addLog, processTranscription]);

  const processAudioFile = useCallback(async (uri: string, filename: string) => {
    if (state !== PipelineState.Idle || isProcessingRef.current) return;

    addLog('info', `Processing file: ${filename}`);
    setStatusMessage('Processing audio file...');

    await processTranscription(uri, 0);
  }, [state, addLog, processTranscription]);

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
    modelRunners,
    selectedAsrModel,
    selectedLlmModel,
    asrModelChoices: ASR_MODEL_CHOICES,
    llmModelChoices: LLM_MODEL_CHOICES,
    initializeModels,
    setAsrModel,
    setLlmModel,
    beginRecording,
    finishRecording,
    processAudioFile,
    reset,
    clearError,
    clearLogs,
  };
}
