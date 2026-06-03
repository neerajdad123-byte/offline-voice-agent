/* ============================================================
 * Prompt Templates — Hinglish Summarization Prompts
 *
 * These prompts are designed for MiniCPM5-1B-Hindi-Instruct
 * (or any Hindi-instruct-tuned model) to produce clean,
 * structured summaries of Hinglish meeting transcripts.
 *
 * EXTRACTS:
 *   - Summary, Key Points, Decisions, Action Items
 *   - Phone Numbers, Email IDs, Important Dates
 *   - Empty arrays if nothing found
 *
 * OUTPUT: Strict JSON only (parsed by app)
 * RUNNER: llama.rn v0.12.4 (llama.cpp bindings)
 * MODEL: MiniCPM5-1B-Hindi-Instruct-Q3_K_M (534 MB)
 * ============================================================ */

/**
 * System prompt: sets the assistant persona and output format.
 * Written in Hinglish for optimal Hindi-instruct model performance.
 * Now extracts phone numbers, emails, and dates too.
 */
export const SUMMARIZATION_SYSTEM_PROMPT = `Tum ek smart meeting assistant ho. Tumhara kaam hai diye gaye meeting transcript ko summarize karna aur usmein se important details nikaalni.

Rules:
1. Sirf transcript mein jo kaha gaya hai wohi lo — kuch mat jodo
2. Key decisions, action items, aur important points nikaalo
3. Phone numbers, email IDs, aur important dates bhi nikaalo agar hain toh
4. Output sirf JSON format mein do — koi extra text nahi, no markdown, no code blocks
5. Points short aur clear rakhdo (1 line each)
6. Agar koi section empty hai (jaise phones/emails nahi mile), toh empty array rakhdo — "kuch nahi" mat likho
7. Language: transcript ki language mein raho (Hinglish / Hindi / English)

Output format strictly (exact field names, no extra wrapping):
{
  "summary": "2-3 line overall summary in meeting ki language",
  "keyPoints": ["point 1", "point 2", ...],
  "decisions": ["decision 1", ...],
  "actionItems": ["kisne kya karna hai — Person: task", ...],
  "phoneNumbers": ["phone number 1", ...],
  "emails": ["email 1", ...],
  "importantDates": ["date or deadline 1", ...]
}

Agar kuch nahi mila kisi section mein (e.g. koi phone numbers nahi, koi emails nahi), toh [] (empty array) rakhdo.
Agar transcript bahut short hai ya kuch clear nahi, toh sirf summary aur keyPoints mein daaldo, baaki empty arrays.
`;

/**
 * Fallback prompt for shorter / simpler summaries.
 * Used when the model is running on very constrained memory (< 2GB).
 */
export const SUMMARIZATION_SYSTEM_PROMPT_SHORT = `Tum ek meeting assistant ho. Transcript ka summary batao aur phones, emails, dates nikaalo.

Output sirf JSON:
{
  "summary": "1-2 line summary",
  "keyPoints": ["point 1", "point 2"],
  "phoneNumbers": [],
  "emails": [],
  "importantDates": []
}`;

/**
 * Format the user message with the transcript.
 *
 * @param transcript - Raw Hinglish transcript text from whisper
 * @returns Formatted user message for the LLM
 */
export function formatTranscriptMessage(transcript: string): string {
  const cleaned = transcript.trim();

  if (!cleaned || cleaned.length < 10) {
    return `[Very short audio] Yeh transcript hai:
"""
${cleaned}
"""
Agar kuch nahi likha hai toh bas summary mein "No speech detected" batao aur baaki empty arrays rakhdo.`;
  }

  return `Yeh raha meeting transcript:
"""
${cleaned}
"""
Upar diye gaye JSON format mein summary do. Phones, emails, dates nikaalna mat bhoolna.`;
}

/**
 * Get the appropriate system prompt based on available context size.
 */
export function getSystemPrompt(contextSize: number): string {
  if (contextSize >= 2048) {
    return SUMMARIZATION_SYSTEM_PROMPT;
  }
  return SUMMARIZATION_SYSTEM_PROMPT_SHORT;
}
