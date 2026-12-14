#!/usr/bin/env node
/**
 * 原创零版权高定极简建筑氛围背景音乐生成器（Issue #626）
 *
 * 声学设计（参考北欧极简建筑展厅 / 坂本龙一 & Nils Frahm 极简毛毡钢琴氛围）：
 * - 52 秒无缝循环（16 小节 × 3.25s/小节，C 大调 / F 大调九和弦极简呼吸留白编配）
 * - 真实双段衰减毛毡钢琴（双段音板起落包络：瞬态泛音绽放 + 柔和长余韵，8 次轻微非谐泛音 + 双弦微失谐 + 毛毡击弦微瞬态）
 * - 极轻暖云空气弦乐长音垫（微失谐 6 声部立体声柔光铺底，低中频温润低通，零廉价电子锯齿/管风琴感）
 * - 8 通道 Hadamard 反馈延迟网络（FDN）+ 级联 Schroeder 全通扩散立体声建筑展厅混响（RT60 ≈ 4.1s）
 * - 8 秒自然混响尾音折返叠加 + 首尾 2 秒等功率交叉淡变确保零接缝咔哒声
 * - FFmpeg 线性增益精确校准至约 -20.0 LUFS（48kHz / 128k 立体声 MP3，体积 <= 1.2 MB）
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const OUTPUT_MP3 = path.join(ROOT, 'public/audio/home-ambient.mp3')

const SAMPLE_RATE = 48_000
const BAR_SEC = 3.25
const TOTAL_BARS = 16
const LOOP_SEC = BAR_SEC * TOTAL_BARS // 52.0s
const TAIL_SEC = 8.0
const CROSSFADE_SEC = 2.0
const RENDER_SEC = LOOP_SEC + TAIL_SEC // 60.0s
const LOOP_SAMPLES = Math.round(LOOP_SEC * SAMPLE_RATE)
const RENDER_SAMPLES = Math.round(RENDER_SEC * SAMPLE_RATE)
const TARGET_LUFS = -20.0

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function createPrng(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 16 小节极简建筑展厅九和弦进行（Cmaj9 / Fmaj9 / Am9 / Dm9 / G6(9)）：
 * 采用舒展留白式分解和弦与诗意短句（每小节仅 3–5 个错落钢琴音，留足建筑空间混响呼吸）。
 */
