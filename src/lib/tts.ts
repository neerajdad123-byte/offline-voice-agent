import * as Speech from 'expo-speech';

export function speakSummary(text: string, language: string = 'hi-IN'): void {
  if (!text) return;
  Speech.speak(text, { language });
}

export function stopSpeaking(): void {
  Speech.stop();
}

export async function isSpeaking(): Promise<boolean> {
  return Speech.isSpeakingAsync();
}
