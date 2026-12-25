'use client';
import { useEffect, useRef, useState } from 'react';
import { bagCount, useShop } from '@/lib/store';
import { SCREENS } from '@/lib/shoes';
import Logo from './Logo';

export const Bird = (p) => (<svg viewBox="0 0 50 42" {...p}><path d="M1 27 L15 22 C15 10 24 2 34 3 C41 3 44 7 45 11 L50 14 L44 16 C44 27 35 33 25 32 L22 32 L12 29 Z" fill="currentColor" /><path d="M16 23 C22 17 31 19 33 24 C28 30 20 29 16 23Z" fill="#fff" opacity=".3" /><circle cx="37" cy="10" r="1.9" fill="#fff" /><path d="M25 31v10M30 31v10" stroke="currentColor" strokeWidth="1.8" /></svg>);

const N = 26;
// Menu ek taar hai: har bindu apne padosiyon se bandha hai. Chidiya aur bag ka vazan use jhukata hai.
export default function Nav({ go }) {
  const screen = useShop((s) => s.screen), count = useShop(bagCount), set = useShop((s) => s.set), [menu, setMenu] = useState(false);
  const bar = useRef(), path = useRef(), words = useRef([]), bird = useRef(), bag = useRef(), wake = useRef(() => {}), at = useRef(0), dark = screen === 0;
  useEffect(() => {
    const y = new Float32Array(N), v = new Float32Array(N), slow = matchMedia('(prefers-reduced-motion: reduce)').matches; let raf = 0, last = 0, W = 1, x0 = 0, X = [], bagX = 0, bx = 0, from = 0, hop = 1, spot = -1;
    const size = () => { const r = bar.current.getBoundingClientRect(); x0 = r.left; W = r.width; X = words.current.map((w) => (w && w.offsetParent ? (w.offsetLeft + w.offsetWidth / 2) / W : 0)); bagX = (bag.current.offsetLeft + bag.current.offsetWidth / 2) / W; if (!X[1]) X = SCREENS.map((_, i) => 0.08 + (i / 7) * 0.62); if (spot >= 0) bx = from = X[spot]; run(); };
    const yAt = (t) => { const k = Math.min(N - 1.001, Math.max(0, t * (N - 1))), i = Math.floor(k); return y[i] + (y[i + 1] - y[i]) * (k - i); };
    const step = (now) => {
      const dt = Math.min(0.033, (now - last) / 1000 || 0.016); last = now; let busy = hop < 1 ? 1 : 0;
      if (at.current !== spot) { from = bx; spot = at.current; hop = slow ? 0.99 : 0; busy = 1; }
      if (hop < 1) { const was = hop; hop = Math.min(1, hop + dt * 2); bx = from + (X[spot] - from) * hop; if (was < 1 && hop >= 1) { const k = Math.round(bx * (N - 1)); v[k] += 150; } }
      for (let s = 0; s < 3; s++) { const h = dt / 3; for (let i = 1; i < N - 1; i++) { const t = i / (N - 1), load = (hop >= 1 ? 900 * Math.exp(-Math.pow((t - bx) * 22, 2)) : 0) + 1100 * Math.exp(-Math.pow((t - bagX) * 22, 2)); v[i] += ((y[i - 1] + y[i + 1] - 2 * y[i]) * 2600 - y[i] * 26 + load - v[i] * 5) * h; } for (let i = 1; i < N - 1; i++) { y[i] += v[i] * h; busy = Math.max(busy, Math.abs(v[i]) / 3); } }
      let d = `M0 ${y[0] + 24}`; for (let i = 1; i < N; i++) { const a = ((i - 0.5) / (N - 1)) * W, b = (i / (N - 1)) * W; d += ` Q${((i - 1) / (N - 1)) * W + (W / (N - 1)) * 0.5} ${(y[i - 1] + y[i]) / 2 + 24} ${b} ${y[i] + 24}`; void a; } path.current.setAttribute('d', d);
      words.current.forEach((w, i) => { if (w) w.style.transform = `translateY(${yAt(X[i])}px) rotate(${(yAt(X[i] + 0.02) - yAt(X[i] - 0.02)) * 0.4}deg)`; });
      bag.current.style.transform = `translateY(${yAt(bagX)}px) rotate(${v[Math.round(bagX * (N - 1))] * -0.05}deg)`;
      bird.current.style.transform = `translate(${bx * W}px, ${(hop < 1 ? 0 : yAt(bx)) - Math.sin(hop * Math.PI) * 20}px) scaleX(${X[spot] >= from ? 1 : -1})`;
      raf = busy > 0.25 ? requestAnimationFrame(step) : 0;
    };
    const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } }; wake.current = run;
    const brush = (e) => { if (e.clientY > 44 || e.clientY < 8 || slow) return; const i = Math.round(((e.clientX - x0) / W) * (N - 1)); if (i > 0 && i < N - 1) { v[i] += Math.max(-60, Math.min(60, e.movementY * 14)); run(); } };
    size(); document.fonts?.ready.then(size); addEventListener('resize', size); addEventListener('pointermove', brush); return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); removeEventListener('pointermove', brush); };
  }, []);
  useEffect(() => { at.current = screen; wake.current(); }, [screen, count]);
  const jump = (i) => { setMenu(false); go(i); };
  return (
    <header className={'nav' + (dark ? ' dark' : '') + (menu ? ' open' : '')}>
      <button className="logo" data-logo onClick={() => jump(0)} aria-label="D Company, back to the start"><Logo /></button>
      <nav className="wire" ref={bar} aria-label="Screens">
        <svg className="string"><path ref={path} /></svg>
        <span className="bird" ref={bird} aria-hidden><Bird /></span>
        {SCREENS.map((s, i) => <button key={s} ref={(e) => { words.current[i] = e; }} className={'word' + (i === screen ? ' on' : '')} aria-current={i === screen || undefined} onClick={() => jump(i)}>{s}</button>)}
        <button className="bag" data-bag ref={bag} onClick={() => set({ bagOpen: true })} aria-label={`Open the bag, ${count} pairs`}><svg viewBox="0 0 44 54"><path d="M12 20 V12 a10 10 0 0 1 20 0 V20" fill="none" stroke="currentColor" strokeWidth="3.4" /><path d="M0 18 H44 L41 54 H3 Z" fill="currentColor" /></svg><b>{count}</b></button>
      </nav>
      <button className="burger" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Menu"><i /><i /></button>
      {menu && <div className="sheet">{SCREENS.map((s, i) => <button key={s} onClick={() => jump(i)} className={i === screen ? 'on' : ''}>{s}</button>)}</div>}
    </header>
  );
}
