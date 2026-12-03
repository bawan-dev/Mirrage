/* global AudioWorkletProcessor, registerProcessor */
class LocalVoicePCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Int16Array(1600);
    this.offset = 0;
  }
  process(inputs) {
    const mono = inputs[0]?.[0];
    if (!mono) return true;
    for (const value of mono) {
      this.chunk[this.offset++] = Math.round(
        Math.max(-1, Math.min(1, value)) * 32767,
      );
      if (this.offset === this.chunk.length) {
        this.port.postMessage(this.chunk.buffer, [this.chunk.buffer]);
        this.chunk = new Int16Array(1600);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('mirrage-local-pcm', LocalVoicePCM);
