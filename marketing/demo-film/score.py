#!/usr/bin/env python3
"""Score, foley and mix for the Gamblium demo film, from out/events.json. 120 BPM, D major pentatonic.
Noise is detuned and scattered; everything Gamblium does is one family of glass and wood, in key."""
import json, os, sys
import numpy as np, soundfile as sf
LIB = os.environ['LIB']; sys.path.insert(0, LIB)
from core.audio import sampler as S
from core.audio import sfx
from core.audio.sfx import SR, add, lp, hp, bp, noise, env_exp, t_
HERE = os.path.dirname(os.path.abspath(__file__)); J = json.load(open(HERE + '/out/events.json')); EV, DUR = J['ev'], J['dur']
if '--credits' in sys.argv: print(S.credits(['marimba', 'vibraphone', 'glockenspiel', 'jazz_bass', 'shaker'])); sys.exit()
S.seed(5); rng = np.random.default_rng(11)
music, foley, bed = (np.zeros((int((DUR + 1) * SR), 2), np.float32) for _ in range(3))
SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88]          # D E F# A B
def sine(f, d, tau): return (np.sin(2 * np.pi * f * t_(d)) * env_exp(d, tau)).astype(np.float32)
def fade(x, a=.01, b=.05):
    x = x.copy(); n, m = int(a * SR), int(b * SR); x[:n] *= np.linspace(0, 1, n); x[-m:] *= np.linspace(1, 0, m); return x
def kick(v=1): d = .32; tt = t_(d); return np.sin(2 * np.pi * (46 * tt + 9 * (1 - np.exp(-tt * 34)))) * np.exp(-tt * 11) * v
def tick(p=1.0): return hp(noise(.03), 3000) * env_exp(.03, .004) * .5 + np.sin(2 * np.pi * 1500 * p * t_(.03)) * env_exp(.03, .006)
def note(buf, inst, p, t, d, v, g=1, pan=0): add(buf, S.note(inst, p, d, v), t, g, pan)

# Act 1, 0-10 s: a pulse that divides as the wall grows, a fan that rises, then nothing at all.
def rise(a, b, d): return np.linspace(a, b, int(round(d * SR)))
fan = lp(sfx.brown(10), 900); fan = fan * rise(.02, .30, 10) ** 1.2; fan[-int(.004 * SR):] *= np.linspace(1, 0, int(.004 * SR)); add(bed, fan, 0, .55)
whine = np.sin(2 * np.pi * np.cumsum(rise(1700, 2500, 3)) / SR) * rise(0, .03, 3); add(bed, whine, 7, 1)
t = 0.5
while t < 9.98:
    step = 1 if t < 2.5 else .5 if t < 5 else .25 if t < 8 else .125
    add(music, kick(), t, .30 + .035 * t); t += step
for k, t in enumerate(np.arange(2.5, 9.99, .25)): note(music, 'marimba', [50, 50, 53, 50, 56, 50, 53, 57][k % 8] + (1 if t > 7 else 0), t, .3, .35 + .03 * (t - 2.5), .55, [-.4, .4][k % 2])
drone = sum(np.sin(2 * np.pi * f * t_(7.5)) * a for f, a in [(73.4, .5), (77.8, .3), (110.6, .25)]) * rise(0, 1, 7.5) ** 1.6; add(music, fade(drone, .01, .004), 2.5, .16)

# Act 2: marimba pattern, one more voice every bar; it thins to a chord for the numbers and is taken away at the end.
CH = [[50, 57, 62, 66], [47, 54, 62, 66], [43, 55, 59, 66], [45, 57, 61, 64]]   # D  Bm  Gmaj7  A
PAT = [0, 2, 3, 1, 2, 3, 0, 2]
for bar in range(6, 27):
    b0 = bar * 2.0; ch = CH[(bar - 6) % 4]; dens = 8
    if bar == 6: dens = 3
    if bar in (15, 16, 17, 18): dens = 0 if bar < 18 else 4
    if bar == 25: dens = 5
    if bar == 26: dens = 2
    if b0 < 12.2: b0 += .2
    for k in range(8):
        if k >= dens: break
        note(music, 'marimba', ch[PAT[k]] + 12, b0 + k * .25, .5, .42 + .12 * (k % 4 == 0), .62, [-.3, .2, .35, -.15][k % 4])
    if dens >= 5 or bar == 6: note(music, 'jazz_bass', ch[0] - 12, b0, 1.6, .6, .55)
    if dens == 8:
        note(music, 'jazz_bass', ch[0] - 12, b0 + 1.25, .5, .45, .42)
        if b0 >= 16:
            for k in range(4): add(music, kick(.8), b0 + k * .5, .24)
            for k in range(8): add(music, S.hit('shaker', None, .3 + .2 * (k % 2)), b0 + k * .25, .13, .25)
    if bar not in (16, 17): [note(music, 'vibraphone', p + 12, b0, 2.2, .3, .20, (i - 1.5) * .35) for i, p in enumerate(ch)]