const BARS = [
  // Phrase A — 晨光入室（开阔静谧）
  {
    bass: 36,
    pad: [48, 55, 64, 71],
    notes: [
      { beat: 0.0, midi: 48, vel: 0.56 },
      { beat: 0.14, midi: 55, vel: 0.44 },
      { beat: 0.95, midi: 62, vel: 0.54 },
      { beat: 1.78, midi: 64, vel: 0.48 },
      { beat: 2.52, midi: 71, vel: 0.42 },
    ],
  },
  {
    bass: 40,
    pad: [52, 59, 64, 71],
    notes: [
      { beat: 0.0, midi: 52, vel: 0.52 },
      { beat: 0.88, midi: 67, vel: 0.5 },
      { beat: 1.85, midi: 74, vel: 0.46 },
      { beat: 2.65, midi: 71, vel: 0.36 },
    ],
  },
  {
    bass: 41,
    pad: [53, 60, 69, 76],
    notes: [
      { beat: 0.0, midi: 53, vel: 0.58 },
      { beat: 0.15, midi: 60, vel: 0.45 },
      { beat: 0.98, midi: 67, vel: 0.54 },
      { beat: 1.82, midi: 76, vel: 0.5 },
      { beat: 2.68, midi: 72, vel: 0.38 },
    ],
  },
  {
    bass: 41,
    pad: [53, 60, 67, 74],
    notes: [
      { beat: 0.0, midi: 53, vel: 0.5 },
      { beat: 1.1, midi: 69, vel: 0.48 },
      { beat: 2.15, midi: 74, vel: 0.44 },
    ],
  },
  // Phrase B — 光影掠过石材（温润内敛）
  {
    bass: 45,
    pad: [45, 52, 60, 67],
    notes: [
      { beat: 0.0, midi: 45, vel: 0.56 },
      { beat: 0.16, midi: 52, vel: 0.44 },
      { beat: 0.96, midi: 59, vel: 0.52 },
      { beat: 1.72, midi: 64, vel: 0.48 },
      { beat: 2.48, midi: 71, vel: 0.44 },
    ],
  },
  {
    bass: 43,
    pad: [43, 50, 59, 67],
    notes: [
      { beat: 0.0, midi: 43, vel: 0.5 },
      { beat: 0.92, midi: 62, vel: 0.48 },
      { beat: 1.88, midi: 67, vel: 0.46 },
      { beat: 2.62, midi: 74, vel: 0.38 },
    ],
  },
  {
    bass: 41,
    pad: [53, 60, 67, 72],
    notes: [
      { beat: 0.0, midi: 53, vel: 0.56 },
      { beat: 0.14, midi: 60, vel: 0.44 },
      { beat: 0.94, midi: 69, vel: 0.52 },
      { beat: 1.78, midi: 72, vel: 0.46 },
      { beat: 2.58, midi: 76, vel: 0.42 },
    ],
  },
  {
    bass: 43,
    pad: [43, 50, 60, 67],
    notes: [
      { beat: 0.0, midi: 43, vel: 0.52 },
      { beat: 0.88, midi: 57, vel: 0.44 },
      { beat: 1.78, midi: 62, vel: 0.48 },
      { beat: 2.55, midi: 71, vel: 0.4 },
    ],
  },
  // Phrase C — 通透玻璃高空（轻盈上扬，高音微光）
  {
    bass: 36,
    pad: [48, 55, 64, 74],
    notes: [
      { beat: 0.0, midi: 48, vel: 0.58 },
      { beat: 0.15, midi: 55, vel: 0.46 },
      { beat: 0.92, midi: 64, vel: 0.52 },
      { beat: 1.66, midi: 74, vel: 0.5 },
      { beat: 2.42, midi: 79, vel: 0.42 },
    ],
  },
  {
    bass: 40,
    pad: [52, 59, 67, 74],
    notes: [
      { beat: 0.0, midi: 52, vel: 0.54 },
      { beat: 0.86, midi: 71, vel: 0.5 },
      { beat: 1.72, midi: 76, vel: 0.48 },
      { beat: 2.56, midi: 74, vel: 0.38 },
    ],
  },
  {
    bass: 41,
    pad: [53, 60, 69, 76],
    notes: [
      { beat: 0.0, midi: 53, vel: 0.58 },
      { beat: 0.14, midi: 60, vel: 0.46 },
      { beat: 0.95, midi: 69, vel: 0.54 },
      { beat: 1.76, midi: 76, vel: 0.52 },
      { beat: 2.54, midi: 81, vel: 0.38 },
    ],
  },
  {
    bass: 38,
    pad: [50, 57, 65, 72],
    notes: [
      { beat: 0.0, midi: 50, vel: 0.54 },
      { beat: 0.94, midi: 64, vel: 0.5 },
      { beat: 1.88, midi: 72, vel: 0.48 },
      { beat: 2.66, midi: 76, vel: 0.38 },
    ],
  },
  // Phrase D — 暮色沉静归位（缓缓收拢，无缝衔回 Bar 0）
  {
    bass: 41,
    pad: [53, 60, 67, 76],
    notes: [
      { beat: 0.0, midi: 53, vel: 0.54 },
      { beat: 0.16, midi: 60, vel: 0.42 },
      { beat: 1.02, midi: 69, vel: 0.48 },
      { beat: 2.02, midi: 74, vel: 0.44 },
    ],
  },
  {
    bass: 40,
    pad: [52, 59, 64, 71],
    notes: [
      { beat: 0.0, midi: 52, vel: 0.5 },
      { beat: 0.96, midi: 64, vel: 0.46 },
      { beat: 1.96, midi: 71, vel: 0.44 },
    ],
  },
  {
    bass: 38,
    pad: [50, 57, 64, 72],
    notes: [
      { beat: 0.0, midi: 50, vel: 0.5 },
      { beat: 0.16, midi: 57, vel: 0.4 },
      { beat: 1.04, midi: 64, vel: 0.46 },
      { beat: 2.06, midi: 72, vel: 0.42 },
    ],
  },
  {
    bass: 43,
    pad: [43, 50, 57, 67],
    notes: [
      { beat: 0.0, midi: 43, vel: 0.5 },
      { beat: 0.94, midi: 57, vel: 0.44 },
      { beat: 1.92, midi: 62, vel: 0.44 },
      { beat: 2.68, midi: 67, vel: 0.36 },
    ],
  },
]

