#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""T-009 本機原創 BGM 程序合成引擎（synthBgm.py；繁體中文註釋）

讀 bgmScorePlan.json（bgmCompose.py 產生）→ 逐 Cue 以 numpy/scipy 合成 48kHz 立體聲 WAV：
- 完全離線、原創、可商用，無第三方著作權（不取樣、不抄旋律）。
- 依總綱的 BPM／調性／音色宇宙／能量曲線／卡點（驟停＋衝擊音＋Riser）編排。
- 樂器：soft_pad、warm_strings、tension_strings、brass_swell、pulse_synth、clean_pluck、acoustic_pluck、
  felt_piano、pizzicato、marimba、pluck、sub_bass、low_drone、heartbeat、guzheng、xiao、erhu、dissonant_strings、cello_sustain；
  打擊：action（太鼓/大鼓/軍鼓/16 分 Hi-hat）、tech（四踩/拍手/offbeat hat）、comedy（木魚/沙錘）、warm（沙錘/輕刷）、soft（極輕）、heartbeat、none。
- 輸出：<T-009>/bgm/synth_<CUE>.wav、bgmSynthesis.json；可再輸出 bgmRecommendations.synth.json 供 prepareBgmMix.py 直接使用。

用法：
  py -3 ...\\synthBgm.py --folder "<branch>" --all --writeRecommendations
  py -3 ...\\synthBgm.py --plan "<T-009>\\bgmScorePlan.json" --cue CUE-01
  py -3 ...\\synthBgm.py --plan ... --all --mergeRecommendations "<T-009>\\bgmRecommendations.json"
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import sys
import wave
from datetime import datetime
from pathlib import Path
from typing import Any

import numpy as np
from scipy import signal

SR = 48000


def configure_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (LookupError, OSError):
                pass


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8-sig"))


