class Pcm16DownsamplerProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.targetRate = (options && options.processorOptions && options.processorOptions.targetSampleRate) || 16000;
    this.sourceRate = sampleRate;
    this.ratio = this.sourceRate / this.targetRate;
    this.buffer = [];
    this.chunkSize = 1024; // ~64ms at 16kHz
    this.phase = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];

    if (this.ratio === 1) {
      for (let i = 0; i < channel.length; i++) {
        this.buffer.push(channel[i]);
      }
    } else {
      let idx = this.phase;
      while (idx < channel.length) {
        const i0 = Math.floor(idx);
        const i1 = Math.min(i0 + 1, channel.length - 1);
        const frac = idx - i0;
        const sample = channel[i0] * (1 - frac) + channel[i1] * frac;
        this.buffer.push(sample);
        idx += this.ratio;
      }
      this.phase = idx - channel.length;
    }

    while (this.buffer.length >= this.chunkSize) {
      const slice = this.buffer.splice(0, this.chunkSize);
      const pcm16 = new Int16Array(slice.length);
      let sumSq = 0;
      for (let i = 0; i < slice.length; i++) {
        const s = Math.max(-1, Math.min(1, slice[i]));
        sumSq += s * s;
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      const rms = Math.sqrt(sumSq / slice.length);
      this.port.postMessage({ pcm: pcm16.buffer, rms }, [pcm16.buffer]);
    }

    return true;
  }
}

registerProcessor('pcm16-downsampler', Pcm16DownsamplerProcessor);
