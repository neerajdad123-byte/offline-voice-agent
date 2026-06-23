/* ============================================================
 * Accurate type declarations for llama.rn v0.12.4
 *
 * Matches the actual exported types from the package:
 *   - initLlama takes ContextParams (model, n_ctx, n_gpu_layers, etc.)
 *   - LlamaContext.completion takes CompletionParams + callback
 *   - CompletionResult has text, timings (with predicted_n), etc.
 * ============================================================ */

declare module 'llama.rn' {
  /** Options passed to initLlama(). */
  interface ContextParams {
    model: string;
    chatTemplate?: string;
    n_ctx?: number;
    n_gpu_layers?: number;
    n_threads?: number;
    n_batch?: number;
    n_ubatch?: number;
    embedding?: boolean;
    use_mlock?: boolean;
    use_mmap?: boolean;
    flash_attn?: boolean;
    flash_attn_type?: number;
    vocab_only?: boolean;
    device?: string;
    devices?: string[];
    seed?: number;
    ctx_shift?: number;
    offload_kqv?: boolean;
  }

  /** A single message in the chat interface. */
  interface LlamaChatMessage {
    role: string;
    content: string;
  }

  /** Parameters for the completion() method (public API). */
  interface CompletionParams {
    messages?: LlamaChatMessage[];
    prompt?: string;
    n_predict?: number;
    seed?: number;
    temperature?: number;
    top_k?: number;
    top_p?: number;
    min_p?: number;
    n_probs?: number;
    stop?: string[];
    cache_prompt?: boolean;
    repeat_penalty?: number;
    presence_penalty?: number;
    frequency_penalty?: number;
    mirostat?: number;
    mirostat_tau?: number;
    mirostat_eta?: number;
    penalize_nl?: boolean;
    ignore_eos?: boolean;
    logit_bias?: number[][];
    n_keep?: number;
    n_discard?: number;
    grammar?: string;
    json_schema?: string;
    enable_thinking?: boolean;
  }

  /** Timing information from the completion result. */
  interface CompletionTimings {
    predicted_n: number;
    predicted_ms: number;
    prompt_n: number;
    prompt_ms: number;
  }

  /** Result from the completion() method. */
  interface CompletionResult {
    text: string;
    timings?: CompletionTimings;
    /** Filtered content (text without tool calls etc.) */
    content?: string;
  }

  /** A loaded llama context (model instance). */
  interface LlamaContext {
    id: number;
    release: () => Promise<void>;
    completion: (
      params: CompletionParams,
      callback?: (chunk: string) => void,
    ) => Promise<CompletionResult>;
  }

  /**
   * Initialize (load) a llama model.
   * Returns a LlamaContext on success.
   */
  export function initLlama(
    params: ContextParams,
  ): Promise<LlamaContext>;

  /**
   * Release all loaded llama models from memory.
   */
  export function releaseAllLlama(): Promise<void>;
}
