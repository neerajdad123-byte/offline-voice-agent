# Voice Agent V1

**Fully on-device voice meeting recorder → transcript → summary.**
No cloud, no API keys, no internet needed after first model download.

## How It Works

```
                   ┌──────────────── Phone ─────────────────┐
                   │                                         │
  ┌─────┐    16kHz │  ┌──────────┐  ┌──────────┐  ┌──────┐ │
  │ MIC │──WAV──▶ │  │whisper.rn│─▶│ llama.rn │─▶│ Show │ │
  └─────┘         │  │small     │  │MiniCPM5  │  │Result│ │
                   │  │181 MB    │  │560 MB    │  └──────┘ │
                   │  └──────────┘  └──────────┘           │
                   └─────────────────────────────────────────┘
```

- **Sequential model loading:** whisper loads → transcribes → frees → LLM loads → summarizes → frees. Never overlapping.
- **Peak RAM:** ~2 GB (just the LLM) — fits in 4 GB phone.
- **Disk:** ~740 MB (181 MB ASR + 560 MB LLM).

## Project Structure

```
voice-agent-v1/
├── App.tsx                          # Entry point
├── app.json                         # Expo config
├── package.json                     # SDK 56 / RN 0.85.3
├── tsconfig.json / babel.config.js  # Build tooling
├── README.md
└── src/
    ├── types/index.ts               # All types, enums, defaults
    ├── lib/
    │   ├── recorder.ts              # WAV recording (→ native module)
    │   ├── model-manager.ts         # Download & verify from HuggingFace
    │   ├── transcribe.ts            # whisper.rn v0.6.0 binding
    │   ├── summarize.ts             # llama.rn v0.12.4 binding
    │   └── prompts.ts              # Hinglish summarization prompts
    ├── hooks/
    │   └── useVoicePipeline.ts      # State machine orchestration
    ├── screens/
    │   └── RecordScreen.tsx         # Single-screen UI (6 states)
    └── modules/
        └── WavRecorder/             # Custom Expo native module
            ├── index.ts             # JS API
            ├── expo-module.config.json
            └── android/.../Kotlin    # AudioRecord → WAV
```

## The Critical Pieces (Verified)

### 1. Audio Recording → WAV

**Problem:** whisper.cpp needs raw 16 kHz mono 16-bit PCM. `expo-audio` outputs compressed AAC/M4A.

**Solution:** Custom Kotlin native module (`WavRecorder`) using Android's `AudioRecord` API:
- Captures raw PCM at 16 kHz, mono, 16-bit
- Writes proper WAV with RIFF/WAVE header
- Uses `MediaRecorder.AudioSource.CAMCORDER` (front microphone)
- ~1 kB/s data rate (negligible storage)
- Exposed via Expo Modules API (`expo-modules-core`)

No third-party audio library needed — just the native Android SDK.

### 2. ASR — Stock whisper-small Q5_1

| Property | Value |
|----------|-------|
| **Model** | `ggml-small-q5_1.bin` |
| **Source** | `ggerganov/whisper.cpp` on HuggingFace |
| **Format** | Pre-quantized GGML (ready to use) |
| **Size** | 181 MB |
| **Quant** | Q5_1 (good quality) |
| **Languages** | Multilingual (96), use `language: 'hi'` |
| **Binding** | `whisper.rn ^0.6.0` |
| **Conversion needed?** | **No** — pre-built GGML |

**whisper.rn v0.6.0 API notes:**
- `initWhisper({ filePath, useGpu? })` — no `nThreads` in init
- `context.transcribe(filePath, { language, maxThreads, beamSize })` — threads in transcribe
- Returns `{ promise, stop, halt }` — await `promise` for `{ result, language, segments }`
- `maxThreads: 2` for 4-core phones, `beamSize: 5` for quality

### 3. LLM — MiniCPM5-1B-Hindi-Instruct Q3_K_M

| Property | Value |
|----------|-------|
| **Model** | `MiniCPM5-1B-Hindi-Instruct-Q3_K_M.gguf` |
| **Source** | `pankajpandey-dev/MiniCPM5-1B-Hindi-Instruct-v1-GGUF` |
| **Format** | Pre-quantized GGUF (ready to use) |
| **Size** | 560 MB (Q3_K_M) |
| **Params** | 1.1B (1,146,241,536) |
| **Context** | 2048 (limited from 128K for speed) |
| **License** | Apache 2.0 |
| **Binding** | `llama.rn ^0.12.4` |
| **Conversion needed?** | **No** — pre-quantized GGUF |