for i, p in enumerate([62, 66, 69, 74, 81]): note(music, 'vibraphone', p, 32.0, 6, .5, .42, (i - 2) * .3)      # the number lands
for i, p in enumerate([38, 50, 57, 62, 66, 69, 74]): note(music, 'vibraphone' if p > 52 else 'marimba', p, 54, 5.5, .55, .5, (i - 3) * .2)
note(music, 'jazz_bass', 38, 54, 4, .6, .55); note(music, 'glockenspiel', 86, 54.5, 4, .3, .22); note(music, 'glockenspiel', 93, 55, 4, .22, .16)

for e in EV:
    t, k = e['t'], e['type']; pan = float(np.clip(e.get('pan', 0), -1, 1)) * .8
    if k == 'spawn': add(foley, tick(2 ** (rng.uniform(-7, 7) / 12)), t, .26, rng.uniform(-.9, .9)); add(foley, sine(rng.uniform(300, 900), .09, .02), t, .10, rng.uniform(-.9, .9))
    if k == 'use': note(foley, 'glockenspiel', SCALE[4 + e['n']], t, .6, .4, .22, -.5 + e['n'] * .2)
    if k == 'bar': add(foley, sfx.whoosh(.4), t - .1, .2)
    if k == 'tap': note(foley, 'glockenspiel', 86, t, 1.6, .55, .55); note(foley, 'vibraphone', 74, t, 1.6, .4, .3)
    if k == 'iris': add(foley, sfx.whoosh(.8), t - .1, .42)
    if k == 'logo': add(foley, sfx.thump(1, 55), t, .5); [note(foley, 'vibraphone', p, t, 3, .5, .3) for p in (62, 69, 74, 78)]
    if k == 'wall': [add(foley, tick(1 + .03 * n), t + n * .012, .07, rng.uniform(-.7, .7)) for n in range(24)]
    if k == 'frost': note(foley, 'glockenspiel', SCALE[e['i'] % 8] + 12, t, .5, .22, .15, pan); add(foley, hp(noise(.05), 5200) * env_exp(.05, .010), t, .05, pan)
    if k == 'crack':
        add(foley, tick(.7), t, .4)
        for n in range(16): add(foley, hp(noise(.07), 3500) * env_exp(.07, .008), t + .02 + rng.random() * .28, .16, rng.uniform(-.7, .7)); 
        for n in range(6): note(foley, 'glockenspiel', SCALE[6 + n % 5] + 12, t + .03 + n * .035, .7, .35, .16, rng.uniform(-.6, .6))
    if k in ('open', 'close', 'whip'): add(foley, sfx.whoosh(.45 if k != 'whip' else .5), t - .06, .26)
    if k == 'open': [note(foley, 'vibraphone', p, t + .35, 1.6, .35, .2) for p in (69, 74)]
    if k == 'sleep': note(foley, 'marimba', SCALE[max(0, 11 - e['n'] * 12 // 28)], t, .35, .3, .24, rng.uniform(-.6, .6))
    if k == 'digit': add(foley, sfx.thump(1, 60), t, .55 if e['n'] else .4); [add(foley, tick(1.2), t - 1 + (1 - (1 - n / 14) ** .5) * 1.0, .06) for n in range(14)]
    if k == 'click': add(foley, tick(.55), t, .5); add(foley, tick(.8), t + .07, .25)
    if k == 'keep': [note(foley, 'glockenspiel', p, t + n * .09, .9, .4, .26) for n, p in enumerate((81, 86))]
    if k == 'fold': add(foley, sfx.whoosh(.28), t, .14, [-.5, .5][e['n'] % 2]); note(foley, 'marimba', SCALE[8 - e['n']], t + .2, .4, .4, .3)
    if k == 'end': add(foley, sfx.thump(1, 48), t, .6)

music, foley = S.room(music, size=.4, mix=.13), S.room(foley, size=.35, mix=.12)
for b in (music, foley):                                         # digital silence from the freeze to the tap
    a, z = int(10.0 * SR), int(11.0 * SR); b[a - 96:a] *= np.linspace(1, 0, 96)[:, None]; b[a:z] = 0
n = min(len(music), len(foley), len(bed)); mix = music[:n] * .85 + foley[:n] + bed[:n]
mix = mix[:int(DUR * SR)]; mix[:int(10.5 * SR)] *= .62; mix[int(10.5 * SR):] *= 1.45;   # the noise must not drown the calm
f = int(1.2 * SR); mix[-f:] *= np.linspace(1, 0, f)[:, None] ** 1.5
pk = np.abs(mix).max(); mix = np.tanh(mix / pk * 1.25) / np.tanh(1.25) * .8
sf.write(HERE + '/out/mix.wav', mix, SR); print('mix', round(len(mix) / SR, 2), 's, peak before', round(float(pk), 2))
