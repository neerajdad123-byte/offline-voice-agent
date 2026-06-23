/* ============================================================
 * Type definitions for Voice Agent V1
 *
 * All types, enums, and defaults in one place.
 * ============================================================ */

// ── Pipeline State Machine ───────────────────────────────────

export enum PipelineState {
  Idle = 'idle',
  Recording = 'recording',
  Transcribing = 'transcribing',
  Summarizing = 'summarizing',
  Complete = 'complete',
  Error = 'error',
}

export enum ModelDownloadState {
  Checking = 'checking',
  Downloading = 'downloading',
  Ready = 'ready',
  Failed = 'failed',
}

// ── App Logs (shown on phone screen) ─────────────────────────

export interface LogEntry {
  id: number;
  timestamp: string;  // "HH:MM:SS"
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
}

// ── Pipeline Result ──────────────────────────────────────────

export interface PipelineResult {
  transcript: string;
  title: string;
  summary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: string[];
  openQuestions: string[];
  phoneNumbers: string[];
  emails: string[];
  importantDates: string[];
  speaker1?: string | null;
  speaker2?: string | null;
  contactInfo?: string[];
  meetingDetails?: {
    dates_or_times?: string[];
    locations?: string[];
    platforms?: string[];
  } | null;
  interactionType?: string | null;
  tone?: string | null;
  audioDurationSec: number;
  transcriptionMs?: number;
  summarizationMs?: number;
}

export interface PipelineError {
  step: 'model_prep' | 'recording' | 'transcribing' | 'summarizing';
  message: string;
}

// ── Model Management ─────────────────────────────────────────

export interface ModelInfo {
  key: 'whisper' | 'llm';
  url: string;
  filename: string;
  expectedSize: number;
  sha256: string | null;
  displayName: string;
  diskSizeMB: number;
}

export interface ModelChoice {
  label: string;
  modelInfo: ModelInfo;
}

export interface ModelProgress {
  modelKey: 'whisper' | 'llm';
  bytesWritten: number;
  totalBytes: number;
  percent: number;
  speedBps?: number;
  etaSeconds?: number;
}

// ── Transcription (whisper.rn v0.6.0 API) ────────────────────

export interface TranscribeOptions {
  language?: string;
  maxThreads?: number;
  temperature?: number;
  beamSize?: number;
  maxLen?: number;
  translate?: boolean;
  prompt?: string;
}

export interface TranscribeResult {
  text: string;
  inferenceMs: number;
  language?: string;
}

// ── Summarization (llama.rn v0.12.4 API) ─────────────────────

export interface LlamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface SummarizeOptions {
  maxTokens: number;
  temperature: number;
  contextSize: number;
}

export interface SummarizeResult {
  text: string;
  inferenceMs: number;
  tokensGenerated: number;
}

// ── Recording ────────────────────────────────────────────────

export interface RecordingResult {
  filePath: string;
  durationMs: number;
  sampleRate: number;
}

// ── Defaults ─────────────────────────────────────────────────

export const DEFAULTS = {
  SAMPLE_RATE: 16000,
  ASR_LANGUAGE: 'hi',
  ASR_MAX_THREADS: 4,
  LLM_N_THREADS: 4,
  LLM_CONTEXT_SIZE: 2048,
  LLM_MAX_TOKENS: 1024,
  LLM_TEMPERATURE: 0.2,
  LLM_N_GPU_LAYERS: 0,
  MAX_RECORDING_MS: 300_000,
} as const;

// ── Model Choices ────────────────────────────────────────────

export interface ModelRunnerInfo {
  asr: { name: string; model: string; quantization: string; sizeMB: number };
  llm: { name: string; model: string; quantization: string; sizeMB: number };
}

export const ASR_MODEL_CHOICES: ModelChoice[] = [
  {
    label: 'Fast (Small Q5_1, 181MB) ⭐ Default - Best speed/size',
    modelInfo: {
      key: 'whisper',
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
      filename: 'ggml-small-q5_1.bin',
      expectedSize: 189923328,
      sha256: null,
      displayName: 'ASR Fast (Small Q5_1)',
      diskSizeMB: 181,
    },
  },
  {
    label: 'Base (Base Q5_1, 142MB) — Smallest decent quality',
    modelInfo: {
      key: 'whisper',
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin',
      filename: 'ggml-base-q5_1.bin',
      expectedSize: 148611072,
      sha256: null,
      displayName: 'ASR Base (Base Q5_1)',
      diskSizeMB: 142,
    },
  },
  {
    label: 'Better (Large-v3-turbo Q5_0, 809MB) — Best Hindi+English',
    modelInfo: {
      key: 'whisper',
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin',
      filename: 'ggml-large-v3-turbo-q5_0.bin',
      expectedSize: 848691200,
      sha256: null,
      displayName: 'ASR Best (Large-v3-turbo Q5_0)',
      diskSizeMB: 809,
    },
  },
];

export const LLM_MODEL_CHOICES: ModelChoice[] = [
  {
    label: 'Qwen2.5-0.5B (Q4_K_M, 400MB) ⭐ Default - Fast & Capable',
    modelInfo: {
      key: 'llm',
      url: 'https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
      filename: 'Qwen2.5-0.5B-Instruct-Q4_K_M.gguf',
      expectedSize: 427819008,
      sha256: null,
      displayName: 'LLM Qwen2.5-0.5B (Q4_K_M)',
      diskSizeMB: 408,
    },
  },
  {
    label: 'MiniCPM5-1B-Hindi (Q3_K_M, 534MB) — Hindi Optimized',
    modelInfo: {
      key: 'llm',
      url: 'https://huggingface.co/pankajpandey-dev/MiniCPM5-1B-Hindi-Instruct-v1-GGUF/resolve/main/MiniCPM5-1B-Hindi-Instruct-Q3_K_M.gguf',
      filename: 'MiniCPM5-1B-Hindi-Instruct-Q3_K_M.gguf',
      expectedSize: 559939584,
      sha256: null,
      displayName: 'LLM MiniCPM5 Hindi (Q3_K_M)',
      diskSizeMB: 534,
    },
  },
  {
    label: 'Qwen2.5-1.5B (Q4_K_M, 1.1GB) — Best Reasoning',
    modelInfo: {
      key: 'llm',
      url: 'https://huggingface.co/bartowski/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
      filename: 'Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
      expectedSize: 1153433600,
      sha256: null,
      displayName: 'LLM Qwen2.5-1.5B (Q4_K_M)',
      diskSizeMB: 1100,
    },
  },
];

export function getDefaultModels(): { asr: ModelInfo; llm: ModelInfo } {
  return {
    asr: ASR_MODEL_CHOICES[0].modelInfo,  // Small Q5_1 (181MB) - Fast default
    llm: LLM_MODEL_CHOICES[0].modelInfo,  // Qwen2.5-0.5B (400MB) - Fast default
  };
}

export function getRunnerInfo(asrModel: ModelInfo, llmModel: ModelInfo): ModelRunnerInfo {
  return {
    asr: {
      name: 'whisper.rn v0.6.0',
      model: asrModel.filename.replace('.bin', ''),
      quantization: asrModel.filename.includes('q5_1') ? 'Q5_1' : asrModel.filename.includes('q5_0') ? 'Q5_0' : 'Q8_0',
      sizeMB: asrModel.diskSizeMB,
    },
    llm: {
      name: 'llama.rn v0.12.4',
      model: llmModel.filename.replace('.gguf', ''),
      quantization: 'Q4_K_M',
      sizeMB: llmModel.diskSizeMB,
    },
  };
}