**llama.rn v0.12.4 requirements:**
- React Native **New Architecture** enabled (`newArchEnabled: true`)
- Not compatible with Expo Go (needs `npx expo prebuild`)
- Accepts OpenAI-compatible messages: `{ role, content }[]`
- Stop words: `['<|end|>', '<|im_end|>']`
- GPU offloading disabled for v1 (`n_gpu_layers: 0`)

### 4. Memory Budget (4 GB Phone)

| When | RAM Used | Free | Notes |
|------|----------|------|-------|
| Idle | ~1.5-2 GB (OS) | ~2-2.5 GB | |
| Recording | ~+5 MB | ~2-2.5 GB | AudioRecord is lightweight |
| Transcribing | ~400-500 MB | ~1.5-2 GB | whisper loaded |
| After transcribe | freed | ~2-2.5 GB | whisper released |
| Summarizing | ~1.5-2 GB | ~500 MB-1 GB | LLM loaded |
| After summarize | freed | ~2-2.5 GB | back to idle |

## Build Instructions

### Prerequisites
- Node.js 20+, npm
- Android phone 4 GB+ RAM, 1 GB+ free storage
- USB cable (for adb sideload)
- Android Studio or Android command-line tools (SDK 35, NDK 27)
- `ANDROID_HOME` environment variable set
- WiFi (first download: ~740 MB)

### Step-by-step
```bash
# 1. Install dependencies
cd voice-agent-v1
npm install

# 2. Generate native projects
npx expo prebuild
# This creates android/ with all native modules linked:
# - whisper.rn (whisper.cpp C++ compiled via NDK)
# - llama.rn (llama.cpp C++ compiled via NDK)
# - WavRecorder (Kotlin, compiled via Android SDK)
# - expo modules

# 3. Build debug APK
npx expo run:android
# First build: 5-15 min (NDK compiles C++ for both models)

# 4. Sideload to phone
adb install android/app/build/outputs/apk/debug/app-debug.apk
```

### First Run on Phone
1. App starts → shows "Checking model files..."
2. If missing → downloads from HuggingFace (~740 MB, WiFi recommended)
3. Progress shown per model (Speech Recognition + Summarization)
4. Once models ready → shows Record button
5. Tap Record → red pulse + timer
6. Tap Stop → "Transcribing..." → "Summarizing..." → Result

## Verified Package Versions

| Package | Version | Notes |
|---------|---------|-------|
| expo | ~56.0.0 | SDK 56 |
| react-native | 0.85.3 | Ships with SDK 56 |
| react | 19.2.3 | Ships with SDK 56 |
| whisper.rn | ^0.6.0 | Checked API docs ✓ |
| llama.rn | ^0.12.4 | Checked API docs ✓ |
| expo-file-system | ~56.0.7 | For model download |
| expo-build-properties | ~56.0.16 | NDK/SDK versioning |
| expo-modules-core | ~56.0.14 | For custom native module |
| Android SDK | 35 | Target/compile |
| Android NDK | 27.0.12077973 | For C++ compilation |
| Kotlin | 2.0.0 | For WavRecorder module |

## Audio Format Compatibility

**Source:** Android AudioRecord raw PCM (16-bit, signed, little-endian, mono, 16 kHz)

**File:** WAV container with valid RIFF header:
- `fmt` chunk: PCM format, 1 channel, 16000 Hz, 16-bit
- `data` chunk: raw PCM samples
- Total header: 44 bytes overhead per file

**Consumed by:** whisper.rn → whisper.cpp `dr_wav` → Whisper inference

**No transcoding:** The pipeline is PCM from mic → WAV file → whisper — audio stays uncompressed end-to-end.

## Known Support Issues

1. **whisper.rn only reads WAV/MP3** — Audio must be raw PCM or MP3. Our WavRecorder handles WAV.
2. **llama.rn needs New Architecture** — `newArchEnabled: true` in app.json. Can't use Expo Go.
3. **First download is ~740 MB** — Must have WiFi. App downloads in foreground.
4. **APK size** — Debug APK is ~50-80 MB (includes native C++ libs for both models).
5. **GPU disabled** — Both models run on CPU for v1 (GPU acceleration experimental on Android).
6. **No screen-off recording** — v1 requires app foreground. Foreground service deferred to v2.
7. **First build takes 5-15 min** — NDK compiles whisper.cpp + llama.cpp C++ from source.

## v1 Scope

### Does ✅
- Record meeting audio while app is open
- Transcribe Hindi/Hinglish on-device (whisper.cpp)
- Summarize on-device (MiniCPM5 Hindi)
- Show transcript + summary on screen
- Fully offline after model download

### Doesn't ❌
- No screen-off recording
- No file history / library
- No share/export
- No full 25-screen UI
- No iOS
- No GPU acceleration

## License

MIT
