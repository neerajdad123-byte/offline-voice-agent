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
  summary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: string[];
  phoneNumbers: string[];
  emails: string[];
  importantDates: string[];
  audioDurationSec: number;
  /** How long whisper inference took (ms) */
  transcriptionMs?: number;
  /** How long LLM inference took (ms) */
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

export interface ModelProgress {
  modelKey: 'whisper' | 'llm';
  bytesWritten: number;
  totalBytes: number;
  percent: number;
  /** Download speed in bytes/sec (computed from time delta) */
  speedBps?: number;
  /** Estimated seconds remaining */
  etaSeconds?: number;
}

// ── Transcription (whisper.rn v0.6.0 API) ────────────────────

export interface TranscribeOptions {
  /** Spoken language (default: 'hi' for Hindi) */
  language?: string;
  /** CPU threads during inference (default: 2 for 4-core phones) */
  maxThreads?: number;
  /** Initial decoding temperature */
  temperature?: number;
  /** Beam size for beam search (default: 5 for quality) */
  beamSize?: number;
  /** Max segment length in characters */
  maxLen?: number;
  /** Translate from source to English (default: false) */
  translate?: boolean;
  /** Initial prompt for context */
  prompt?: string;
}

export interface TranscribeResult {
  /** Full transcribed text */
  text: string;
  /** Inference wall clock time in ms */
  inferenceMs: number;
  /** Detected language */
  language?: string;
}

// ── Summarization (llama.rn v0.12.4 API) ─────────────────────

/** Messages sent to the LLM — mirrors OpenAI format */
export interface LlamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface SummarizeOptions {
  /** Max tokens to generate (default: 512 for summaries) */
  maxTokens: number;
  /** Sampling temperature (default: 0.3 for factual) */
  temperature: number;
  /** Context window size (default: 2048) */
  contextSize: number;
}

export interface SummarizeResult {
  /** Generated summary text */
  text: string;
  /** Inference wall clock time in ms */
  inferenceMs: number;
  /** Number of tokens generated */
  tokensGenerated: number;
}

// ── Recording ────────────────────────────────────────────────

export interface RecordingResult {
  /** Absolute path to the WAV file */
  filePath: string;
  /** Duration in milliseconds */
  durationMs: number;
  /** Sample rate (should be 16000) */
  sampleRate: number;
}

// ── Defaults ─────────────────────────────────────────────────

export const DEFAULTS = {
  /** Target sample rate for whisper (16 kHz) */
  SAMPLE_RATE: 16000,
  /** Language hint for ASR */
  ASR_LANGUAGE: 'hi',
  /** CPU threads for transcription (2 for 4-core phones) */
  ASR_MAX_THREADS: 2,
  /** CPU threads for llm inference (4 uses full CPU) */
  LLM_N_THREADS: 4,
  /** LLM context window */
  LLM_CONTEXT_SIZE: 2048,
  /** LLM max generation tokens */
  LLM_MAX_TOKENS: 1024,
  /** LLM temperature for summarization (low = factual) */
  LLM_TEMPERATURE: 0.2,
  /** GPU offloading (0 = CPU only for v1) */
  LLM_N_GPU_LAYERS: 0,
  /** Max recording duration in ms (5 minutes) */
  MAX_RECORDING_MS: 300_000,
} as const;

// ── Model Runners ────────────────────────────────────────────

export interface ModelRunnerInfo {
  asr: { name: string; model: string; quantization: string; sizeMB: number };
  llm: { name: string; model: string; quantization: string; sizeMB: number };
}

export const MODEL_RUNNERS: ModelRunnerInfo = {
  asr: {
    name: 'whisper.rn v0.6.0',
    model: 'ggml-small-q5_1',
    quantization: 'Q5_1',
    sizeMB: 181,
  },
  llm: {
    name: 'llama.rn v0.12.4',
    model: 'MiniCPM5-1B-Hindi-Instruct',
    quantization: 'Q3_K_M',
    sizeMB: 534,
  },
};
