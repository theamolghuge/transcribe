import { encodeWav } from "./wav";

export type AudioSource = "mic" | "system" | "both";

export const SOURCE_LABELS: Record<AudioSource, string> = {
  mic: "Microphone",
  system: "System / tab audio",
  both: "Mic + system",
};

type RecorderEvents = {
  /** 0..1 RMS level, emitted per render quantum for the meter. */
  onLevel?: (level: number) => void;
  /** Called if the user stops sharing their screen from the browser UI. */
  onSourceEnded?: () => void;
};

export class SystemAudioUnavailableError extends Error {
  constructor() {
    super(
      "No audio track in the shared source. In Chrome or Edge, pick a browser tab (or a window/screen on Windows) and tick “Share tab audio” / “Share system audio”. macOS cannot share whole-screen audio — share a tab instead.",
    );
    this.name = "SystemAudioUnavailableError";
  }
}

/**
 * Records mono PCM from the mic, captured system/tab audio, or both mixed
 * together, and returns a 16 kHz WAV blob on stop.
 */
export class Recorder {
  private context: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;
  private streams: MediaStream[] = [];
  private chunks: Float32Array[] = [];
  private startedAt = 0;

  constructor(private events: RecorderEvents = {}) {}

  async start(source: AudioSource) {
    const micStream =
      source === "mic" || source === "both"
        ? await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          })
        : null;

    let displayStream: MediaStream | null = null;
    if (source === "system" || source === "both") {
      try {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          // Chrome only offers the audio checkbox when video is requested too.
          video: true,
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
      } catch (error) {
        micStream?.getTracks().forEach((t) => t.stop());
        throw error;
      }

      if (displayStream.getAudioTracks().length === 0) {
        displayStream.getTracks().forEach((t) => t.stop());
        micStream?.getTracks().forEach((t) => t.stop());
        throw new SystemAudioUnavailableError();
      }

      // The video track exists only to unlock the audio checkbox; drop it.
      displayStream.getVideoTracks().forEach((track) => {
        track.stop();
        displayStream!.removeTrack(track);
      });

      displayStream.getAudioTracks()[0].addEventListener("ended", () => {
        this.events.onSourceEnded?.();
      });
    }

    this.streams = [micStream, displayStream].filter((s): s is MediaStream => s !== null);
    this.chunks = [];

    const context = new AudioContext();
    await context.audioWorklet.addModule("/pcm-worklet.js");

    // Everything is summed to a single mono node before hitting the worklet.
    const mixer = context.createGain();
    for (const stream of this.streams) {
      context.createMediaStreamSource(stream).connect(mixer);
    }

    const worklet = new AudioWorkletNode(context, "pcm-processor", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: "explicit",
      channelInterpretation: "speakers",
    });

    worklet.port.onmessage = (event: MessageEvent<Float32Array>) => {
      const frame = event.data;
      this.chunks.push(frame);
      if (this.events.onLevel) {
        let sum = 0;
        for (const sample of frame) sum += sample * sample;
        this.events.onLevel(Math.min(1, Math.sqrt(sum / frame.length) * 4));
      }
    };

    mixer.connect(worklet);
    // Keep the graph pulling without echoing the audio back to the speakers.
    const mute = context.createGain();
    mute.gain.value = 0;
    worklet.connect(mute).connect(context.destination);

    this.context = context;
    this.worklet = worklet;
    this.startedAt = Date.now();
  }

  /** Stops capture and returns the recording, or null if nothing was captured. */
  async stop(): Promise<{ blob: Blob; seconds: number } | null> {
    const context = this.context;
    const chunks = this.chunks;
    const sampleRate = context?.sampleRate ?? 48000;

    this.worklet?.port.close();
    this.worklet?.disconnect();
    this.streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    await context?.close();

    this.context = null;
    this.worklet = null;
    this.streams = [];
    this.chunks = [];

    if (chunks.length === 0) return null;
    return {
      blob: encodeWav(chunks, sampleRate),
      seconds: (Date.now() - this.startedAt) / 1000,
    };
  }
}

export function canCaptureSystemAudio() {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
}