/**
 * 合成真实双段衰减毛毡原声钢琴单音：
 * - 真实大钢琴双段音板包络（瞬态敲击迅速跌落 + 温暖延音长尾），彻底告别单调风琴感
 * - 8 次轻微非谐钢琴弦泛音 + 双弦微失谐 + 柔毛毡锤击木质瞬态
 */
function renderFeltPianoNote(leftBuf, rightBuf, { startSec, midi, velocity, durationSec }, rand) {
  const f0 = midiToHz(midi)
  const startIdx = Math.max(0, Math.round(startSec * SAMPLE_RATE))
  const totalSamples = Math.min(
    RENDER_SAMPLES - startIdx,
    Math.round((durationSec + 3.2) * SAMPLE_RATE),
  )
  if (totalSamples <= 0) return

  // 键盘自然声像：低音偏左、高音偏右（克制宽度，聚焦中场）
  const pan = Math.max(-0.32, Math.min(0.32, ((midi - 62) / 30) * 0.28))
  const gainL = Math.cos(((pan + 1) * Math.PI) / 4)
  const gainR = Math.sin(((pan + 1) * Math.PI) / 4)

  const brightness = Math.max(0.28, Math.min(1.0, 1.12 - (midi - 40) / 54))
  // 真实毛毡钢琴泛音谱（温暖基频 + 适度二次/三次泛音，高次快速衰减）
  const baseHarmonics = [1.0, 0.44, 0.21, 0.11, 0.055, 0.026, 0.012, 0.005]
  const inharmonicity = 0.00019
  const fastDecaySec = midi < 54 ? 0.28 : 0.2
  const sustainDecaySec = (midi < 52 ? 4.8 : midi < 68 ? 3.8 : 2.9) * (0.9 + 0.2 * velocity)
  const attackSec = 0.0055 + (1 - velocity) * 0.005

  const detuneRatio = 1.00032 // ~0.55 cents 温暖双弦拍频
  const freqsA = []
  const freqsB = []
  const amps = []
  const fastRates = []
  const slowRates = []
  const phasesA = []
  const phasesB = []

  for (let n = 1; n <= baseHarmonics.length; n += 1) {
    const fn = f0 * n * Math.sqrt(1 + inharmonicity * n * n)
    if (fn >= 7200) break
    const w = (2 * Math.PI * fn) / SAMPLE_RATE
    freqsA.push(w)
    freqsB.push(w * detuneRatio)
    const highRolloff = Math.pow(brightness, (n - 1) * 0.72)
    amps.push(baseHarmonics[n - 1] * highRolloff)
    fastRates.push(1 / ((fastDecaySec / Math.pow(n, 0.92)) * SAMPLE_RATE))
    slowRates.push(1 / ((sustainDecaySec / Math.pow(n, 1.55)) * SAMPLE_RATE))
    phasesA.push(rand() * 2 * Math.PI)
    phasesB.push(rand() * 2 * Math.PI)
  }

  const attackSamples = Math.max(1, Math.round(attackSec * SAMPLE_RATE))
  const ampScale = velocity * 0.24
  let feltLp = 0
  const feltAlpha = 0.044 // ~340 Hz 极柔和毛毡敲击微声

  for (let i = 0; i < totalSamples; i += 1) {
    let attackEnv = 1
    if (i < attackSamples) {
      const u = i / attackSamples
      attackEnv = 0.5 - 0.5 * Math.cos(Math.PI * u)
    }

    let sample = 0
    for (let k = 0; k < freqsA.length; k += 1) {
      // 双段大钢琴音板衰减：56% 瞬态起音回落 + 44% 温暖延音长尾
      const envN = 0.56 * Math.exp(-i * fastRates[k]) + 0.44 * Math.exp(-i * slowRates[k])
      if (envN < 1e-5) continue
      const osc =
        0.62 * Math.sin(phasesA[k] + freqsA[k] * i) + 0.38 * Math.sin(phasesB[k] + freqsB[k] * i)
      sample += osc * amps[k] * envN
    }

    // 22ms 内轻柔毛毡击弦低频木质瞬态，赋予真实近场毛毡钢琴质感
    if (i < 1056) {
      const noise = (rand() * 2 - 1) * Math.exp(-i / 240)
      feltLp += feltAlpha * (noise - feltLp)
      sample += feltLp * 0.085
    }

    const out = sample * attackEnv * ampScale
    const idx = startIdx + i
    leftBuf[idx] += out * gainL
    rightBuf[idx] += out * gainR
  }
}