def midi_to_freq(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


# ---------------------------------------------------------------------------
# 基礎 DSP 工具
# ---------------------------------------------------------------------------
def t_axis(n: int) -> np.ndarray:
    return np.arange(n, dtype=np.float64) / SR


def fade_env(n: int, fade_in: float = 0.006, fade_out: float = 0.02) -> np.ndarray:
    env = np.ones(n, dtype=np.float64)
    fi = min(n, int(max(0.0, fade_in) * SR))
    fo = min(n, int(max(0.0, fade_out) * SR))
    if fi > 1:
        env[:fi] *= np.linspace(0, 1, fi) ** 0.7
    if fo > 1:
        env[-fo:] *= np.linspace(1, 0, fo) ** 1.2
    return env


def lp(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    nyq = SR / 2.0
    cutoff = max(30.0, min(cutoff, nyq * 0.94))
    sos = signal.butter(order, cutoff / nyq, btype="low", output="sos")
    return signal.sosfilt(sos, x)


def hp(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    nyq = SR / 2.0
    cutoff = max(20.0, min(cutoff, nyq * 0.94))
    sos = signal.butter(order, cutoff / nyq, btype="high", output="sos")
    return signal.sosfilt(sos, x)


def bp(x: np.ndarray, low: float, high: float, order: int = 2) -> np.ndarray:
    nyq = SR / 2.0
    low = max(20.0, min(low, nyq * 0.9))
    high = max(low + 50, min(high, nyq * 0.95))
    sos = signal.butter(order, [low / nyq, high / nyq], btype="band", output="sos")
    return signal.sosfilt(sos, x)


def additive(freq: float, n: int, partials: list[tuple[float, float, float, float]], phase_seed: int = 0) -> np.ndarray:
    """partials: (ratio, amp, decayRate, phaseOffset)"""
    t = t_axis(n)
    out = np.zeros(n, dtype=np.float64)
    rng = random.Random(phase_seed)
    for ratio, amp, decay, phase in partials:
        f = freq * ratio
        if f >= SR * 0.45:
            continue
        ph = phase + rng.random() * 0.6
        if decay > 0:
            out += amp * np.sin(2 * np.pi * f * t + ph) * np.exp(-t * decay)
        else:
            out += amp * np.sin(2 * np.pi * f * t + ph)
    return out


def saw_stack(freq: float, n: int, harmonics: int = 10, rolloff: float = 1.25, detune_cents: float = 0.0, seed: int = 1) -> np.ndarray:
    rng = random.Random(seed)
    t = t_axis(n)
    out = np.zeros(n, dtype=np.float64)
    for i in range(harmonics):
        h = i + 1
        f = freq * h * (2 ** ((detune_cents + rng.uniform(-3, 3)) / 1200.0))
        if f >= SR * 0.45:
            break
        out += (1.0 / (h ** rolloff)) * np.sin(2 * np.pi * f * t + rng.uniform(0, 2 * np.pi))
    return out


# ---------------------------------------------------------------------------
# 樂器音色（回傳 mono float64）
# ---------------------------------------------------------------------------
def tone_pad(freq: float, dur: float, seed: int, cutoff: float = 1500.0, attack: float = 0.9, release: float = 1.4) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    x = saw_stack(freq, n, harmonics=6, rolloff=1.7, seed=seed) + 0.6 * np.sin(2 * np.pi * freq * 0.5 * t_axis(n))
    x = lp(x, cutoff, 2)
    env = fade_env(n, attack, release)
    # 緩慢 LFO 呼吸
    lfo = 0.85 + 0.15 * np.sin(2 * np.pi * 0.21 * t_axis(n) + seed)
    return x * env * lfo


def tone_strings(freq: float, dur: float, seed: int, cutoff: float = 2600.0, attack: float = 0.5, release: float = 1.0, vib: bool = True) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    t = t_axis(n)
    stack = np.zeros(n)
    for k, det in enumerate((-6, 0, 7)):
        stack += saw_stack(freq, n, harmonics=9, rolloff=1.35, detune_cents=det, seed=seed + k * 17)
    stack /= 3.0
    if vib:
        mod = 1.0 + 0.12 * np.sin(2 * np.pi * 5.3 * t + seed)
        stack *= mod
    stack = lp(stack, cutoff, 2)
    env = fade_env(n, attack, release)
    return stack * env


def tone_staccato_string(freq: float, dur: float, seed: int, cutoff: float = 2800.0) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    x = saw_stack(freq, n, harmonics=8, rolloff=1.15, seed=seed)
    x = lp(x, cutoff, 2)
    env = fade_env(n, 0.008, 0.05) * np.exp(-t_axis(n) * 7.0)
    return x * env


def tone_felt_piano(freq: float, dur: float, seed: int, brightness: float = 0.5, velocity: float = 1.0) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    t = t_axis(n)
    base_decay = 1.4 + 1.6 * (1.0 - brightness) * 2.0
    partials = []
    for h in range(1, 8):
        amp = 1.0 / (h ** (1.55 + 0.45 * (1 - brightness)))
        dec = base_decay * (0.55 + 0.42 * h)
        partials.append((h * (1 + 0.00012 * h * h), amp, dec, 0.0))
    x = additive(freq, n, partials, phase_seed=seed)
    # 毛氈感：極短低通噪聲敲擊
    rng = np.random.default_rng(seed)
    hammer = rng.standard_normal(min(n, int(0.035 * SR))) * np.exp(-t_axis(min(n, int(0.035 * SR))) * 120)
    hammer = lp(hammer, 1400 + brightness * 1200, 2) * 0.08
    x[: len(hammer)] += hammer
    x = lp(x, 1600 + brightness * 2600, 2)
    env = fade_env(n, 0.008, 0.08)
    return x * env * velocity


def tone_pluck(freq: float, dur: float, seed: int, decay: float = 3.2, brightness: float = 0.55, pluck_noise: float = 0.05, bend: float = 0.0) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    t = t_axis(n)
    rng = random.Random(seed)
    x = np.zeros(n)
    for h in range(1, 9):
        if freq * h >= SR * 0.45:
            break
        amp = (1.0 / (h ** (1.15 + (1 - brightness) * 0.6))) * (0.85 + 0.3 * rng.random())
        d = decay * (0.75 + 0.42 * h)
        detune = 1 + 0.0006 * h
        if bend:
            ph = 2 * np.pi * freq * h * (t + bend * 0.004 * np.exp(-t * 22.0))
        else:
            ph = 2 * np.pi * freq * h * detune * t
        x += amp * np.sin(ph + rng.uniform(0, 2 * np.pi)) * np.exp(-t * d)
    if pluck_noise > 0:
        m = int(min(n, 0.012 * SR))
        burst = rng_noise(m, seed) * np.exp(-t_axis(m) * 180) * pluck_noise
        x[:m] += burst
    return x * fade_env(n, 0.003, 0.04)


def rng_noise(n: int, seed: int) -> np.ndarray:
    return np.random.default_rng(seed).standard_normal(n)


def tone_marimba(freq: float, dur: float, seed: int) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    t = t_axis(n)
    x = (
        1.0 * np.sin(2 * np.pi * freq * t) * np.exp(-t * 9.0)
        + 0.42 * np.sin(2 * np.pi * freq * 4.0 * t) * np.exp(-t * 26.0)
        + 0.15 * np.sin(2 * np.pi * freq * 9.2 * t) * np.exp(-t * 48.0)
    )
    x[: int(0.004 * SR)] += rng_noise(int(0.004 * SR), seed) * 0.05
    return x * fade_env(n, 0.002, 0.03)


def tone_bell(freq: float, dur: float, seed: int) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    t = t_axis(n)
    x = (
        0.7 * np.sin(2 * np.pi * freq * t) * np.exp(-t * 2.4)
        + 0.35 * np.sin(2 * np.pi * freq * 2.76 * t) * np.exp(-t * 4.2)
        + 0.2 * np.sin(2 * np.pi * freq * 5.4 * t) * np.exp(-t * 7.0)
    )
    return x * fade_env(n, 0.002, 0.15)


def tone_pulse(freq: float, dur: float, seed: int, cutoff: float = 1900.0, decay: float = 10.0) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    t = t_axis(n)
    # 混合方波／鋸齒諧波再低通
    x = np.zeros(n)
    for h in range(1, 10):
        f = freq * h
        if f > SR * 0.45:
            break
        x += (1.0 / h) * np.sin(2 * np.pi * f * t + (0.25 if h % 2 else 0)) * (1.0 if h % 2 else 0.5)
    x = lp(x, cutoff, 2)
    env = fade_env(n, 0.004, 0.03) * np.exp(-t * decay)
    return x * env


def tone_bass(freq: float, dur: float, seed: int) -> np.ndarray:
    n = int(dur * SR)
    if n < 64:
        return np.zeros(64)
    t = t_axis(n)
    x = np.sin(2 * np.pi * freq * t) + 0.22 * np.sin(2 * np.pi * freq * 2 * t) + 0.08 * np.sin(2 * np.pi * freq * 3 * t)
    x = np.tanh(x * 1.3) / 1.3
    return x * fade_env(n, 0.012, 0.12)


def tone_drone(freq: float, dur: float, seed: int) -> np.ndarray:
    n = int(dur * SR)
    if n < 128:
        return np.zeros(128)
    t = t_axis(n)
    x = (
        np.sin(2 * np.pi * freq * t)
        + 0.5 * np.sin(2 * np.pi * freq * 1.5 * t + 0.4)
        + 0.28 * np.sin(2 * np.pi * freq * 0.5 * t)
        + 0.1 * np.sin(2 * np.pi * freq * 2.01 * t)
    )
    air = lp(rng_noise(n, seed), 420, 2) * 0.08
    lfo = 0.78 + 0.22 * np.sin(2 * np.pi * 0.13 * t + seed)
    return (x + air) * lfo * fade_env(n, min(2.0, dur * 0.2), min(2.0, dur * 0.25))


def tone_xiao(freq: float, dur: float, seed: int) -> np.ndarray:
    n = int(dur * SR)
    if n < 128:
        return np.zeros(128)
    t = t_axis(n)
    vib = 1.0 + 0.008 * np.sin(2 * np.pi * 4.8 * t) * np.minimum(1.0, t / 0.6)
    phase = 2 * np.pi * freq * np.cumsum(vib) / SR
    x = np.sin(phase) + 0.28 * np.sin(2 * phase) + 0.1 * np.sin(3 * phase)
    breath = bp(rng_noise(n, seed), freq * 1.6, min(freq * 5.5, 9000), 2) * 0.16
    env = fade_env(n, min(0.25, dur * 0.18), min(0.4, dur * 0.25))
    return (x + breath) * env


def tone_erhu(freq: float, dur: float, seed: int) -> np.ndarray:
    n = int(dur * SR)
    if n < 128:
        return np.zeros(128)
    t = t_axis(n)
    vib = 1.0 + 0.012 * np.sin(2 * np.pi * 5.6 * t) * np.minimum(1.0, t / 0.5)
    t_slide = t - 0.03 * (1 - np.exp(-t * 30))  # 短滑音
    x = np.zeros(n)
    for h in range(1, 8):
        ph = 2 * np.pi * freq * h * np.cumsum(vib) / SR
        x += (1.0 / (h ** 1.05)) * np.sin(ph)
    x = np.interp(t, t_slide, x) if np.all(np.diff(t_slide) > 0) else x
    x = lp(x, 2600, 2) * (0.85 + 0.15 * np.sin(2 * np.pi * 0.5 * t))
    return x * fade_env(n, min(0.12, dur * 0.12), min(0.3, dur * 0.22))


# ---------------------------------------------------------------------------
# 打擊與效果
# ---------------------------------------------------------------------------
def perc_kick(strength: float = 1.0, f_start: float = 140.0, f_end: float = 46.0, dur: float = 0.42, decay: float = 13.0) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    freq = f_end + (f_start - f_end) * np.exp(-t * 28.0)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    body = np.sin(phase) * np.exp(-t * decay)
    click = rng_noise(int(0.004 * SR), 77) * np.exp(-t_axis(int(0.004 * SR)) * 300) * 0.2
    x = body
    x[: len(click)] += click
    return np.tanh(x * 1.6) / 1.6 * strength * fade_env(n, 0.002, 0.05)


def perc_taiko(strength: float = 1.0, pitch: float = 78.0, dur: float = 0.65) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    freq = pitch + 55.0 * np.exp(-t * 38.0)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    body = np.sin(phase) * np.exp(-t * 8.5)
    skin = bp(rng_noise(n, 991), 180, 1400, 2) * np.exp(-t * 24.0) * 0.4
    x = np.tanh((body + skin) * 1.4) / 1.4
    return x * strength * fade_env(n, 0.002, 0.08)


def perc_snare(strength: float = 1.0, dur: float = 0.2) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    noise = hp(rng_noise(n, 313), 1300, 2) * np.exp(-t * 26.0) * 0.8
    tone = np.sin(2 * np.pi * 185 * t) * np.exp(-t * 34.0) * 0.35
    return (noise + tone) * strength * fade_env(n, 0.001, 0.03)


def perc_clap(strength: float = 1.0, dur: float = 0.22) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    env = np.zeros(n)
    for offset in (0.0, 0.011, 0.024):
        m = int(offset * SR)
        env[m:] += np.exp(-(t[: n - m]) * 34.0) * (0.8 if offset else 1.0)
    x = bp(rng_noise(n, 555), 900, 4500, 2) * env * 0.7
    return x * strength * fade_env(n, 0.001, 0.04)


def perc_hat(strength: float = 1.0, dur: float = 0.055, open_hat: bool = False) -> np.ndarray:
    n = int(dur * SR * (3.0 if open_hat else 1.0))
    t = t_axis(n)
    x = hp(rng_noise(n, 4242), 7200, 2) * np.exp(-t * (16.0 if open_hat else 70.0))
    return x * strength * fade_env(n, 0.001, 0.01)


def perc_shaker(strength: float = 1.0, dur: float = 0.1) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    env = np.minimum(1.0, t / 0.018) * np.exp(-np.maximum(0, t - 0.018) * 42.0)
    x = bp(rng_noise(n, 808), 3800, 9500, 2) * env
    return x * strength * fade_env(n, 0.002, 0.02)


def perc_woodblock(strength: float = 1.0, dur: float = 0.1, pitch: float = 880.0) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    x = np.sin(2 * np.pi * pitch * t) * np.exp(-t * 55.0) + 0.45 * np.sin(2 * np.pi * pitch * 1.93 * t) * np.exp(-t * 85.0)
    return x * strength * fade_env(n, 0.001, 0.02)


def perc_rim(strength: float = 1.0, dur: float = 0.08) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    x = bp(rng_noise(n, 616), 1400, 3200, 2) * np.exp(-t * 90.0) + 0.4 * np.sin(2 * np.pi * 420 * t) * np.exp(-t * 80.0)
    return x * strength * fade_env(n, 0.001, 0.02)


def perc_heartbeat(strength: float = 1.0, dur: float = 0.55) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    x = np.zeros(n)
    for off, gain in ((0.0, 1.0), (0.19, 0.72)):
        m = int(off * SR)
        tt = t[: n - m]
        f = 52.0 + 20.0 * np.exp(-tt * 30.0)
        phase = 2 * np.pi * np.cumsum(f) / SR
        x[m:] += gain * np.sin(phase) * np.exp(-tt * 15.0)
    x = lp(x, 160, 2)
    return x * strength * fade_env(n, 0.004, 0.06)


def fx_riser(dur: float, seed: int = 123, strength: float = 0.5) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n) / max(dur, 1e-3)
    noise = hp(rng_noise(n, seed), 700, 2) * (t ** 2.2) * 0.5
    sweep_f = 180.0 + 520.0 * (t ** 1.8)
    sweep = np.sin(2 * np.pi * np.cumsum(sweep_f) / SR) * (t ** 2.4) * 0.14
    return (noise + sweep) * strength * fade_env(n, 0.05, 0.01)


def fx_impact(seed: int = 777, strength: float = 0.9, dur: float = 1.8) -> np.ndarray:
    n = int(dur * SR)
    t = t_axis(n)
    freq = 36.0 + 85.0 * np.exp(-t * 18.0)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    sub = np.tanh(np.sin(phase) * 1.5) / 1.5 * np.exp(-t * 3.6)
    burst = lp(rng_noise(n, seed), 420, 2) * np.exp(-t * 10.0) * 0.55
    shimmer = hp(rng_noise(n, seed + 5), 2400, 2) * np.exp(-t * 14.0) * 0.22
    x = sub + burst + shimmer
    return x * strength * fade_env(n, 0.002, 0.5)


# ---------------------------------------------------------------------------
# 編曲引擎
# ---------------------------------------------------------------------------
SCALE_INTERVALS = {
    "minor": [0, 2, 3, 5, 7, 8, 10],
    "major": [0, 2, 4, 5, 7, 9, 11],
    "pentatonic": [0, 2, 4, 7, 9],
}


def chord_third(quality: str, mode: str) -> int:
    if quality == "min":
        return 3
    if quality == "maj":
        return 4
    if quality == "sus":
        return 7
    return 4


def snap_scale(offset: int, scale: list[int]) -> int:
    """把半音偏移吸附到調內音（取最近；保留八度）。"""
    octave, rem = divmod(int(offset), 12)
    nearest = min(scale, key=lambda s: abs(s - rem))
    return octave * 12 + nearest


def energy_interp(points: list[dict[str, float]]):
    pts = sorted((float(p["at"]), float(p["value"])) for p in points) if points else [(0.0, 0.5), (1.0, 0.5)]

    def fn(frac: float) -> float:
        frac = max(0.0, min(1.0, frac))
        if frac <= pts[0][0]:
            return pts[0][1]
        for i in range(len(pts) - 1):
            a, va = pts[i]
            b, vb = pts[i + 1]
            if a <= frac <= b:
                if b - a < 1e-9:
                    return vb
                u = (frac - a) / (b - a)
                return va + (vb - va) * u
        return pts[-1][1]

    return fn


def synth_cue(cue: dict[str, Any], out_path: Path) -> dict[str, Any]:
    cfg = cue["synth"]
    total = float(cue["duration"])
    n_total = int(round(total * SR))
    bpm = float(cfg.get("bpm") or 100)
    beat = 60.0 / bpm
    bar = beat * 4.0
    seed = int(cfg.get("seed") or 1)
    rng = random.Random(seed)
    nrng = np.random.default_rng(seed)

    root = int(cfg.get("keyRootMidi") or 60)
    mode = str(cfg.get("mode") or "major")
    scale = SCALE_INTERVALS.get(mode, SCALE_INTERVALS["major"])
    progression = cfg.get("progression") or [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]]
    palette = list(cfg.get("palette") or ["soft_pad", "sub_bass"])
    brightness = float(cfg.get("brightness") or 0.5)
    reverb_wet = float(cfg.get("reverb") or 0.2)
    drums = str(cfg.get("drums") or "none")
    drum_level = float(cfg.get("drumLevel") or 0.0)
    arp = str(cfg.get("arp") or "piano_arp")
    arp_level = float(cfg.get("arpLevel") or 0.5)
    motif = list(cfg.get("motif") or [0, 4, 7, 12, 9, 7])
    swing = float(cfg.get("swing") or 0.0)
    hit_points = list(cfg.get("hitPoints") or [])
    e_at = energy_interp(cfg.get("energy") or [])

    musical = np.zeros((n_total, 2), dtype=np.float64)
    fx_bus = np.zeros((n_total, 2), dtype=np.float64)

    def add(buf: np.ndarray, sig: np.ndarray, start_sec: float, gain: float = 1.0, pan: float = 0.0) -> None:
        if sig is None or len(sig) == 0 or gain <= 1e-5:
            return
        s = int(round(start_sec * SR))
        if s >= n_total:
            return
        if s < 0:
            sig = sig[-s:]
            s = 0
        m = min(len(sig), n_total - s)
        if m <= 0:
            return
        p = max(-1.0, min(1.0, pan))
        ang = (p + 1.0) * math.pi / 4.0
        buf[s : s + m, 0] += sig[:m] * gain * math.cos(ang)
        buf[s : s + m, 1] += sig[:m] * gain * math.sin(ang)

    def add_wide(buf: np.ndarray, sig: np.ndarray, start_sec: float, gain: float = 1.0, width: float = 0.55) -> None:
        add(buf, sig, start_sec, gain, -width)
        add(buf, sig, start_sec, gain, width)

    # 和弦時間表
    chord_bars = 2 if bpm <= 96 else 1
    chord_len = bar * chord_bars
    chords: list[dict[str, Any]] = []
    pos = 0.0
    ci = 0
    while pos < total - 0.05:
        offset, quality = progression[ci % len(progression)]
        third = chord_third(str(quality), mode)
        root_midi = root + int(offset)
        chord_root_freq = midi_to_freq(root_midi)
        chords.append({"start": pos, "end": min(total, pos + chord_len), "root": root_midi, "third": third, "quality": str(quality), "freq": chord_root_freq})
        pos += chord_len
        ci += 1

    # 調內動機音高（相對主音，避開和弦衝突）
    motif_midi = [root + 12 + snap_scale(int(m), scale) for m in motif]

    # ---- 1) 持續鋪底與弦樂 ----
    if any(p in palette for p in ("soft_pad", "pad")):
        for ch in chords:
            e = e_at((ch["start"] + 0.3) / total)
            g = (0.075 + 0.10 * e) * (1.0 if e > 0.04 else 0.3)
            dur = (ch["end"] - ch["start"]) + 0.9
            for semi, pan in ((0, -0.25), (ch["third"], 0.22), (7, 0.0), (12, 0.3)):
                f = midi_to_freq(ch["root"] + semi)
                sig = tone_pad(f, dur, seed + semi + int(ch["start"] * 10), cutoff=900 + brightness * 1700, attack=0.7, release=1.1)
                add(musical, sig, ch["start"], g, pan)

    if "warm_strings" in palette:
        for ch in chords:
            e = e_at((ch["start"] + 0.2) / total)
            if e < 0.2:
                continue
            g = (0.03 + 0.075 * e)
            dur = (ch["end"] - ch["start"]) + 1.0
            for semi, pan in ((12, -0.35), (12 + ch["third"], 0.35), (19, 0.0)):
                f = midi_to_freq(ch["root"] + semi)
                sig = tone_strings(f, dur, seed + semi + 3, cutoff=1900 + brightness * 1600, attack=0.55, release=1.0)
                add(musical, sig, ch["start"], g, pan)

    if "cello_sustain" in palette:
        for ch in chords:
            e = e_at((ch["start"] + 0.2) / total)
            if e < 0.15:
                continue
            sig = tone_strings(midi_to_freq(ch["root"] - 12), (ch["end"] - ch["start"]) + 0.8, seed + 41, cutoff=950, attack=0.4, release=0.9)
            add(musical, sig, ch["start"], 0.055 + 0.05 * e, 0.1)

    if "low_drone" in palette:
        sig = tone_drone(midi_to_freq(root - 12), total, seed + 9)[:n_total]
        add(musical, sig, 0.0, 0.2, 0.0)
        sig2 = tone_drone(midi_to_freq(root - 5), total, seed + 13)[:n_total]
        add(musical, sig2, 0.0, 0.06, 0.3)

    if "dissonant_strings" in palette:
        for ch in chords:
            e = e_at((ch["start"] + 0.4) / total)
            if e < 0.12:
                continue
            dur = (ch["end"] - ch["start"]) + 1.2
            for semi, pan in ((1, -0.3), (6, 0.3), (13, 0.0)):
                f = midi_to_freq(ch["root"] + 12 + semi)
                sig = tone_strings(f, dur, seed + semi + 23, cutoff=1150 + brightness * 700, attack=1.2, release=1.4, vib=True)
                sig *= 0.7 + 0.3 * np.sin(2 * np.pi * (0.6 + 0.1 * semi) * t_axis(len(sig)))
                add(musical, sig, ch["start"], 0.022 + 0.05 * e, pan)

    if "tension_strings" in palette:
        # 短促斷奏 ostinato（8 分／16 分網格）
        grid = beat / 2.0
        for ch in chords:
            k = 0
            tcur = ch["start"]
            while tcur < ch["end"] - 0.02:
                e = e_at(tcur / total)
                if e > 0.3:
                    pattern = (0, ch["third"], 7, ch["third"], 12, 7, ch["third"], 7)
                    semi = pattern[k % len(pattern)]
                    f = midi_to_freq(ch["root"] + 12 + semi)
                    g = (0.028 + 0.055 * e) * (1.0 if k % 4 == 0 else 0.72)
                    sig = tone_staccato_string(f, min(0.26, grid * 0.95), seed + k + int(tcur * 100), cutoff=1900 + brightness * 1500)
                    add(musical, sig, tcur, g, -0.18 if k % 2 == 0 else 0.18)
                tcur += grid
                k += 1
        # 高音持續張力層
        for ch in chords:
            e = e_at((ch["start"] + 0.5) / total)
            if e < 0.55:
                continue
            for semi, pan in ((19, -0.3), (24, 0.3)):
                sig = tone_strings(midi_to_freq(ch["root"] + semi), (ch["end"] - ch["start"]) + 0.6, seed + semi, cutoff=3600, attack=0.8, release=0.8)
                sig *= 0.75 + 0.25 * np.sin(2 * np.pi * 8.0 * t_axis(len(sig)))
                add(musical, sig, ch["start"], 0.014 + 0.03 * e, pan)

    # ---- 2) 低音 ----
    if "sub_bass" in palette:
        for ch in chords:
            e = e_at((ch["start"] + 0.2) / total)
            if e < 0.16:
                continue
            g = 0.11 + 0.10 * e
            # 每拍重新起音，帶律動
            steps = max(1, int(round((ch["end"] - ch["start"]) / beat)))
            for s in range(steps):
                tcur = ch["start"] + s * beat
                e_local = e_at(tcur / total)
                if e_local < 0.16:
                    continue
                f = midi_to_freq(ch["root"] - 12)
                sig = tone_bass(f, min(beat * 0.92, total - tcur), seed + s)
                add(musical, sig, tcur, g * (0.85 if s % 2 else 1.0), 0.0)

    # ---- 3) 撥弦／鍵盤／旋律 ----
    if "felt_piano" in palette:
        # 每 2 小節一句動機，穿插和弦根音
        phrase_len = bar * 2.0
        pos = chord_len * 0.0
        # 階段性音型（附點節奏）
        rhythm = [0.0, 0.5, 1.0, 1.5, 2.0, 3.0, 3.5, 4.0, 5.0, 5.5, 6.0, 7.0]
        while pos < total - 0.1:
            e = e_at(pos / total)
            if e > 0.08:
                note_idx = 0
                for r in rhythm:
                    tcur = pos + r * beat
                    if tcur >= total - 0.05:
                        break
                    e_local = e_at(tcur / total)
                    if e_local < 0.08:
                        note_idx += 1
                        continue
                    midi = motif_midi[note_idx % len(motif_midi)]
                    vel = 0.72 + 0.28 * e_local
                    g = (0.05 + 0.10 * e_local) * vel
                    sig = tone_felt_piano(midi_to_freq(midi), min(2.8, total - tcur), seed + note_idx, brightness=brightness, velocity=vel)
                    add(musical, sig, tcur, g, -0.12 + 0.24 * ((note_idx % 3) / 2.0))
                    note_idx += 1
            # 左手低音八度
            ch = next((c for c in chords if c["start"] <= pos < c["end"]), chords[0])
            for b in (0.0, 2.0):
                tcur = pos + b * beat
                if tcur < total - 0.05:
                    sig = tone_felt_piano(midi_to_freq(ch["root"] - 12 + 12), min(3.2, total - tcur), seed + 900 + int(tcur), brightness=max(0.2, brightness - 0.2), velocity=0.8)
                    add(musical, sig, tcur, 0.055 + 0.03 * e_at(tcur / total), -0.05)
            pos += phrase_len

    if "pizzicato" in palette:
        for ch in chords:
            steps = max(1, int(round((ch["end"] - ch["start"]) / (beat / 2.0))))
            for s in range(steps):
                tcur = ch["start"] + s * (beat / 2.0)
                e = e_at(tcur / total)
                if e < 0.1:
                    continue
                if s % 4 == 3:  # 留白做喜劇律動
                    continue
                pattern = (0, ch["third"], 7, ch["third"], 12, 7)
                midi = ch["root"] + 12 + pattern[s % len(pattern)]
                swing_off = swing * beat * 0.25 if s % 2 == 1 else 0.0
                sig = tone_pluck(midi_to_freq(midi), 0.32, seed + s, decay=9.5, brightness=0.62, pluck_noise=0.04)
                add(musical, sig, tcur + swing_off, (0.09 + 0.1 * e) * (1.15 if s % 4 == 0 else 0.8), -0.2 if s % 2 == 0 else 0.2)

    if "marimba" in palette:
        for ch in chords:
            for s in range(int(round((ch["end"] - ch["start"]) / beat))):
                tcur = ch["start"] + s * beat
                e = e_at(tcur / total)
                if e < 0.15:
                    continue
                off = (0.5 if s % 2 == 0 else 0.0) * beat
                midi = ch["root"] + 24 + (7 if s % 2 == 0 else ch["third"])
                sig = tone_marimba(midi_to_freq(midi), 0.35, seed + s)
                add(musical, sig, tcur + off + (swing * beat * 0.25 if off else 0.0), 0.05 + 0.075 * e, 0.25 if s % 2 == 0 else -0.25)

    if "guzheng" in palette:
        # 五聲音階撥弦樂句（稀疏）
        penta = sorted(set(snap_scale(x, scale) for x in (0, 2, 4, 7, 9, 12, 14, 16, 19)))
        for ch in chords:
            for s in range(int(round((ch["end"] - ch["start"]) / (beat / 2.0)))):
                tcur = ch["start"] + s * (beat / 2.0)
                e = e_at(tcur / total)
                if e < 0.12 or (s % 4 == 3 and e < 0.6):
                    continue
                midi = root + 12 + penta[(s * 2 + (seed % 3)) % len(penta)]
                sig = tone_pluck(midi_to_freq(midi), 1.4, seed + s, decay=2.6, brightness=0.62, pluck_noise=0.07, bend=0.7)
                add(musical, sig, tcur, 0.085 + 0.1 * e, -0.25 + 0.5 * ((s % 3) / 2.0))

    if "xiao" in palette:
        penta = sorted(set(snap_scale(x, scale) for x in (0, 2, 4, 7, 9, 12, 14)))
        pos = chord_len * 0.5
        k = 0
        while pos < total - 0.4:
            e = e_at(pos / total)
            if e > 0.25 and (k % 3 != 2):
                midi = root + 12 + penta[(k * 2 + 1) % len(penta)]
                dur = min(chord_len * 0.7, total - pos)
                sig = tone_xiao(midi_to_freq(midi), dur, seed + k * 7)
                add(musical, sig, pos, 0.045 + 0.06 * e, 0.18)
            pos += chord_len * 0.75
            k += 1

    if "erhu" in palette:
        penta = sorted(set(snap_scale(x, scale) for x in (0, 2, 4, 7, 9, 12)))
        pos = chord_len * 1.0
        k = 0
        while pos < total - 0.5:
            e = e_at(pos / total)
            if e > 0.3:
                midi = root + 12 + penta[(k * 3 + 2) % len(penta)]
                dur = min(chord_len * 0.95, total - pos)
                sig = tone_erhu(midi_to_freq(midi), dur, seed + k * 11)
                add(musical, sig, pos, 0.035 + 0.05 * e, -0.2)
            pos += chord_len * 1.25
            k += 1

    # pulse / clean_pluck / acoustic_pluck / pluck（arp 類）
    if "pulse_synth" in palette or arp in ("pulse16", "pulse8"):
        step = beat / 4.0 if arp == "pulse16" else beat / 2.0
        for ch in chords:
            k = 0
            tcur = ch["start"]
            while tcur < ch["end"] - 0.01:
                e = e_at(tcur / total)
                if e > 0.22:
                    seq = (0, 7, 12, 7, ch["third"], 12, 7, 12)
                    midi = ch["root"] + 12 + seq[k % len(seq)]
                    sig = tone_pulse(midi_to_freq(midi), step * 1.1, seed + k + int(tcur * 50), cutoff=1200 + brightness * 2600, decay=14.0)
                    acc = 1.25 if k % 4 == 0 else (0.75 if k % 2 else 0.95)
                    add(musical, sig, tcur, (0.03 + 0.06 * e) * acc * (arp_level + 0.3), -0.28 if k % 2 == 0 else 0.28)
                tcur += step
                k += 1

    if "clean_pluck" in palette or "pluck" in palette:
        for ch in chords:
            for s in range(int(round((ch["end"] - ch["start"]) / (beat / 2.0)))):
                tcur = ch["start"] + s * (beat / 2.0)
                e = e_at(tcur / total)
                if e < 0.18 or s % 4 == 2:
                    continue
                seq = (12, 19, 24, 19, 12 + ch["third"], 19)
                midi = ch["root"] + seq[(s * 3 + (seed % 2)) % len(seq)]
                sig = tone_pluck(midi_to_freq(midi), 0.5, seed + s + 77, decay=6.5, brightness=0.66, pluck_noise=0.03)
                add(musical, sig, tcur, (0.035 + 0.06 * e) * (arp_level + 0.2), 0.3 if s % 2 == 0 else -0.3)

    if "acoustic_pluck" in palette:
        for ch in chords:
            seq = (0, 7, 12, 12 + ch["third"], 12, 7, 12 + ch["third"], 7)
            for s in range(int(round((ch["end"] - ch["start"]) / (beat / 2.0)))):
                tcur = ch["start"] + s * (beat / 2.0)
                e = e_at(tcur / total)
                if e < 0.1:
                    continue
                midi = ch["root"] + seq[s % len(seq)]
                sig = tone_pluck(midi_to_freq(midi), 1.1, seed + s + 301, decay=3.0, brightness=0.5, pluck_noise=0.06)
                add(musical, sig, tcur + (swing * beat * 0.25 if s % 2 else 0.0), (0.045 + 0.075 * e) * (1.1 if s % 4 == 0 else 0.8), -0.15 if s % 2 == 0 else 0.15)

    # ---- 4) 打擊 ----
    def schedule(perc_fn, start: float, gain: float, pan: float = 0.0, scale_with_energy: bool = True) -> None:
        if gain <= 1e-4:
            return
        sig = perc_fn
        add(musical, sig, start, gain, pan)

    if drum_level > 0.0 and drums != "none":
        if drums == "action":
            per_bar = bar
            bar_idx = 0
            pos0 = 0.0
            while pos0 < total - 0.05:
                e_bar = e_at((pos0 + per_bar * 0.5) / total)
                if e_bar > 0.42:
                    # 太鼓重拍
                    for b, g, pan in ((0.0, 0.9, 0.0), (1.5, 0.55, -0.2), (2.0, 0.8, 0.0), (3.5, 0.5, 0.2)):
                        tcur = pos0 + b * beat
                        if tcur < total - 0.1 and e_at(tcur / total) > 0.42:
                            schedule(perc_taiko(1.0, 80.0 if b in (0.0, 2.0) else 96.0), tcur, (0.10 + 0.2 * e_at(tcur / total)) * drum_level * g)
                    for b in (0.0, 1.0, 2.0, 3.0):
                        tcur = pos0 + b * beat
                        if tcur < total - 0.1 and e_at(tcur / total) > 0.45:
                            schedule(perc_kick(1.0), tcur, (0.12 + 0.2 * e_at(tcur / total)) * drum_level * (1.0 if b in (0.0, 2.0) else 0.6))
                    for b in (1.0, 3.0):
                        tcur = pos0 + b * beat
                        if tcur < total - 0.1 and e_bar > 0.5:
                            schedule(perc_snare(1.0), tcur, 0.055 * drum_level, 0.1)
                    # 16 分 hat
                    for s in range(16):
                        tcur = pos0 + s * (beat / 4.0)
                        if tcur < total - 0.05:
                            ee = e_at(tcur / total)
                            if ee > 0.45:
                                mag = 1.0 if s % 4 == 0 else (0.7 if s % 2 == 0 else 0.45)
                                schedule(perc_hat(1.0), tcur, (0.018 + 0.03 * ee) * drum_level * mag, 0.25, False)
                pos0 += per_bar
                bar_idx += 1
        elif drums == "tech":
            pos0 = 0.0
            while pos0 < total - 0.05:
                total_beats = int(round(bar / beat))
                for b in range(total_beats):
                    tcur = pos0 + b * beat
                    if tcur >= total - 0.05:
                        break
                    e = e_at(tcur / total)
                    if e < 0.25:
                        continue
                    schedule(perc_kick(1.0, 132.0, 48.0, 0.38, 15.0), tcur, (0.09 + 0.15 * e) * drum_level * (1.0 if b % 2 == 0 else 0.78))
                    if b % 2 == 1:
                        schedule(perc_hat(1.0, 0.05, True), tcur + beat * 0.5, (0.018 + 0.025 * e) * drum_level, 0.3, False)
                    if b in (1, 3):
                        schedule(perc_clap(1.0), tcur, (0.035 + 0.04 * e) * drum_level, 0.05)
                    # 16 分微 hat
                    for sub in (0.25, 0.75):
                        t16 = tcur + beat * sub
                        if t16 < total - 0.05 and e > 0.5:
                            schedule(perc_hat(1.0, 0.035), t16, 0.012 * drum_level * e, -0.3, False)
                pos0 += bar
        elif drums == "comedy":
            pos0 = 0.0
            while pos0 < total - 0.05:
                for b in range(int(round(bar / (beat / 2.0)))):
                    tcur = pos0 + b * (beat / 2.0)
                    if tcur >= total - 0.05:
                        break
                    e = e_at(tcur / total)
                    if e < 0.2:
                        continue
                    off = swing * beat * 0.25 if b % 2 == 1 else 0.0
                    if b % 4 == 2:
                        schedule(perc_woodblock(1.0, 0.1, 820.0 + 60.0 * ((b // 4) % 2)), tcur + off, (0.06 + 0.06 * e) * drum_level, -0.28, True)
                    if b % 4 == 0:
                        schedule(perc_rim(1.0), tcur, 0.035 * drum_level * (0.6 + e), 0.22, True)
                    if b % 2 == 1:
                        schedule(perc_shaker(1.0), tcur + off, 0.03 * drum_level * (0.5 + e), 0.3, True)
                pos0 += bar
        elif drums == "warm":
            pos0 = 0.0
            while pos0 < total - 0.05:
                for b in range(int(round(bar / (beat / 2.0)))):
                    tcur = pos0 + b * (beat / 2.0)
                    if tcur >= total - 0.05:
                        break
                    e = e_at(tcur / total)
                    if e < 0.15:
                        continue
                    off = swing * beat * 0.25 if b % 2 == 1 else 0.0
                    schedule(perc_shaker(1.0), tcur + off, (0.018 + 0.02 * e) * drum_level, 0.3, True)
                    if b % 8 == 0:
                        schedule(perc_kick(1.0, 110.0, 48.0, 0.3, 18.0), tcur, 0.08 * drum_level * (0.6 + e), 0.0, True)
                    if b % 8 == 4:
                        schedule(perc_rim(1.0), tcur, 0.022 * drum_level * (0.6 + e), -0.15, True)
                pos0 += bar
        elif drums == "soft":
            pos0 = 0.0
            while pos0 < total - 0.05:
                e = e_at((pos0 + bar * 0.25) / total)
                if e > 0.2:
                    schedule(perc_kick(1.0, 105.0, 45.0, 0.34, 17.0), pos0, 0.085 * drum_level * (0.5 + e), 0.0, True)
                    for b in (1.0, 2.5, 3.0):
                        tcur = pos0 + b * beat
                        if tcur < total - 0.05:
                            schedule(perc_shaker(1.0), tcur, 0.014 * drum_level * (0.4 + e_at(tcur / total)), 0.28, True)
                pos0 += bar
        elif drums == "heartbeat":
            pos0 = 0.0
            while pos0 < total - 0.05:
                for b in (0.0, 2.0):
                    tcur = pos0 + b * beat
                    if tcur < total - 0.05:
                        e = e_at(tcur / total)
                        if e > 0.05:
                            schedule(perc_heartbeat(1.0), tcur, 0.12 * (0.35 + e) , 0.0, False)
                pos0 += bar

    # 若 palette 含獨立打擊（wood_perc / shaker / woodblock），隨能量稀疏點綴
    if "wood_perc" in palette and drums == "soft":
        pos0 = 0.0
        while pos0 < total - 0.05:
            e = e_at((pos0 + 0.4) / total)
            if e > 0.25:
                add(musical, perc_woodblock(1.0, 0.12, 640.0), pos0 + beat * 1.5, 0.03 * (0.5 + e), -0.25)
                if e > 0.5:
                    add(musical, perc_woodblock(1.0, 0.12, 720.0), pos0 + beat * 2.5, 0.024 * e, 0.25)
            pos0 += bar

    # ---- 5) 能量自動化（音樂床），再套驟停 ----
    fracs = np.linspace(0, 1, n_total, dtype=np.float64)
    e_curve = np.array([e_at(f) for f in fracs[:: max(1, n_total // 800)]], dtype=np.float64)
    e_full = np.interp(fracs, np.linspace(0, 1, len(e_curve)), e_curve)
    auto = 0.55 + 0.45 * e_full
    musical *= auto[:, None]

    # 驟停（hit 前 0.3s 骤降 → hit 瞬間回彈）
    drop_mask = np.ones(n_total, dtype=np.float64)
    for hp_item in hit_points:
        if not hp_item.get("withDrop"):
            continue
        hit_s = float(hp_item.get("at", 0.6)) * total
        a = int(max(0, (hit_s - 0.30)) * SR)
        b = int(max(0, (hit_s - 0.02)) * SR)
        if b > a:
            ramp = np.linspace(1.0, 0.05, b - a) ** 1.5
            drop_mask[a:b] = np.minimum(drop_mask[a:b], ramp)
            c = int(min(n_total, (hit_s + 0.02) * SR))
            if c > b:
                drop_mask[b:c] = 0.05
    musical *= drop_mask[:, None]

    # ---- 6) FX：riser + impact + brass swell ----
    for hp_item in hit_points:
        hit_s = float(hp_item.get("at", 0.6)) * total
        strength = float(hp_item.get("strength", 0.8))
        rise_dur = min(2.0, max(0.6, hit_s * 0.35))
        if hit_s - rise_dur > 0.05:
            add_wide(fx_bus, fx_riser(rise_dur, seed + 501, strength=0.5 * strength), hit_s - rise_dur, 0.42, 0.45)
        add(fx_bus, fx_impact(seed + 801, strength=strength), hit_s, 0.85, 0.0)
        add(fx_bus, fx_impact(seed + 802, strength=strength * 0.7), hit_s + 0.012, 0.5, 0.35)

    if "brass_swell" in palette:
        for hp_item in hit_points:
            hit_s = float(hp_item.get("at", 0.6)) * total
            dur = min(1.8, hit_s)
            if dur < 0.4:
                continue
            n = int(dur * SR)
            env = (np.linspace(0, 1, n) ** 2.2) * fade_env(n, 0.05, 0.02)
            ch = next((c for c in chords if c["start"] <= hit_s - 0.1 <= c["end"] + 0.01), chords[min(len(chords) - 1, max(0, int((hit_s) / chord_len)))])
            for idx, semi in enumerate((0, 7, 12)):
                sig = saw_stack(midi_to_freq(ch["root"] - 12 + semi), n, harmonics=8, rolloff=1.3, seed=seed + 71 + idx) * env
                sig = lp(sig, 1900, 2)
                add(fx_bus, sig, hit_s - dur, 0.09 * float(hp_item.get("strength", 0.8)), (-0.3, 0.3, 0.0)[idx])

    # ---- 7) 混響 ----
    def make_ir(seconds: float, decay: float, seed_u: int) -> np.ndarray:
        n = int(seconds * SR)
        t = t_axis(n)
        r = np.random.default_rng(seed_u)
        ir = r.standard_normal(n) * np.exp(-t * decay)
        ir[: int(0.012 * SR)] *= np.linspace(0, 1, int(0.012 * SR))
        ir = lp(ir, 5200, 2)
        return ir / (np.sqrt(np.sum(ir ** 2)) + 1e-9)

    def apply_reverb(x: np.ndarray, wet: float, seed_u: int) -> np.ndarray:
        ir_l = make_ir(min(2.4, max(0.6, total * 0.5)), 3.4 + 1.4 * (1 - brightness), seed_u)
        ir_r = make_ir(min(2.4, max(0.6, total * 0.5)), 3.4 + 1.4 * (1 - brightness), seed_u + 1)
        wl = signal.fftconvolve(x[:, 0], ir_l)[: len(x)]
        wr = signal.fftconvolve(x[:, 1], ir_r)[: len(x)]
        out = x.copy()
        out[:, 0] += wl * wet
        out[:, 1] += wr * wet
        return out

    mix = apply_reverb(musical, reverb_wet, seed + 1001) + fx_bus

    # ---- 8) 母帶處理 ----
    fade_in = max(0.02, float(cfg.get("fadeIn") or 0.3))
    fade_out = max(0.2, float(cfg.get("fadeOut") or 1.2))
    nf = min(n_total, int(fade_out * SR))
    mix[: int(fade_in * SR)] *= np.linspace(0, 1, int(fade_in * SR))[:, None] ** 0.8
    mix[-nf:] *= (np.linspace(1, 0, nf) ** 1.3)[:, None]

    peak = float(np.max(np.abs(mix))) or 1.0
    mix = mix / peak
    mix = np.tanh(mix * 1.25) / np.tanh(1.25)
    target_peak = float(cfg.get("targetPeak") or 0.88)
    target_rms = 10 ** (-19.0 / 20.0)  # 每段 RMS 上限 -19 dBFS，讓 35%／65% 混音音量可預期
    peak = float(np.max(np.abs(mix))) or 1.0
    rms_now = float(np.sqrt(np.mean(mix ** 2))) or 1.0
    gain = min(target_peak / peak, target_rms / rms_now)
    mix = mix * gain

    pcm = np.clip(np.round(mix * 32767.0), -32768, 32767).astype(np.int16)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())

    rms = float(np.sqrt(np.mean(mix ** 2)))
    result = {
        "cueId": cue.get("id"),
        "segmentId": cue.get("segmentId"),
        "localFile": str(out_path),
        "durationSec": round(n_total / SR, 3),
        "sampleRate": SR,
        "channels": 2,
        "bits": 16,
        "bpm": bpm,
        "key": cue.get("key"),
        "mood": cue.get("mood"),
        "moodKey": cue.get("moodKey"),
        "dialogueLevel": cue.get("dialogueLevel"),
        "palette": palette,
        "drums": drums,
        "seed": seed,
        "peakDbfs": round(20 * math.log10(max(1e-9, float(np.max(np.abs(mix))))), 2),
        "rmsDbfs": round(20 * math.log10(max(1e-9, rms)), 2),
        "peakLinear": round(float(np.max(np.abs(mix))), 4),
        "bytes": out_path.stat().st_size,
        "sha256": hashlib.sha256(out_path.read_bytes()).hexdigest(),
        "provenance": {
            "source": "original-procedural-synthesis",
            "site": "T-009 synthBgm.py（本機原創程序合成）",
            "license": "原創自生成（Original / 可商用、可改編、免署名；不含任何第三方取樣或版權旋律）",
            "heatVerified": False,
        },
        "createdAt": datetime.now().isoformat(timespec="seconds"),
    }
    return result


def write_recommendations(plan: dict[str, Any], synth_results: dict[str, dict[str, Any]], out_path: Path, merge_path: Path | None) -> dict[str, Any]:
    segments_out: list[dict[str, Any]] = []
    existing_map: dict[str, dict[str, Any]] = {}
    if merge_path and merge_path.exists():
        try:
            old = load_json(merge_path)
            for item in old.get("segments") or []:
                key = str(item.get("segmentId") or item.get("id") or "")
                if key:
                    existing_map[key] = item
        except Exception:
            existing_map = {}
    for cue in plan.get("cues") or []:
        res = synth_results.get(cue["id"])
        if not res:
            continue
        seg_id = cue.get("segmentId") or ""
        rec = {
            "rank": 1,
            "title": f"原創合成配樂｜{cue.get('mood')}（{cue['id']}）",
            "artist": "T-009 synthBgm.py（原創程序合成）",
            "source": "original-synthesis",
            "platform": "本機合成（原創）",
            "sourceUrl": "",
            "heatEvidence": "原創自生成：非熱門曲、無第三方著作權、無需署名；已對齊本段 BPM／調性／能量曲線與卡點。",
            "heatVerified": False,
            "bpm": cue.get("bpm"),
            "instruments": cue.get("instrumentsZh"),
            "fitReason": f"{cue.get('mood')}｜{cue.get('dialogueLevel')}｜{cue.get('dynamicArcZh')}",
            "usage": f"全段（{res['durationSec']}s）；對白段自動 ducking（prepareBgmMix 預設 35% 音量）",
            "license": res["provenance"]["license"],
            "localFile": res["localFile"],
            "provenance": res["provenance"],
            "durationSec": res["durationSec"],
        }
        prev = existing_map.get(seg_id, {})
        prev_recs = [r for r in (prev.get("recommendations") or []) if isinstance(r, dict)]
        # 原創合成排 rank 1；原有推薦順延，保留其 localFile
        new_recs = [rec]
        for i, r in enumerate(prev_recs):
            if str(r.get("source") or "") == "original-synthesis":
                continue
            r2 = dict(r)
            r2["rank"] = i + 2
            new_recs.append(r2)
        segments_out.append({
            "segmentId": seg_id,
            "mood": cue.get("mood"),
            "hasDialogue": cue.get("dialogueLevel") != "D0",
            "recommendations": new_recs,
        })
    data = {
        "skill": "T-telaPipeline（T-009）",
        "generator": "synthBgm.py",
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "theme": plan.get("theme"),
        "note": "rank 1 為本機原創合成（可直接混音）；其後為合併保留的原推薦（如有）。",
        "segments": segments_out,
    }
    out_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data


def main() -> int:
    configure_utf8()
    parser = argparse.ArgumentParser(description="T-009 本機原創 BGM 程序合成（讀 bgmScorePlan.json → WAV）")
    parser.add_argument("--folder", type=Path, help="分支目錄（讀 <folder>/T-009/bgmScorePlan.json）")
    parser.add_argument("--plan", type=Path, help="bgmScorePlan.json 路徑")
    parser.add_argument("--outDir", type=Path, help="輸出目錄（預設 <plan 目錄>/bgm）")
    parser.add_argument("--cue", action="append", help="只合成指定 Cue（可重複，如 --cue CUE-01）")
    parser.add_argument("--all", action="store_true", help="合成全部 Cue（預設）")
    parser.add_argument("--writeRecommendations", action="store_true", help="輸出 bgmRecommendations.synth.json 供 prepareBgmMix.py 使用")
    parser.add_argument("--recommendationsOut", type=Path, help="推薦輸出檔（預設 <plan 目錄>/bgmRecommendations.synth.json）")
    parser.add_argument("--mergeRecommendations", type=Path, help="合併既有 bgmRecommendations.json（原創排 rank1）")
    args = parser.parse_args()

    folder = args.folder.resolve() if args.folder else None
    plan_path = args.plan.resolve() if args.plan else ((folder / "T-009" / "bgmScorePlan.json") if folder else None)
    if not plan_path or not plan_path.exists():
        raise RuntimeError("找不到 bgmScorePlan.json：請先執行 bgmCompose.py（或提供 --plan／--folder）")
    plan = load_json(plan_path)
    plan_dir = plan_path.parent
    out_dir = args.outDir.resolve() if args.outDir else plan_dir / "bgm"
    out_dir.mkdir(parents=True, exist_ok=True)
    cues = plan.get("cues") or []
    wanted = set(args.cue or [])
    synth_path = plan_dir / "bgmSynthesis.json"
    synth_doc: dict[str, Any] = {"skill": "T-telaPipeline（T-009）", "generator": "synthBgm.py", "cues": {}}
    if synth_path.exists():
        try:
            old = load_json(synth_path)
            if isinstance(old.get("cues"), dict):
                synth_doc["cues"] = old["cues"]
        except Exception:
            pass

    done: list[dict[str, Any]] = []
    for cue in cues:
        if wanted and cue["id"] not in wanted:
            continue
        out_file = out_dir / f"synth_{cue['id']}_{cue['segmentId']}.wav"
        res = synth_cue(cue, out_file)
        synth_doc["cues"][cue["id"]] = res
        done.append(res)
        print(f"[T-009] 合成 {cue['id']}（{cue['segmentId']}）{res['durationSec']}s｜{res['mood']}｜{cue['dialogueLevel']}｜{res['bpm']} BPM｜{cue['key']}｜RMS {res['rmsDbfs']} dBFS｜{out_file}")

    if not done:
        raise RuntimeError("沒有任何 Cue 被合成（檢查 --cue 與 bgmScorePlan.json）")

    synth_doc["updatedAt"] = datetime.now().isoformat(timespec="seconds")
    synth_doc["outDir"] = str(out_dir)
    synth_path.write_text(json.dumps(synth_doc, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[T-009] 合成記錄：{synth_path}")

    if args.writeRecommendations or args.mergeRecommendations:
        rec_out = args.recommendationsOut.resolve() if args.recommendationsOut else plan_dir / "bgmRecommendations.synth.json"
        data = write_recommendations(plan, synth_doc["cues"], rec_out, args.mergeRecommendations)
        print(f"[T-009] 推薦檔（原創 rank1）：{rec_out}｜段落 {len(data['segments'])}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[error] {exc}", file=sys.stderr)
        raise SystemExit(1)