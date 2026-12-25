'use client';
import { useEffect, useRef, useState } from 'react';
import SHOES, { FILTERS, LAYERS, PORTRAITS, SIZES, rupees } from '@/lib/shoes';
import STORIES from '@/lib/stories';
import { useShop } from '@/lib/store';
import Nav, { Bird } from './Nav';
import Bag from './Bag';
import Preloader from './Preloader';

const Sizes = ({ onPick }) => { const size = useShop((s) => s.size); return <div className="sizes" role="group" aria-label="Size">{SIZES.map((n) => <button key={n} aria-pressed={n === size} className={n === size ? 'on' : ''} onClick={() => onPick(n)}>{n}</button>)}</div>; };
const AddButton = ({ label = 'Add to bag' }) => { const { size, pack, packing } = useShop(); return <button className="slab" onClick={() => pack()}><span>{packing ? 'Packing…' : label}</span><i /><small>Size<b>{size}</b></small></button>; };
// Ek screen = lamba section + chipka hua stage. `hold` jitna zyada, utni der screen ruki rehti hai.
const Screen = ({ id, hold = 0, label, children }) => <section id={id} aria-label={label ?? id} style={{ height: `${(1 + hold) * 100}lvh` }}><div className="stage" data-stage><div className="ui">{children}</div></div></section>;

function Dial({ engine }) { // tuning dial, Line ki rail ko ghumata hai
  const box = useRef(), ticks = useRef(), shoe = useShop((s) => s.shoe), choose = useShop((s) => s.choose), n = SHOES.length;
  useEffect(() => { let e, id; const bind = () => { e = engine.current; if (!e) { id = setTimeout(bind, 200); return; } e.dial = (p) => { if (ticks.current) ticks.current.style.transform = `translateX(${-(((p % n) + n) % n) * 100}px)`; }; }; bind(); return () => { clearTimeout(id); if (e) e.dial = null; }; }, [engine, n]);
  const drag = useRef(null);
  return <div className="dial" ref={box} data-ui role="slider" tabIndex={0} aria-label="Tune to a shoe" aria-valuemin={1} aria-valuemax={n} aria-valuenow={shoe + 1} aria-valuetext={SHOES[shoe].name}
    onKeyDown={(e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.stopPropagation(); e.preventDefault(); choose(shoe + d, d); } }}
    onPointerDown={(e) => { drag.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (drag.current !== null) { engine.current?.rooms[2]?.dial((drag.current - e.clientX) / 100); drag.current = e.clientX; } }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
    <div ref={ticks}>{Array.from({ length: (n + 8) * 10 }, (_, k) => { const i = k - 40; return <i key={k} className={i % 10 ? '' : 'big'} style={{ left: i * 10, ...(i % 10 === 0 && { background: SHOES[(((i / 10) % n) + n) % n].plate }) }} />; })}</div><b /></div>;
}

