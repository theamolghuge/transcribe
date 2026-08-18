# Transcribe

Speech-to-text app built on **Next.js 16** and the **Gemini API** (`gemini-2.5-flash`).
Three ways to get audio in:

- **Upload** a file — WAV, MP3, M4A/AAC, OGG, FLAC or AIFF, up to 100 MB.
- **Record your microphone** live in the browser.
- **Capture system / tab audio** (or mic + system mixed) via screen sharing — useful for
  meetings, calls and videos.

## Setup

1. Get a key at <https://aistudio.google.com/apikey>.
2. Put it in `.env.local`, along with a password if you want the gate active locally:

   ```
   GEMINI_API_KEY=your_key_here
   APP_PASSWORD=something-long-and-random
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
| `src/proxy.ts` | Password gate. Blocks every route except `/login` until a valid session cookie exists. |
| `src/lib/auth.ts` | Stateless sessions — an HMAC of the expiry, verified without any storage. |
| `src/app/api/transcribe/route.ts` | Sends the audio to Gemini; inline below 15 MB, via the Files API above it. |
| `src/app/page.tsx` | UI: Record/Upload tabs, source picker, clip card, page-wide drop target. |
| `src/components/waveform.tsx` | Canvas level meter, sampled once per frame rather than per audio quantum. |
| `src/components/transcript-panel.tsx` | Transcript view, loading skeleton, copy and .txt download. |

Recording deliberately encodes WAV rather than using `MediaRecorder`'s default WebM/Opus —
the Gemini API does not accept `audio/webm`, and WAV works identically in every browser.

## Password protection

The app is private. `src/proxy.ts` blocks every route — page *and* API — until you sign in
at `/login`, so nobody can burn your Gemini quota by hitting `/api/transcribe` directly.

- **Production always requires `APP_PASSWORD`.** Deploying without it returns 503 rather than
  serving an open app, so a forgotten env var can't silently expose it.
- **Local dev is only gated once you set `APP_PASSWORD`**, so `npm run dev` never locks you out.
- Sessions are a signed cookie (HttpOnly, SameSite=Lax, Secure in production) holding an expiry
  plus its HMAC. Nothing is stored server-side, and a tampered cookie fails verification.
- Sessions last 30 days. The lock button in the header signs you out.

### Deploying to Vercel

```bash
vercel env add GEMINI_API_KEY production
vercel env add APP_PASSWORD production
vercel --prod
```

Use a long random password — `openssl rand -base64 24` is fine. There's no username, no account,
and no rate limiting beyond a fixed delay on a wrong guess, so password strength is what's
holding the door.

If you'd rather not manage a password at all, Vercel's own **Deployment Protection**
(Project Settings → Deployment Protection → Vercel Authentication) gates the deployment behind
your Vercel login with no code. Check what your plan covers for *production* deployments — the
password option is a paid feature, which is why this app ships its own gate.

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
- The worklet emits ~375 levels/second. Those go into a ref and are read once per animation
  frame by the canvas — putting them in React state would re-render the page at audio rate.
- `color-scheme` is set per theme so the native `<audio>` player and scrollbars follow dark mode.
