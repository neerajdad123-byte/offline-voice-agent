declare module 'whisper.rn' {
  interface WhisperInitOptions {
    filePath: string;
    isBundleAsset?: boolean;
    useGpu?: boolean;
  }

  interface WhisperTranscribeOptions {
    language?: string;
    maxThreads?: number;
    temperature?: number;
    beamSize?: number;
    maxLen?: number;
    translate?: boolean;
    prompt?: string;
  }

  interface WhisperTranscribeResult {
    result: string;
    language: string;
    segments: Array<{
      start: number;
      end: number;
      text: string;
    }>;
    isAborted: boolean;
  }

  interface WhisperTranscribeResponse {
    promise: Promise<WhisperTranscribeResult>;
    stop: () => void;
  }

  interface WhisperContext {
    release: () => Promise<void>;
    transcribe: (
      audioFile: string,
      options?: WhisperTranscribeOptions,
    ) => WhisperTranscribeResponse;
  }

  export function initWhisper(
    options: WhisperInitOptions,
  ): Promise<WhisperContext>;

  export function releaseAllWhisper(): Promise<void>;
}
