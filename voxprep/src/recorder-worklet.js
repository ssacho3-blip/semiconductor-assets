/**
 * Static AudioWorklet Processor for VoxPrep (Strict CSP compliant — zero blob: URLs).
 */
class VoxPrepRecorderProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) {
      this.port.postMessage(new Float32Array(ch));
    }
    return true;
  }
}

registerProcessor("voxprep-recorder-processor", VoxPrepRecorderProcessor);
