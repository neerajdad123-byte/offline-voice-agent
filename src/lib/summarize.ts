import { initLlama, releaseAllLlama } from 'llama.rn';
import type { LlamaContext } from 'llama.rn';

import { DEFAULTS } from '../types';
import type { SummarizeOptions, SummarizeResult, LlamaMessage } from '../types';
import { formatTranscriptMessage, getSystemPrompt } from './prompts';
import { Platform } from 'react-native';

let _llamaContext: LlamaContext | null = null;
let _currentModelPath: string | null = null;
let _currentContextSize: number = DEFAULTS.LLM_CONTEXT_SIZE;
let _isQwenModel: boolean = false;

const STOP_WORDS_QWEN = [
  '<|endoftext|>',
  '<|im_end|>',
];

const STOP_WORDS_MINICPM = [
  '<|end|>',
  '<|im_end|>',
  '<|EOT|>',
  '<|END_OF_TURN_TOKEN|>',
  '<|end_of_turn|>',
];

export async function loadLlamaModel(
  modelPath: string,
  contextSize: number = DEFAULTS.LLM_CONTEXT_SIZE,
  nGpuLayers: number = DEFAULTS.LLM_N_GPU_LAYERS,
): Promise<void> {
  if (_llamaContext) {
    await _llamaContext.release();
    _llamaContext = null;
  }

  try {
    const modelUri = modelPath.startsWith('file://')
      ? modelPath
      : `file://${modelPath}`;

    _isQwenModel = modelPath.toLowerCase().includes('qwen');

    // 🎯 PERF: Use Hexagon DSP on Android (n_gpu_layers=999 = offload all possible)
    const gpuLayers = Platform.OS === 'android' ? 999 : nGpuLayers;

    _llamaContext = await initLlama({
      model: modelUri,
      n_ctx: contextSize,
      n_gpu_layers: gpuLayers,
      n_threads: DEFAULTS.LLM_N_THREADS,
      embedding: false,
    });

    _currentModelPath = modelPath;
    _currentContextSize = contextSize;

    console.log(
      `[Summarize] Model loaded | ctx: ${contextSize} | gpu_layers: ${gpuLayers} (${Platform.OS}) | type: ${_isQwenModel ? 'Qwen' : 'MiniCPM'}`,
    );
  } catch (error: any) {
    _llamaContext = null;
    _currentModelPath = null;
    console.error('[Summarize] Load failed:', error.message);
    throw new Error(`Failed to load LLM model: ${error.message}`);
  }
}

export async function summarizeTranscript(
  transcript: string,
  options: Partial<SummarizeOptions> = {},
): Promise<SummarizeResult> {
  if (!_llamaContext) {
    throw new Error('LLM model not loaded. Call loadLlamaModel() first.');
  }

  const maxTokens = options.maxTokens ?? DEFAULTS.LLM_MAX_TOKENS;
  const temperature = options.temperature ?? DEFAULTS.LLM_TEMPERATURE;
  const stopWords = _isQwenModel ? STOP_WORDS_QWEN : STOP_WORDS_MINICPM;

  const messages: LlamaMessage[] = [
    {
      role: 'system',
      content: getSystemPrompt(_currentContextSize),
    },
    {
      role: 'user',
      content: formatTranscriptMessage(transcript),
    },
  ];

  const startTime = Date.now();

  try {
    const result = await _llamaContext.completion(
      {
        messages,
        n_predict: maxTokens,
        temperature,
        stop: stopWords,
      },
      undefined,
    );

    const inferenceMs = Date.now() - startTime;

    if (!result.text || result.text.trim().length === 0) {
      throw new Error('LLM returned empty response');
    }

    console.log(
      `[Summarize] Done in ${(inferenceMs / 1000).toFixed(1)}s | ` +
      `${result.text.length} chars | tokens: ${result.timings?.predicted_n ?? '?'}`,
    );

    return {
      text: result.text.trim(),
      inferenceMs,
      tokensGenerated: result.timings?.predicted_n ?? 0,
    };
  } catch (error: any) {
    console.error('[Summarize] Failed:', error.message);
    throw new Error(`Summarization failed: ${error.message}`);
  }
}

export async function releaseLlama(): Promise<void> {
  if (_llamaContext) {
    try {
      await _llamaContext.release();
    } catch (error: any) {
      console.warn('[Summarize] Release error:', error.message);
    }
    _llamaContext = null;
    _currentModelPath = null;
    console.log('[Summarize] Model released from memory');
  }
}

export function isLlamaLoaded(): boolean {
  return _llamaContext !== null;
}

export function getLoadedLlamaPath(): string | null {
  return _currentModelPath;
}
