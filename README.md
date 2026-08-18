# Transcribe

Speech-to-text app built on **Next.js 16** and the **Gemini API** (`gemini-2.5-flash`).
Three ways to get audio in:

- **Upload** a file — WAV, MP3, M4A/AAC, OGG, FLAC or AIFF, up to 100 MB.
- **Record your microphone** live in the browser.
- **Capture system / tab audio** (or mic + system mixed) via screen sharing — useful for
  meetings, calls and videos.

## Setup

1. Get a key at <https://aistudio.google.com/apikey>.
2. Put it in `.env.local`:

   ```
   GEMINI_API_KEY=your_key_here
   ```

3. Install and run:

   ```bash
   npm install
   npm run dev
   ```

Open <http://localhost:3000>.

## How it works

| Piece | What it does |
| --- | --- |
| `public/pcm-worklet.js` | AudioWorklet that streams raw mono Float32 PCM off the audio thread. |
| `src/lib/recorder.ts` | Opens mic (`getUserMedia`) and/or system audio (`getDisplayMedia`), mixes them into one graph. |
| `src/lib/wav.ts` | Downsamples to 16 kHz mono and encodes 16-bit PCM WAV. |
| `src/app/api/transcribe/route.ts` | Sends the audio to Gemini; inline below 15 MB, via the Files API above it. |
| `src/app/page.tsx` | UI: source picker, level meter, upload dropzone, playback, transcript. |

Recording deliberately encodes WAV rather than using `MediaRecorder`'s default WebM/Opus —
the Gemini API does not accept `audio/webm`, and WAV works identically in every browser.

## System audio: what each browser can do

| Browser / OS | Support |
| --- | --- |
| Chrome / Edge, any OS | Share a **browser tab** and tick **“Share tab audio”**. |
| Chrome / Edge on Windows & ChromeOS | Can also share **entire screen audio**. |
| Chrome / Edge on macOS & Linux | Whole-screen audio is not offered by the OS — share a tab. |
| Safari / Firefox | `getDisplayMedia` audio is unsupported; the system options are disabled automatically. |

To capture a non-browser app (Zoom, Spotify) on macOS, route it through a virtual device such
as BlackHole and pick it as the microphone.

## Notes

- The API route runs on Node.js with `maxDuration = 300`, so long files have room to finish.
- Files sent through the Gemini Files API are deleted right after transcription.
- `temperature: 0` and a zero thinking budget keep output verbatim and latency low.