/** 合成极轻薄暖云室内乐弦乐长音垫（轻若阳光浮尘，烘托钢琴而非压过钢琴） */
function renderWarmStringPad(leftBuf, rightBuf, rand) {
  const voiceDetunesCents = [-10.5, -4.8, -1.3, 1.4, 5.1, 10.2]
  const voicePans = [-0.58, -0.32, -0.1, 0.1, 0.32, 0.58]

  for (let bar = 0; bar < TOTAL_BARS; bar += 1) {
    const chord = BARS[bar]
    const barStartSec = bar * BAR_SEC
    const noteDurSec = BAR_SEC * 1.62
    const startIdx = Math.round(barStartSec * SAMPLE_RATE)
    const len = Math.min(RENDER_SAMPLES - startIdx, Math.round(noteDurSec * SAMPLE_RATE))

    // 极柔和空灵暖云长音（低音量退居钢琴后景）
    for (const midi of chord.pad) {
      const baseHz = midiToHz(midi)
      for (let v = 0; v < voiceDetunesCents.length; v += 1) {
        const hz = baseHz * Math.pow(2, voiceDetunesCents[v] / 1200)
        const w1 = (2 * Math.PI * hz) / SAMPLE_RATE
        const w2 = w1 * 2
        const ph1 = rand() * 2 * Math.PI
        const ph2 = rand() * 2 * Math.PI
        const pan = voicePans[v]
        const gL = Math.cos(((pan + 1) * Math.PI) / 4)
        const gR = Math.sin(((pan + 1) * Math.PI) / 4)
        const lfoW = (2 * Math.PI * (0.08 + 0.015 * v)) / SAMPLE_RATE
        const lfoPh = rand() * 2 * Math.PI
        const voiceGain = 0.0052

        for (let i = 0; i < len; i += 1) {
          const u = i / len
          const env = Math.pow(Math.sin(Math.PI * u), 1.45)
          const breath = 0.86 + 0.14 * Math.sin(lfoPh + lfoW * i)
          const raw = Math.sin(ph1 + w1 * i) + 0.14 * Math.sin(ph2 + w2 * i)
          const out = raw * env * breath * voiceGain
          const idx = startIdx + i
          leftBuf[idx] += out * gL
          rightBuf[idx] += out * gR
        }
      }
    }

    // 极轻建筑空间大提琴暖底
    const bassHz = midiToHz(chord.bass)
    const wb1 = (2 * Math.PI * bassHz) / SAMPLE_RATE
    const wb2 = wb1 * 2
    const pb1 = rand() * 2 * Math.PI
    const pb2 = rand() * 2 * Math.PI
    for (let i = 0; i < len; i += 1) {
      const u = i / len
      const env = Math.pow(Math.sin(Math.PI * u), 1.3)
      const bassOut = (Math.sin(pb1 + wb1 * i) + 0.12 * Math.sin(pb2 + wb2 * i)) * env * 0.036
      const idx = startIdx + i
      leftBuf[idx] += bassOut
      rightBuf[idx] += bassOut
    }
  }
}

