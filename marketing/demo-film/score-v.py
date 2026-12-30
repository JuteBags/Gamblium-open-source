#!/usr/bin/env python3
"""Clicks and sweeps for the vertical film, from out/events-v.json, as a track of their own: out/clicks-v.wav. No music here.
All of it is noise and knocks, nothing tuned, so it cannot clash with the music laid under it. Sweeps are loudest on the cut."""
import json, os, sys
import numpy as np, soundfile as sf
LIB = os.environ['LIB']; sys.path.insert(0, LIB)
from core.audio import sfx
from core.audio.sfx import SR, add, lp, hp, bp, noise, env_exp, t_
HERE = os.path.dirname(os.path.abspath(__file__)); J = json.load(open(HERE + '/out/events-v.json')); EV, DUR = J['ev'], J['dur']
rng = np.random.default_rng(11); out = np.zeros((int((DUR + 1) * SR), 2), np.float32)
G = 10 ** (-float(os.environ.get('CLICK_DB', 12)) / 20)               # how much quieter than in version 2 of the wide film
def tick(p=1.0): return hp(noise(.03), 3000) * env_exp(.03, .004) * .5 + np.sin(2 * np.pi * 1500 * p * t_(.03)) * env_exp(.03, .006)
def knock(f, tau=.03): return (np.sin(2 * np.pi * f * t_(.16)) * env_exp(.16, tau)).astype(np.float32)
def frost(): return bp(noise(.09), 4200, 9500) * env_exp(.09, .014)
def sweep(t, d=.3, g=.24): add(out, sfx.whoosh(d), t - d * .5, g)      # its loudest point is its middle
SWEEP = {'question': .3, 'test': .3}                                   # the drop needs none: the music's own rise leads into it
swept = []
for e in EV:
    t, k, n = e['t'], e['type'], e.get('n', 0)
    if k == 'shot' and e['k'] in SWEEP: sweep(t, SWEEP[e['k']]); swept.append(round(t, 3))
    if k == 'freeze':
        for q in range(8 if n == 9 else 5): add(out, frost(), t + q * .02, .08 * (1.5 if n == 9 else 1), rng.uniform(-.6, .6))
    if k == 'sleep': add(out, lp(tick(.5), 2600), t, .5 * G * 1.4, rng.uniform(-.4, .4))
    if k == 'land': [add(out, tick(.9 + .02 * q), t + q * .008, .32 * G, rng.uniform(-.6, .6)) for q in range(15)]; add(out, knock(120), t, .8 * G)
    if k == 'light': [add(out, lp(tick(1.1), 5000), t + q * .018, .6 * G, -.5 + q * .2) for q in range(6)]
    if k in ('step', 'mark'): add(out, lp(tick(.8), 4000), t, .7 * G); add(out, knock(180), t, .5 * G)
    if k == 'tighten': add(out, knock(95, .02), t, .9 * G); add(out, lp(tick(.6), 3000), t, .5 * G)
out = out[:int(DUR * SR)]; sf.write(HERE + '/out/clicks-v.wav', out, SR)
print('clicks v', round(len(out) / SR, 3), 's, peak', round(20 * np.log10(np.abs(out).max()), 1), 'dBFS, sweeps on', *swept)
