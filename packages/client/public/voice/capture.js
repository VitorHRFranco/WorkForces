// Roda na thread de áudio (#89): junta o som do microfone em quadros de 20 ms (960 amostras a 48 kHz) e entrega à página.
// Fica em public/ porque o AudioWorklet só carrega um arquivo próprio, e a página não aceita script embutido.
const FRAME = 960;

class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(FRAME);
    this.filled = 0;
  }

  process(inputs) {
    const samples = inputs[0][0];
    if (!samples) return true;
    let read = 0;
    while (read < samples.length) {
      const take = Math.min(FRAME - this.filled, samples.length - read);
      this.frame.set(samples.subarray(read, read + take), this.filled);
      this.filled += take;
      read += take;
      if (this.filled === FRAME) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Float32Array(FRAME);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor("voice-capture", VoiceCapture);
