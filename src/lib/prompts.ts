export const SUMMARIZATION_SYSTEM_PROMPT = `You are a smart meeting assistant. Your job is to summarize the given meeting transcript and extract important details.

Rules:
1. Only use what is said in the transcript — do not add anything
2. Title: 4-8 words describing the meeting topic
3. Identify speakers if detectable
4. Extract key decisions, action items, and important points
5. Extract phone numbers, email IDs, and important dates if present
6. Output ONLY JSON format — no extra text
7. Keep points short and clear (1 line each)
8. If any section is empty, use empty array
9. Language: Match the transcript language (Hindi, English, or Hinglish)

Output format (exact field names):
{
  "title": "4-8 word meeting topic",
  "summary": "2-3 line overall summary",
  "keyPoints": ["point 1", "point 2"],
  "decisions": ["decision 1"],
  "actionItems": ["Person: task"],
  "openQuestions": ["question 1"],
  "speaker1": "main speaker description",
  "speaker2": "second speaker description",
  "interactionType": "meeting/call/interview/etc",
  "tone": "formal/casual/urgent/etc",
  "contactInfo": ["phone or email found"],
  "phoneNumbers": ["phone number"],
  "emails": ["email"],
  "importantDates": ["date or deadline"],
  "meetingDetails": {
    "dates_or_times": [],
    "locations": [],
    "platforms": []
  }
}`;

export const SUMMARIZATION_SYSTEM_PROMPT_SHORT = `You are a meeting assistant. Summarize the transcript.
Output ONLY JSON:
{
  "title": "meeting topic",
  "summary": "1-2 line summary",
  "keyPoints": ["point 1", "point 2"],
  "decisions": [],
  "actionItems": [],
  "openQuestions": [],
  "speaker1": "",
  "speaker2": "",
  "contactInfo": [],
  "phoneNumbers": [],
  "emails": [],
  "importantDates": []
}`;

export function formatTranscriptMessage(transcript: string): string {
  const cleaned = transcript.trim();

  if (!cleaned || cleaned.length < 10) {
    return `[Very short audio] Transcript:\n"""\n${cleaned}\n"""\nIf nothing spoken, return summary "No speech detected" and empty arrays.`;
  }

  return `Meeting transcript:\n"""\n${cleaned}\n"""\nProvide summary in the JSON format above. Extract title, speakers, decisions, action items, open questions, contact info, and meeting details.`;
}

export function getSystemPrompt(contextSize: number): string {
  if (contextSize >= 2048) {
    return SUMMARIZATION_SYSTEM_PROMPT;
  }
  return SUMMARIZATION_SYSTEM_PROMPT_SHORT;
}
