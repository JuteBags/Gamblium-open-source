(() => {
  const PAIRS = __PAIRS__;
  const d = [...document.querySelectorAll('iframe')].map((f) => f.contentDocument).find((x) => x && x.querySelector('.bar')) || document;
  const conv = (s) => {
    let m, a = 1, v;
    if ((m = s.match(/^rgba?\(([^)]+)\)/))) { const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); v = p.slice(0, 3); if (p.length > 3) a = p[3]; }
    else if ((m = s.match(/^color\(srgb ([^)]+)\)/))) { const p = m[1].split(/[ \/]+/).filter(Boolean).map(Number); v = p.slice(0, 3).map((x) => x * 255); if (p.length > 3) a = p[3]; }
    else if ((m = s.match(/^oklab\(([^)]+)\)/))) {
      const p = m[1].split(/[ \/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? Number(x.slice(0, -1)) / 100 : Number(x)));
      const [L, A, B] = p; if (p.length > 3) a = p[3];
      const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, mm = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, ss = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
      v = [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * ss, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * ss, -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * ss]
        .map((x) => { x = Math.min(1, Math.max(0, x)); return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055); });
    } else throw new Error('colour? ' + s);
    return { v, a };
  };
  const raw = (name) => { const e = d.createElement('i'); e.style.color = 'var(' + name + ')'; d.body.append(e); const s = getComputedStyle(e).color; e.remove(); return conv(s); };
  const ground = raw('--bg').v;
  const rgb = (name) => { const { v, a } = raw(name); return v.map((x, i) => x * a + ground[i] * (1 - a)); };
  const L = (p) => { const [r, g, b] = p.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((m, n) => n - m); return ((x + 0.05) / (y + 0.05)).toFixed(2); };
  return JSON.stringify(PAIRS.map(([f, b]) => f + '/' + b + ' ' + ratio(rgb(f), rgb(b))));
})()
