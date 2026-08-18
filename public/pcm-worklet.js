/**
 * Captures raw mono Float32 PCM from the mic and ships each 128-frame render
 * quantum back to the main thread, where it is buffered and encoded to WAV.
 */
class PCMProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel && channel.length) {
      // Copy: the render buffer is reused by the audio thread.
      this.port.postMessage(new Float32Array(channel));
    }
    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);
