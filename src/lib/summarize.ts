/* ============================================================
 * On-Device Summarization — llama.rn v0.12.4 binding
 *
 * Wraps llama.rn (React Native binding of llama.cpp) to
 * summarize transcribed Hinglish text using a Hindi-instruct
 * LLM running entirely on-device.
 *
 * MODEL:
 *   MiniCPM5-1B-Hindi-Instruct-Q3_K_M.gguf (560 MB)
 *   - Based on MiniCPM5-1B (1.1B params, LlamaForCausalLM)
 *   - Hindi fine-tune on AI4Bharat instruction data
 *   - Q3_K_M quantization — 560 MB, fits 4 GB phones
 *   - 128K native context (we limit to 2048 for speed)
 *
 * llama.rn v0.12.4 REQUIREMENTS:
 *   - React Native New Architecture (newArchEnabled: true)
 *   - Expo prebuild (not Expo Go)
 *   - Android NDK for native compilation
 *
 * CPU-ONLY for v1:
 *   We set n_gpu_layers: 0 to avoid OpenCL/Vulkan issues
 *   on budget phones. GPU acceleration can be enabled in v2.
 *
 * MEMORY MANAGEMENT:
 *   Call releaseLlama() after summarizing to free ~1.5-2 GB RAM.
 *   On 4 GB phones, this is required before the next cycle.
 *
 * OUTPUT FORMAT:
 *   Prompt-engineered for JSON output:
 *   { "summary": "2-3 lines", "keyPoints": [...], "decisions": [...], "actionItems": [...] }
 * ============================================================ */

import { initLlama, releaseAllLlama } from 'llama.rn';
import type { LlamaContext } from 'llama.rn';

import { DEFAULTS } from '../types';
import type { SummarizeOptions, SummarizeResult, LlamaMessage } from '../types';
import { formatTranscriptMessage } from './prompts';

// ── Internal State ────────────────────────────────────────────
let _llamaContext: LlamaContext | null = null;
let _currentModelPath: string | null = null;
let _currentContextSize: number = DEFAULTS.LLM_CONTEXT_SIZE;

// ── Stop Words ────────────────────────────────────────────────
// Tokens that signal end-of-generation for this model.
const STOP_WORDS = [
  '<|end|>',
  '<|im_end|>',
  '<|EOT|>',
  '<|END_OF_TURN_TOKEN|>',
  '<|end_of_turn|>',
];

// ── Public API ────────────────────────────────────────────────

/**
 * Load the LLM model into memory.
 *
 * @param modelPath   - Absolute path to GGUF model file
 * @param contextSize - Context window in tokens (default: 2048)
 * @param nGpuLayers  - GPU offloading (default: 0 = CPU only)
 */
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
    // llama.rn v0.12.4 initLlama accepts ContextParams
    // Standard llama.cpp parameter naming (snake_case)
    const modelUri = modelPath.startsWith('file://')
      ? modelPath
      : `file://${modelPath}`;

    _llamaContext = await initLlama({
      model: modelUri,
      n_ctx: contextSize,
      n_gpu_layers: nGpuLayers,
      embedding: false,
    });

    _currentModelPath = modelPath;
    _currentContextSize = contextSize;

    console.log(
      `[Summarize] Model loaded | ctx: ${contextSize} | gpu_layers: ${nGpuLayers}`,
    );
  } catch (error: any) {
    _llamaContext = null;
    _currentModelPath = null;
    console.error('[Summarize] Load failed:', error.message);
    throw new Error(`Failed to load LLM model: ${error.message}`);
  }
}

/**
 * Summarize a transcript using the loaded LLM model.
 *
 * @param transcript - Raw text from whisper transcription
 * @param options    - Partial SummarizeOptions (maxTokens, temperature)
 * @returns          - SummarizeResult with text and inference timing
 */
export async function summarizeTranscript(
  transcript: string,
  options: Partial<SummarizeOptions> = {},
): Promise<SummarizeResult> {
  if (!_llamaContext) {
    throw new Error('LLM model not loaded. Call loadLlamaModel() first.');
  }

  const maxTokens = options.maxTokens ?? DEFAULTS.LLM_MAX_TOKENS;
  const temperature = options.temperature ?? DEFAULTS.LLM_TEMPERATURE;

  // Build messages with Hinglish prompts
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
    // llama.rn 0.12.4 completion with OpenAI-compatible messages
    // Returns { text, timings, ... } when stream: false
    const result = await _llamaContext.completion(
      {
        messages: messages as any,
        n_predict: maxTokens,
        temperature,
        stop: STOP_WORDS,
        stream: false,
      },
      // No streaming callback — we await the full result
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

/**
 * Release the LLM model from memory.
 *
 * CRITICAL: Must call before loading whisper model again or
 * before starting a new recording cycle on 4 GB phones.
 * Frees ~1.5-2 GB RAM.
 */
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

/**
 * Check whether the LLM model is currently loaded in memory.
 */
export function isLlamaLoaded(): boolean {
  return _llamaContext !== null;
}

/**
 * Get the model path of the currently loaded model.
 */
export function getLoadedLlamaPath(): string | null {
  return _currentModelPath;
}

// ── Internal Helpers ──────────────────────────────────────────

/**
 * Get the system prompt for the LLM.
 * Shorter version for smaller context sizes.
 */
function getSystemPrompt(contextSize: number): string {
  if (contextSize >= 2048) {
    return `Tum ek smart meeting assistant ho. Tumhara kaam hai diye gaye meeting transcript ko summarize karna.

Rules:
1. Sirf transcript mein jo kaha gaya hai wohi summarize karo — kuch mat jodo
2. Key decisions, action items, aur important points nikaalo
3. Output sirf JSON format mein do — koi extra text nahi
4. Points short aur clear rakhdo (1 line each)
5. Language: transcript ki language mein raho

Output format (strictly JSON):
{
  "summary": "2-3 line overall summary in Hinglish",
  "keyPoints": ["point 1", "point 2"],
  "decisions": ["decision 1"],
  "actionItems": ["action 1", "action 2"]
}`;
  }

  // Fallback for small contexts
  return `Tum ek meeting assistant ho. Transcript ka summary batao.
Output sirf JSON:
{
  "summary": "1-2 line summary",
  "keyPoints": ["point 1", "point 2"]
}`;
}
