'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Ears, fromWav } = require('../src/main/speech');
const clip = (n) => fromWav(fs.readFileSync(path.join(__dirname, 'audio', `${n}.wav`)));
const audio = {}; for (const n of ['hey_rax', 'okay_rax', 'neg1', 'neg2', 'cmd']) audio[n] = clip(n);
const out = [];
const ears = new Ears(path.join(__dirname, '../assets/models'), (m) => out.push(m));
const play = (samples) => { for (let i = 0; i < samples.length; i += 1600) ears.hear(samples.slice(i, i + 1600)); };
const reset = (mode, o) => { out.length = 0; ears.setMode(mode, o); };

test('wakes on "Hey Rax" and captures the command said straight after', () => {
  reset('wake'); play(audio.hey_rax); play(new Float32Array(16000 * 2));
  assert.deepStrictEqual(out.map((m) => m.type), ['wake', 'utterance']);
  assert.ok(out[1].wav.length > 16000 * 2 * 2, 'keeps the whole command');
});
test('wakes on "Okay Rax"', () => { reset('wake'); play(audio.okay_rax); assert.strictEqual(out[0].type, 'wake'); });
test('stays asleep for similar words', () => { reset('wake'); play(audio.neg1); play(audio.neg2); play(audio.cmd); assert.strictEqual(out.length, 0); });
test('gives up after silence', () => { reset('command', { patience: 3 }); play(new Float32Array(16000 * 4)); assert.deepStrictEqual(out.map((m) => m.type), ['silence']); });
test('hears nothing when the microphone is off', () => { reset('off'); play(audio.hey_rax); assert.strictEqual(out.length, 0); });