/** 二阶 Butterworth 低通滤波器 */
function applyLowpassBiquad(buf, cutoffHz) {
  const omega = (2 * Math.PI * cutoffHz) / SAMPLE_RATE
  const cosW = Math.cos(omega)
  const sinW = Math.sin(omega)
  const alpha = sinW / Math.SQRT2
  const a0 = 1 + alpha
  const b0 = (1 - cosW) / 2 / a0
  const b1 = (1 - cosW) / a0
  const b2 = (1 - cosW) / 2 / a0
  const a1 = (-2 * cosW) / a0
  const a2 = (1 - alpha) / a0

  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < buf.length; i += 1) {
    const x0 = buf[i]
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    buf[i] = y0
    x2 = x1
    x1 = x0
    y2 = y1
    y1 = y0
  }
}

/** 级联 Schroeder 全通扩散器 + 8 通道 Hadamard FDN 立体声建筑美术馆混响 */
function applyArchitecturalHallReverb(dryL, dryR, wetMix = 0.52) {
  const len = dryL.length
  const outL = new Float64Array(len)
  const outR = new Float64Array(len)

  const makeAllpass = (delayMs, gain) => ({
    buf: new Float64Array(Math.max(16, Math.round((delayMs / 1000) * SAMPLE_RATE))),
    idx: 0,
    gain,
  })
  const apL = [makeAllpass(7.3, 0.56), makeAllpass(13.7, 0.54), makeAllpass(22.9, 0.5)]
  const apR = [makeAllpass(8.1, 0.56), makeAllpass(14.9, 0.54), makeAllpass(24.3, 0.5)]

  const runAllpass = (ap, x) => {
    const delayed = ap.buf[ap.idx]
    const v = x - ap.gain * delayed
    ap.buf[ap.idx] = v
    ap.idx = (ap.idx + 1) % ap.buf.length
    return delayed + ap.gain * v
  }

  const fdnDelaysMs = [37.1, 43.9, 53.3, 61.7, 73.1, 83.9, 97.3, 109.7]
  const lines = fdnDelaysMs.map((ms) => ({
    buf: new Float64Array(Math.round((ms / 1000) * SAMPLE_RATE)),
    idx: 0,
    lp: 0,
  }))
  const feedback = 0.875 // RT60 ≈ 4.1s 极简石材美术馆深邃温润余韵
  const damp = 0.38
  const norm = Math.sqrt(1 / 8)
  const tap = new Float64Array(8)
  const mixed = new Float64Array(8)

  for (let i = 0; i < len; i += 1) {
    let diffL = dryL[i]
    let diffR = dryR[i]
    for (let a = 0; a < 3; a += 1) {
      diffL = runAllpass(apL[a], diffL)
      diffR = runAllpass(apR[a], diffR)
    }

    for (let c = 0; c < 8; c += 1) {
      const line = lines[c]
      const raw = line.buf[line.idx]
      line.lp += damp * (raw - line.lp)
      tap[c] = line.lp
    }

    const s0 = tap[0] + tap[1]
    const d0 = tap[0] - tap[1]
    const s1 = tap[2] + tap[3]
    const d1 = tap[2] - tap[3]
    const s2 = tap[4] + tap[5]
    const d2 = tap[4] - tap[5]
    const s3 = tap[6] + tap[7]
    const d3 = tap[6] - tap[7]

    const a0 = s0 + s1
    const a1 = s0 - s1
    const a2 = d0 + d1
    const a3 = d0 - d1
    const b0 = s2 + s3
    const b1 = s2 - s3
    const b2 = d2 + d3
    const b3 = d2 - d3

    mixed[0] = (a0 + b0) * norm
    mixed[1] = (a2 + b2) * norm
    mixed[2] = (a1 + b1) * norm
    mixed[3] = (a3 + b3) * norm
    mixed[4] = (a0 - b0) * norm
    mixed[5] = (a2 - b2) * norm
    mixed[6] = (a1 - b1) * norm
    mixed[7] = (a3 - b3) * norm

    for (let c = 0; c < 8; c += 1) {
      const line = lines[c]
      const inSig = c % 2 === 0 ? diffL : diffR
      line.buf[line.idx] = inSig * 0.34 + mixed[c] * feedback
      line.idx = (line.idx + 1) % line.buf.length
    }

    const wetL = (tap[0] + tap[2] - tap[4] + tap[6]) * 0.36
    const wetR = (tap[1] - tap[3] + tap[5] + tap[7]) * 0.36
    outL[i] = dryL[i] * (1 - wetMix * 0.3) + wetL * wetMix
    outR[i] = dryR[i] * (1 - wetMix * 0.3) + wetR * wetMix
  }

  return { left: outL, right: outR }
}

