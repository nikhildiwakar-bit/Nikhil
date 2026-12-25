'use client';
import { useEffect, useRef, useState } from 'react';
import SHOES, { rupees } from '@/lib/shoes';
import { bagTotal, useShop } from '@/lib/store';

function Rolling({ value }) {
  const [v, setV] = useState(value), now = useRef(value);
  useEffect(() => { const a = now.current, t0 = performance.now(); let f; const go = (t) => { const k = Math.min(1, (t - t0) / 500); now.current = a + (value - a) * (1 - (1 - k) ** 3); setV(Math.round(now.current)); if (k < 1) f = requestAnimationFrame(go); }; f = requestAnimationFrame(go); return () => cancelAnimationFrame(f); }, [value]);
  return <>{rupees(v)}</>;
}
export default function Bag() {
  const { bag, bagOpen, add, set } = useShop(), total = useShop(bagTotal), [done, setDone] = useState(false), first = useRef(), box = useRef();
  useEffect(() => { if (!bagOpen) { setDone(false); return; } const was = document.activeElement; first.current?.focus(); const k = (e) => { if (e.key === 'Escape') set({ bagOpen: false }); if (e.key === 'Tab') { const f = [...box.current.querySelectorAll('button')], a = f[0], z = f.at(-1); if (e.shiftKey && document.activeElement === a) { z.focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === z) { a.focus(); e.preventDefault(); } } }; addEventListener('keydown', k); return () => { removeEventListener('keydown', k); was?.focus?.(); }; }, [bagOpen, set]);
  return (
    <div className={'bagwrap' + (bagOpen ? ' open' : '')} inert={!bagOpen}>
      <div className="shade" onClick={() => set({ bagOpen: false })} />
      <aside ref={box} role="dialog" aria-modal="true" aria-label="Your bag" data-lenis-prevent>
        <button ref={first} className="round close" onClick={() => set({ bagOpen: false })} aria-label="Close the bag">✕</button>
        <h2>{done ? 'Off they go' : bag.length ? 'Your bag' : 'Nothing in here yet'}</h2>
        {done ? <p>This is a demo shop, so nothing was charged and nothing will ship.</p> : <>
          <ul>{bag.map((b) => { const s = SHOES[b.shoe]; return (
            <li key={b.shoe + '-' + b.size}><span className="chip" style={{ background: s.plate }}>{s.name[0]}</span><div><strong>{s.name}</strong><small>Size {b.size} · {rupees(s.price)}</small></div>
              <div className="count"><button onClick={() => add(b.shoe, b.size, -1)} aria-label={`One ${s.name} less`}>−</button><b>{b.n}</b><button onClick={() => add(b.shoe, b.size, 1)} aria-label={`One ${s.name} more`}>+</button></div></li>); })}</ul>
          {bag.length ? <footer><div><span>Total</span><strong><Rolling value={total} /></strong></div><button className="slab" onClick={() => { setDone(true); set({ bag: [] }); }}>Check out</button></footer> : <p>Pick a size on any screen and we&apos;ll box a pair up.</p>}</>}
      </aside>
    </div>
  );
}
