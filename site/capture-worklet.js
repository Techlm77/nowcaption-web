// NowCaption Web: takes the sound off the audio thread in 40 ms blocks (as the desktop app feeds its engine), mixed to mono, and sends
// each block straight to the engine worker (a MessagePort it is given), plus a level for the meter.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.out = null;
    this.size = Math.round(sampleRate * 0.04);
    this.buf = new Float32Array(this.size);
    this.n = 0;
    this.port.onmessage = (e) => { if (e.data && e.data.port) this.out = e.data.port; };
  }

  process(inputs) {
    const input = inputs[0];
    const frames = input && input.length ? input[0].length : 128;
    for (let i = 0; i < frames; i++) {
      let v = 0;
      if (input && input.length) {
        for (let c = 0; c < input.length; c++) v += input[c][i];
        v /= input.length;
      }
      this.buf[this.n++] = v;  // no channels at all (a muted track): silence
      if (this.n === this.size) this.send();
    }
    return true;
  }

  send() {
    let sum = 0;
    for (let i = 0; i < this.size; i++) sum += this.buf[i] * this.buf[i];
    this.levelSum = (this.levelSum || 0) + sum;
    this.levelN = (this.levelN || 0) + this.size;
    if (this.levelN >= sampleRate * 0.1) {  // the meter needs no more than 10 updates a second
      this.port.postMessage({level: Math.sqrt(this.levelSum / this.levelN)});
      this.levelSum = this.levelN = 0;
    }
    if (this.out) this.out.postMessage({samples: this.buf, rate: sampleRate}, [this.buf.buffer]);
    this.buf = new Float32Array(this.size);
    this.n = 0;
  }
}

registerProcessor('nowcaption-capture', Capture);
