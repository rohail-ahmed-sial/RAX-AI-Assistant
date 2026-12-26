'use strict';
// Runs in its own process: hears "Hey Rax", decides when you have finished
// talking, and can turn speech into text with no internet.
const fs = require('fs');
const path = require('path');

const RATE = 16000;
const WAKE_WORDS = [
  '▁HE Y ▁RA X @1', '▁HE Y ▁RE X @2', '▁HE Y ▁RA CK S @3', '▁HE Y ▁RA CK @4', '▁OKAY ▁RA X @5', '▁OKAY ▁RA CK S @6', '▁OKAY ▁RE X @7',
].join('\n');

class Ears {
  constructor(modelDir, send) {
    this.dir = modelDir;
    this.send = send;
    this.mode = 'off'; // off | wake | command
    this.sherpa = require('sherpa-onnx');
    process.chdir(modelDir);
    const cpu = { provider: 'cpu', numThreads: 1, debug: 0 };
    this.kws = this.sherpa.createKws({
      featConfig: { samplingRate: RATE, featureDim: 80 },
      modelConfig: { transducer: { encoder: './wake/encoder.int8.onnx', decoder: './wake/decoder.int8.onnx', joiner: './wake/joiner.int8.onnx' }, tokens: './wake/tokens.txt', modelType: '', modelingUnit: 'bpe', bpeVocab: '', ...cpu },
      maxActivePaths: 4, numTrailingBlanks: 1, keywordsScore: 1.5, keywordsThreshold: 0.2, keywords: WAKE_WORDS,
    });
    this.stream = this.kws.createStream();
    this.vad = this.sherpa.createVad({ sileroVad: { model: './silero_vad.onnx', threshold: 0.5, minSilenceDuration: 0.25, minSpeechDuration: 0.12, maxSpeechDuration: 25, windowSize: 512 }, sampleRate: RATE, bufferSizeInSeconds: 60, ...cpu });
    this.recent = []; // the last second, so words spoken right after "Hey Rax" are kept
  }

  setMode(mode, { keep = 0, patience = 7 } = {}) {
    this.mode = mode;
    if (mode === 'command') {
      this.vad.clear();
      while (!this.vad.isEmpty()) this.vad.pop();
      this.audio = keep ? this.tail(keep) : [];
      this.samples = this.audio.reduce((n, a) => n + a.length, 0);
      this.pending = [];
      this.spoke = false;
      this.quiet = 0;
      this.waited = 0;
      this.patience = patience;
    }
    if (mode === 'wake') this.resetWake();
  }
  resetWake() { if (this.stream.free) this.stream.free(); this.stream = this.kws.createStream(); }
  tail(seconds) {
    const need = seconds * RATE;
    const out = [];
    let n = 0;
    for (let i = this.recent.length - 1; i >= 0 && n < need; i--) { out.unshift(this.recent[i]); n += this.recent[i].length; }
    return out;
  }

  hear(chunk) {
    if (this.mode === 'off') return;
    this.recent.push(chunk);
    if (this.recent.length > 20) this.recent.shift();
    if (this.mode === 'wake') {
      this.stream.acceptWaveform(RATE, chunk);
      while (this.kws.isReady(this.stream)) {
        this.kws.decode(this.stream);
        if (this.kws.getResult(this.stream).keyword) {
          this.resetWake();
          this.setMode('command', { keep: 0.35, patience: 6 });
          this.send({ type: 'wake' });
          return;
        }
      }
      return;
    }
    this.audio.push(chunk);
    this.samples += chunk.length;
    // The voice detector wants exact 512-sample windows.
    this.pending.push(...chunk);
    let voice = false;
    while (this.pending.length >= 512) {
      this.vad.acceptWaveform(Float32Array.from(this.pending.splice(0, 512)));
      if (this.vad.isDetected()) voice = true;
    }
    while (!this.vad.isEmpty()) this.vad.pop();
    const secs = chunk.length / RATE;
    if (voice) { this.spoke = true; this.quiet = 0; } else this.quiet += secs;
    this.waited += secs;
    if (!this.spoke && this.waited > this.patience) { this.setMode('off'); this.send({ type: 'silence' }); return; }
    if ((this.spoke && this.quiet > 0.95) || this.samples > 28 * RATE) {
      const all = new Float32Array(this.samples);
      let o = 0;
      for (const a of this.audio) { all.set(a, o); o += a.length; }
      this.setMode('off');
      this.send({ type: 'utterance', wav: toWav(all) });
    }
  }

