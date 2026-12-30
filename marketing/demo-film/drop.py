#!/usr/bin/env python3
"""A drop made by ourselves: 4 bars of quiet build, then a hard drum-and-bass drop. Everything is synthesised, so it is free to use anywhere.
LIB=<library> python drop.py [bars of drop] -> out/drop.wav. The tempo is set in one place."""
import os, sys
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, sawtooth
sys.path.insert(0, os.environ['LIB'])
from core.audio.sfx import SR, add, lp, hp, bp, noise, limit, compress
HERE = os.path.dirname(os.path.abspath(__file__))
BPM = 174; BUILD = 4; DROP = int(sys.argv[1]) if len(sys.argv) > 1 else 4
BAR = 240 / BPM; S16 = BAR / 16; T0 = BUILD * BAR; DUR = (BUILD + DROP) * BAR + .8
n = int(DUR * SR) + SR; T = np.arange(n) / SR; drums, bass, air = (np.zeros((n, 2), np.float32) for _ in range(3)); duck = np.ones(n)
tt = lambda d: np.arange(int(d * SR)) / SR
def sat(x, g): return np.tanh(x * g) / np.tanh(g)
def kick():
    t = tt(.26); f = 47 + 150 * np.exp(-t * 42); return sat(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 13), 2.6) + hp(noise(.26), 3000)[:len(t)] * np.exp(-t * 400) * .5
def snare():
    t = tt(.24); body = np.sin(2 * np.pi * np.cumsum(185 + 90 * np.exp(-t * 60)) / SR) * np.exp(-t * 21); return sat(body * .95 + bp(noise(.24), 900, 9500)[:len(t)] * np.exp(-t * 17) * .55, 2.2)
def hat(d=.045): t = tt(d); return hp(noise(d), 8000)[:len(t)] * np.exp(-t / (d * .3)) * .35
K, SN = kick(), snare()
def pump(t, depth, d=.13):                                           # the bass makes room for each drum
    a = int(t * SR); m = int(d * SR); m = min(m, n - a); duck[a:a + m] = np.minimum(duck[a:a + m], 1 - depth * (1 - np.linspace(0, 1, m) ** 1.6))

# Build: one held chord opening up, a pulse underneath, a snare roll that doubles, noise that rises; then a beat of nothing.
stop = T0 - 4 * S16; m = int(stop * SR); x = np.linspace(0, 1, m); tb = T[:m]
for f, pan in [(87.31, 0), (130.81, -.5), (174.61, .5), (207.65, -.7), (261.63, .7)]:
    v = sum(sawtooth(2 * np.pi * f * c * tb) for c in (.996, 1, 1.004)) / 3; low, open_ = lp(v, 260), lp(v, 2600); add(air, ((low * (1 - x) + open_ * x ** 1.6) * (.25 + .75 * x) * .07).astype(np.float32), 0, 1, pan)
rise = bp(noise(stop), 500, 9000)[:m]; add(air, rise * x ** 3 * .22, 0)
sweep = np.sin(2 * np.pi * np.cumsum(180 * 2 ** (x * 3.2)) / SR) * x ** 3 * .09; add(air, sweep, 0)
for b in range(BUILD): add(drums, lp(K, 220), b * BAR, .5)
roll = [2 * BAR + k * 4 * S16 for k in range(4)] + [3 * BAR + k * 2 * S16 for k in range(4)] + [3 * BAR + 8 * S16 + k * S16 for k in range(4)]
for t in roll: add(drums, SN, t, .12 + .4 * (t / stop) ** 3)

# Drop: a two-step beat, a deep sub, and a growling mid bass that answers it.
boom = tt(1.6); add(drums, np.sin(2 * np.pi * np.cumsum(38 + 60 * np.exp(-boom * 7)) / SR) * np.exp(-boom * 2.6), T0, .5); add(drums, hp(noise(1.8), 4500) * np.exp(-tt(1.8) * 2.6)[:int(1.8 * SR)] * .35, T0, .8)
ROOT = [43.65, 43.65, 51.91, 38.89]                                  # F F Ab Eb
RIFF = [(0, 3, 1), (3, 2, 1), (6, 3, 1), (10, 2, 1.5), (13, 3, 1)]   # step, length, pitch
for b in range(DROP):
    t0 = T0 + b * BAR; f0 = ROOT[b % 4]
    for k in ((0, 10) if b % 4 != 3 else (0, 6, 10)): add(drums, K, t0 + k * S16, .9); pump(t0 + k * S16, .85)
    for k in (4, 12): add(drums, SN, t0 + k * S16, 1.15); pump(t0 + k * S16, .6)
    for k in (7, 9, 15): add(drums, SN, t0 + k * S16, .10)
    for k in range(0, 16, 2): add(drums, hat(.09 if k % 4 == 2 else .04), t0 + k * S16, 1.5 if k % 4 == 2 else .9, .25)
    if b % 4 == 3: [add(drums, SN, t0 + k * S16, .3 + .1 * (k - 13)) for k in (13, 14, 15)]
    for s, l, p in RIFF:
        d = l * S16 * .96; t = tt(d); e = np.minimum(1, np.minimum(t / .004, (d - t) / .012)); f = f0 * p
        add(bass, sat(np.sin(2 * np.pi * f * t), 1.6) * e, t0 + s * S16, .36)
        w = 1200 + 900 * np.sin(2 * np.pi * t / (S16 * (2 if s % 2 else 4))); 
        for pan, c in ((-.8, .993), (.8, 1.007), (0, 1.0)):
            v = sawtooth(2 * np.pi * f * 2 * c * t) + sawtooth(2 * np.pi * f * 2 * (2 - c) * t + 1); a, z = lp(v, 500), lp(v, 2600); mixv = a + (z - a) * np.clip(w / 2100, 0, 1); add(bass, hp(sat(mixv, 3.5), 110) * e, t0 + s * S16, .3, pan)
bass *= duck[:, None]
mix = np.stack([compress(drums[:, c], .5, 2.5) for c in (0, 1)], 1) * .95 + bass + air * 1.0; mix = mix[:int(DUR * SR)]; f = int(.6 * SR); mix[-f:] *= np.linspace(1, 0, f)[:, None]
mix = np.stack([lp(hp(mix[:, c], 28), 15000) for c in (0, 1)], 1); mix = np.stack([limit(np.tanh(mix[:, c] * 1.1), .8) for c in (0, 1)], 1)
sf.write(HERE + '/out/drop.wav', mix.astype(np.float32), SR); print(round(len(mix) / SR, 2), 's; the drop is at', round(T0, 2))