function writeStereoWav16(filePath, left, right) {
  const numSamples = left.length
  const dataBytes = numSamples * 4
  const buf = Buffer.alloc(44 + dataBytes)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataBytes, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(2, 22)
  buf.writeUInt32LE(SAMPLE_RATE, 24)
  buf.writeUInt32LE(SAMPLE_RATE * 4, 28)
  buf.writeUInt16LE(4, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataBytes, 40)

  let peak = 0
  for (let i = 0; i < numSamples; i += 1) {
    const a = Math.abs(left[i])
    const b = Math.abs(right[i])
    if (a > peak) peak = a
    if (b > peak) peak = b
  }
  const normGain = peak > 0 ? 0.72 / peak : 1

  let offset = 44
  for (let i = 0; i < numSamples; i += 1) {
    const l = Math.max(-1, Math.min(1, left[i] * normGain))
    const r = Math.max(-1, Math.min(1, right[i] * normGain))
    buf.writeInt16LE(Math.round(l * 32767), offset)
    buf.writeInt16LE(Math.round(r * 32767), offset + 2)
    offset += 4
  }
  fs.writeFileSync(filePath, buf)
}

function measureEbuR128(filePath) {
  const res = execFileSync(
    'sh',
    [
      '-c',
      `ffmpeg -hide_banner -i "${filePath}" -af ebur128=peak=true -f null - 2>&1 | tail -n 20`,
    ],
    { encoding: 'utf8' },
  )
  const iMatch = res.match(/I:\s+(-?\d+(?:\.\d+)?)\s+LUFS/)
  const tpMatch = res.match(/Peak:\s+(-?\d+(?:\.\d+)?)\s+dBFS/)
  const lraMatch = res.match(/LRA:\s+(\d+(?:\.\d+)?)\s+LU/)
  return {
    integratedLufs: iMatch ? Number(iMatch[1]) : Number.NaN,
    truePeakDbfs: tpMatch ? Number(tpMatch[1]) : Number.NaN,
    lraLu: lraMatch ? Number(lraMatch[1]) : Number.NaN,
    raw: res.trim(),
  }
}