export default function Shop() {
  const canvas = useRef(), engine = useRef(null), s = useShop(), shoe = SHOES[s.shoe], [fail, setFail] = useState(false), [mail, setMail] = useState(false);
  useEffect(() => {
    let e, dead = false; history.scrollRestoration = 'manual'; window.scrollTo(0, 0);
    import('@/engine').then(async ({ Engine }) => { await document.fonts.ready; await Promise.all(['Anton', '"Special Gothic Condensed One"', '"Special Gothic Expanded One"'].map((f) => document.fonts.load(`40px ${f}`))); if (dead) return; e = engine.current = new Engine(canvas.current); await e.start(); })
      .catch((err) => { console.error(err); if (!dead) { setFail(true); useShop.setState({ ready: true }); } });
    return () => { dead = true; e?.destroy(); engine.current = null; };
  }, []);
  const go = (i, hold) => (engine.current?.w ? engine.current.goTo(i, hold) : document.querySelectorAll('section')[i].scrollIntoView());
  const portrait = s.portrait === null ? null : PORTRAITS[s.portrait], picked = s.picked === null ? null : SHOES[s.picked], story = STORIES[s.story];
  return (<>
    <canvas ref={canvas} className="world" aria-hidden />
    <Nav go={go} /><Bag /><Preloader />
    {fail && <p className="fail" role="alert">3D is not available in this browser. Turn on hardware acceleration (WebGL) and reload the page.</p>}
    <main className={s.packing ? 'is-packing' : ''}>
      <Screen id="pick">
        <div className="hero" key={shoe.id} style={{ '--title': shoe.title }}><p className="kicker">{shoe.name}</p><h1>{shoe.head.map((l) => <span key={l}><em>{l}</em></span>)}</h1></div>
        <div className="buy"><button style={{ background: shoe.sun }} onClick={() => go(1)}>Shop {shoe.name}</button><strong>{rupees(shoe.price)}</strong></div>
        <div className="dots"><button aria-label="Previous shoe" onClick={() => s.choose(s.shoe - 1, -1)}>←</button>{SHOES.map((x, i) => <button key={x.id} className={'dot' + (i === s.shoe ? ' on' : '')} aria-label={x.name} aria-current={i === s.shoe || undefined} style={{ '--c': x.sun }} onClick={() => s.choose(i)} />)}<button aria-label="Next shoe" onClick={() => s.choose(s.shoe + 1, 1)}>→</button></div>
      </Screen>
      <Screen id="look" hold={2.6}>
        <div className="about"><h2>{shoe.name}</h2><p>{shoe.line}</p></div>
        <div className="order"><strong className="price">{rupees(shoe.price)}</strong><Sizes onPick={(size) => s.set({ size })} /><AddButton /></div>
        <div className={'layers' + (s.shut ? ' shut' : '')}>{LAYERS.map((l, i) => <button key={l.name} data-layer className={`layer ${l.side} l${i}` + (s.layer < 0 || s.layer === i ? ' on' : '')} onClick={() => { s.set({ shut: false }); go(1, (i + 0.6) / 5.4); }}><h3>{l.name}</h3><p>{l.text[0]}<br />{l.text[1]}</p></button>)}</div>
        <div className="tabs">{LAYERS.map((l, i) => <button key={l.name} data-layer-tab className={s.layer === i ? 'on' : ''} onClick={() => { s.set({ shut: false }); go(1, (i + 0.6) / 5.4); }}>{l.name}</button>)}<p>{s.layer >= 0 ? LAYERS[s.layer].text.join(' ') : 'Scroll to look inside.'}</p></div>
        <svg id="look-arrows" aria-hidden>{LAYERS.map((l) => <path key={l.name} markerEnd="url(#tip)" />)}<marker id="tip" viewBox="0 0 12 12" refX="8" refY="6" markerWidth="13" markerHeight="13" orient="auto"><path d="M0 0 L12 6 L0 12 L3 6Z" /></marker></svg>
        <span id="look-bird" aria-hidden><Bird /></span>
        <div className="corner"><button className="pill" onClick={() => s.set({ shut: !s.shut })}>{s.shut ? 'Open it up' : 'Snap it shut'}</button></div>
      </Screen>
      <Screen id="line">
        <h2 className="sr">All shoes: {shoe.name}</h2>
        <div className="box-up"><strong className="price">{rupees(shoe.price)}</strong><p>Tap your size and we&apos;ll box it up.</p><Sizes onPick={(n) => s.pack(n)} /></div>
        <div className="tune"><p>{shoe.line}</p><Dial engine={engine} /></div>
      </Screen>
      <Screen id="walk" hold={2.6}><h2 className="sr">Walk it off</h2><p className="note">Nobody in them yet.<br />Keep scrolling and they keep walking.</p><div className="corner"><button className="pill" onClick={() => go(2)}>Pick another pair</button></div></Screen>
      <Screen id="ball">
        <h2 className="sr">The whole shop</h2>
        {picked && <div className="picked"><h3>{picked.name}</h3><p>{picked.line}</p><strong className="price">{rupees(picked.price)}</strong><Sizes onPick={(size) => s.set({ size })} /></div>}
        <div className="bar" data-ui>{picked ? <><button onClick={() => s.set({ picked: null })}>← Step back</button><button className="solid" onClick={() => s.pack(s.size, s.picked)}>{s.packing ? 'Packing…' : `Buy now, size ${s.size}`}</button></> : <>
          <button className="plus" aria-label={s.near ? 'Step back' : 'Step closer'} onClick={() => s.set({ near: !s.near })}>{s.near ? '−' : '+'}</button>{Object.entries(FILTERS).map(([k, f]) => <button key={k} aria-pressed={s.filter === k} className={s.filter === k ? 'on' : ''} onClick={() => s.set({ filter: k })}>{f.label}</button>)}</>}</div>
      </Screen>
      <Screen id="portraits">
        {!portrait ? <div className="about"><h2>Family<br />portraits</h2><p>Every shoe has a relative.<br />Tap a frame and step in.</p></div>
          : <div className="inside"><h2>{portrait.bird}</h2><p>{portrait.fact}</p><div><button className="pill solid" onClick={() => go(1)}>Shop {SHOES[s.shoe].name}</button><button className="pill" onClick={() => s.set({ portrait: null })}>Back to the wall</button></div></div>}
        {!portrait && <div className="frames sr">{PORTRAITS.map((p, i) => <button key={p.shoe} onClick={() => s.set({ portrait: i, shoe: SHOES.findIndex((x) => x.id === p.shoe) })}>Step into the {p.bird} portrait</button>)}</div>}
      </Screen>
      <Screen id="stories" hold={4}>
        <div className={'about' + (s.back ? ' hide' : '')}><h2>Kept in<br />a shoebox</h2></div><p className={'hint' + (s.back ? ' hide' : '')}>Scroll through the photos. Each one has a story on the back.</p>
        <article id="story-card" style={{ background: story.paper }} hidden={!s.back} inert={s.back !== true}><h3>{story.title}</h3><div>{story.text.map((t) => <p key={t}>{t}</p>)}</div></article>
        {!s.back ? <><div className="arrows"><button className="round" aria-label="Previous photo" onClick={() => go(6, (Math.max(0, s.story - 1) + 0.5) / 6)}>←</button><button className="round" aria-label="Next photo" onClick={() => go(6, (Math.min(5, s.story + 1) + 0.5) / 6)}>→</button></div><div className="corner"><button className="pill solid" onClick={() => s.set({ back: true })}>Read the back</button></div></>
          : <div className="corner"><button className="pill" onClick={() => s.set({ back: s.back === true ? 'photo' : true })}>{s.back === true ? 'See the photo' : 'Read the back'}</button><button className="pill solid" onClick={() => s.set({ back: false })}>Put it back</button></div>}
      </Screen>
      <Screen id="nest">
        <div className="post"><h2>New birds, by post</h2>{mail ? <p role="status">Thanks! This is a demo, so your email was not saved.</p> : <form onSubmit={(e) => { e.preventDefault(); setMail(true); }}><input type="email" required placeholder="you@email.com" aria-label="Email" /><button className="pill solid">Sign up</button></form>}</div>
        <div className="links"><div><b>Shop</b><button onClick={() => go(0)}>Pick</button><button onClick={() => go(2)}>The line</button><button onClick={() => go(4)}>Everything</button></div><div><b>Read</b><button onClick={() => go(5)}>Portraits</button><button onClick={() => go(6)}>Stories</button></div></div>
        <p className="credit">Grab a shoe. Throw it. · Shoe scans: <a href="https://app.gazebosim.org/GoogleResearch/fuel/collections/Scanned%20Objects%20by%20Google%20Research">Google Scanned Objects</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, modified. Demo shop, nothing is sold.</p>
        <div className="corner"><button className="pill" onClick={() => engine.current?.rooms[7]?.another()}>Drop another</button><button className="pill" onClick={() => go(0)}>Back to the top</button></div>
      </Screen>
    </main>
  </>);
}