  // ---- Offline speech to text (Whisper), used when chosen or when online fails
  modelReady(dir) { return ['base-encoder.int8.onnx', 'base-decoder.int8.onnx', 'base-tokens.txt'].every((f) => fs.existsSync(path.join(dir, f))); }
  transcribe(dir, wav) {
    if (!this.modelReady(dir)) throw new Error('Offline listening is not downloaded yet. You can add it in Settings, under Voice.');
    if (!this.whisper) {
      process.chdir(dir);
      try {
        this.whisper = this.sherpa.createOfflineRecognizer({ modelConfig: { whisper: { encoder: './base-encoder.int8.onnx', decoder: './base-decoder.int8.onnx', language: '', task: 'transcribe', tailPaddings: -1 }, tokens: './base-tokens.txt', numThreads: 1, debug: 0, provider: 'cpu' } });
      } finally { process.chdir(this.dir); }
    }
    const st = this.whisper.createStream();
    try {
      st.acceptWaveform(RATE, fromWav(Buffer.from(wav)));
      this.whisper.decode(st);
      return String(this.whisper.getResult(st).text || '').trim();
    } finally { st.free(); }
  }
}

function toWav(f) {
  const b = Buffer.alloc(44 + f.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + f.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(f.length * 2, 40);
  for (let i = 0; i < f.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(f[i] * 32767))), 44 + i * 2);
  return b;
}
function fromWav(b) {
  const start = b.indexOf('data') + 8;
  const out = new Float32Array((b.length - start) >> 1);
  for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(start + i * 2) / 32768;
  return out;
}

const MODEL_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-base.tar.bz2';
// Downloads the offline model once (about 200 MB) and keeps the three files it needs.
async function downloadModel(dir, onProgress, fetchImpl = fetch) {
  const { Readable } = require('stream');
  const { pipeline } = require('stream/promises');
  const bz2 = require('unbzip2-stream');
  const tar = require('tar-stream');
  fs.mkdirSync(dir, { recursive: true });
  const res = await fetchImpl(MODEL_URL);
  if (!res.ok) throw new Error(`The download failed with error ${res.status}. Try again later.`);
  const total = Number(res.headers.get('content-length')) || 207557382;
  let got = 0;
  let last = 0;
  const want = new Set(['base-encoder.int8.onnx', 'base-decoder.int8.onnx', 'base-tokens.txt']);
  const ex = tar.extract();
  ex.on('entry', (h, stream, next) => {
    const name = path.posix.basename(h.name);
    if (!want.has(name) || h.type !== 'file') { stream.resume(); stream.on('end', next); return; }
    const tmp = path.join(dir, `${name}.part`);
    pipeline(stream, fs.createWriteStream(tmp)).then(() => { fs.renameSync(tmp, path.join(dir, name)); want.delete(name); next(); }, next);
  });
  const src = Readable.fromWeb(res.body);
  src.on('data', (d) => { got += d.length; const p = Math.min(99, Math.floor((100 * got) / total)); if (p !== last) { last = p; onProgress(p); } });
  await pipeline(src, bz2(), ex);
  if (want.size) throw new Error('The download was incomplete. Try again.');
  onProgress(100);
}

if (process.parentPort) {
  let ears = null;
  const post = (m) => process.parentPort.postMessage(m);
  process.parentPort.on('message', async ({ data: m }) => {
    try {
      if (m.type === 'init') { ears = new Ears(m.modelDir, post); post({ type: 'ready' }); }
      else if (m.type === 'audio') { if (ears) ears.hear(new Float32Array(m.samples)); }
      else if (m.type === 'mode') { if (ears) ears.setMode(m.mode, m); }
      else if (m.type === 'transcribe') post({ type: 'reply', id: m.id, text: ears.transcribe(m.dir, m.wav) });
      else if (m.type === 'download') { await downloadModel(m.dir, (percent) => post({ type: 'progress', percent })); post({ type: 'reply', id: m.id, text: 'ok' }); }
    } catch (e) {
      if (m.id) post({ type: 'reply', id: m.id, error: e.message }); else post({ type: 'error', message: e.message });
    }
  });
}

module.exports = { Ears, toWav, fromWav, downloadModel };