function main() {
  const rand = createPrng(202606262)
  const pianoL = new Float64Array(RENDER_SAMPLES)
  const pianoR = new Float64Array(RENDER_SAMPLES)
  const padL = new Float64Array(RENDER_SAMPLES)
  const padR = new Float64Array(RENDER_SAMPLES)

  // 1. 编排 16 小节极简留白毛毡钢琴（自然微揉拍 + 温润力度呼吸）
  for (let bar = 0; bar < TOTAL_BARS; bar += 1) {
    const spec = BARS[bar]
    const barStart = bar * BAR_SEC
    const phraseGain = bar < 4 ? 0.92 : bar < 8 ? 0.98 : bar < 12 ? 1.05 : 0.9

    for (const note of spec.notes) {
      const humanizeSec = (rand() - 0.5) * 0.024
      const velJitter = 0.94 + rand() * 0.12
      renderFeltPianoNote(
        pianoL,
        pianoR,
        {
          startSec: Math.max(0, barStart + note.beat + humanizeSec),
          midi: note.midi,
          velocity: note.vel * phraseGain * velJitter,
          durationSec: BAR_SEC * 1.15,
        },
        rand,
      )
    }
  }

  // 温暖毛毡钢琴柔和低通塑形（4.2 kHz 温润滚降）
  applyLowpassBiquad(pianoL, 4200)
  applyLowpassBiquad(pianoR, 4200)

  // 2. 合成极轻薄暖云室内乐弦乐长音垫（640 Hz 柔和截去中高频，退居钢琴后景）
  renderWarmStringPad(padL, padR, rand)
  applyLowpassBiquad(padL, 640)
  applyLowpassBiquad(padR, 640)

  // 3. 混合干声后送入立体声建筑美术馆 FDN 混响
  const dryL = new Float64Array(RENDER_SAMPLES)
  const dryR = new Float64Array(RENDER_SAMPLES)
  for (let i = 0; i < RENDER_SAMPLES; i += 1) {
    dryL[i] = pianoL[i] * 0.94 + padL[i] * 0.62
    dryR[i] = pianoR[i] * 0.94 + padR[i] * 0.62
  }

  const hall = applyArchitecturalHallReverb(dryL, dryR, 0.52)

  // 4. 无缝循环折返：8 秒自然混响尾音叠加回首段，配合 2 秒尾音淡出与边缘平滑确保 0 咔哒声
  const loopL = new Float64Array(LOOP_SAMPLES)
  const loopR = new Float64Array(LOOP_SAMPLES)
  const tailSamples = RENDER_SAMPLES - LOOP_SAMPLES
  const xfadeSamples = Math.round(CROSSFADE_SEC * SAMPLE_RATE)

  for (let i = 0; i < LOOP_SAMPLES; i += 1) {
    loopL[i] = hall.left[i]
    loopR[i] = hall.right[i]
  }
  for (let i = 0; i < tailSamples; i += 1) {
    const tailFade =
      i > tailSamples - xfadeSamples
        ? Math.cos(((i - (tailSamples - xfadeSamples)) / xfadeSamples) * (Math.PI / 2))
        : 1
    loopL[i] += hall.left[LOOP_SAMPLES + i] * tailFade
    loopR[i] += hall.right[LOOP_SAMPLES + i] * tailFade
  }

  const edgeSmooth = Math.round(0.025 * SAMPLE_RATE)
  for (let i = 0; i < edgeSmooth; i += 1) {
    const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / edgeSmooth)
    loopL[i] *= 0.85 + 0.15 * w
    loopR[i] *= 0.85 + 0.15 * w
    const endIdx = LOOP_SAMPLES - 1 - i
    loopL[endIdx] *= 0.85 + 0.15 * w
    loopR[endIdx] *= 0.85 + 0.15 * w
  }

  // 5. 临时 WAV → 实测响度 → 精确线性增益校准至约 -20.0 LUFS → 压制 48kHz / 128k MP3
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eevee-ambient-'))
  const rawWav = path.join(tmpDir, 'raw.wav')
  fs.mkdirSync(path.dirname(OUTPUT_MP3), { recursive: true })

  try {
    writeStereoWav16(rawWav, loopL, loopR)
    const rawStats = measureEbuR128(rawWav)
    if (!Number.isFinite(rawStats.integratedLufs)) {
      throw new Error(`无法测得临时 WAV 响度:\n${rawStats.raw}`)
    }
    const gainDb = TARGET_LUFS - rawStats.integratedLufs

    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        rawWav,
        '-af',
        `highpass=f=28,volume=${gainDb.toFixed(2)}dB,alimiter=limit=-2.0dB:attack=5:release=60:level=disabled`,
        '-ar',
        String(SAMPLE_RATE),
        '-ac',
        '2',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
        '-metadata',
        'title=Eevee Architectural Ambient',
        '-metadata',
        'artist=DreamStars Studio',
        OUTPUT_MP3,
      ],
      { stdio: 'inherit' },
    )

    const finalStats = measureEbuR128(OUTPUT_MP3)
    const fileBytes = fs.statSync(OUTPUT_MP3).size
    const probe = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration,bit_rate,size:stream=sample_rate,channels,codec_name',
        '-of',
        'json',
        OUTPUT_MP3,
      ],
      { encoding: 'utf8' },
    )

    console.log(
      JSON.stringify(
        {
          output: path.relative(ROOT, OUTPUT_MP3),
          bytes: fileBytes,
          sizeKB: Number((fileBytes / 1024).toFixed(1)),
          integratedLufs: finalStats.integratedLufs,
          truePeakDbfs: finalStats.truePeakDbfs,
          lraLu: finalStats.lraLu,
          ffprobe: JSON.parse(probe),
        },
        null,
        2,
      ),
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

main()
