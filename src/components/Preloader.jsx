'use client';
import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { useShop } from '@/lib/store';
import Logo from './Logo';

// Syaahi ki boond → sole → logo. Joota taiyaar hote hi logo ek kadam leta hai, palti khata hai aur menu mein utarta hai.
export default function Preloader() {
  const ready = useShop((s) => s.ready), box = useRef(), shoe = useRef(), drop = useRef(), intro = useRef(), [gone, setGone] = useState(false);
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, seen = sessionStorage.getItem('dc-seen'), svg = shoe.current.firstChild, [top, sole] = [svg.children[1], svg.children[2]], tl = (intro.current = gsap.timeline());
    document.documentElement.classList.add('locked');
    if (calm || seen) { gsap.set(drop.current, { opacity: 0 }); return () => tl.kill(); }
    gsap.set(top, { clipPath: 'inset(100% 0 0 0)' }); gsap.set(sole, { scaleX: 0, transformOrigin: '50% 100%' });
    tl.fromTo(drop.current, { y: '-60vh', scaleY: 1.5 }, { y: 0, duration: 0.5, ease: 'power2.in' }).to(drop.current, { scaleX: 5, scaleY: 0.1, opacity: 0, duration: 0.2 }).to(sole, { scaleX: 1, duration: 0.5, ease: 'back.out(1.6)' }, '<').to(top, { clipPath: 'inset(0% 0 0 0)', duration: 0.95, ease: 'power2.inOut' });
    return () => tl.kill();
  }, []);
  useEffect(() => {
    if (!ready) return; const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; let stop = false, tl;
    const end = () => { document.documentElement.classList.remove('locked'); sessionStorage.setItem('dc-seen', '1'); useShop.setState({ landed: true }); setGone(true); };
    if (calm) { tl = gsap.to(box.current, { opacity: 0, duration: 0.3, onComplete: end }); return () => tl.kill(); }
    // load hona aur smooth hona alag baat hai: pehle kuch tez frame lagataar aane do
    let quick = 0, tries = 0, last = performance.now(); const wait = (t) => { if (stop) return; quick = t - last < 34 ? quick + 1 : 0; last = t; if ((quick < 4 && tries++ < 60) || intro.current.isActive()) return requestAnimationFrame(wait); leave(); }; requestAnimationFrame(wait);
    const leave = () => {
      const a = shoe.current.getBoundingClientRect(), b = document.querySelector('[data-logo] svg').getBoundingClientRect(), k = b.width / a.width, x = b.left + b.width / 2 - a.left - a.width / 2, y = b.top + b.height / 2 - a.top - a.height / 2, el = shoe.current;
      tl = gsap.timeline({ onComplete: end }); tl.to(el, { rotation: 13, transformOrigin: '78% 95%', duration: 0.22, ease: 'power2.out' }).to(el, { x: 46, rotation: -9, y: -20, duration: 0.24 }).to(el, { rotation: 0, y: 0, duration: 0.16, ease: 'power2.in' }).set(el, { transformOrigin: '50% 50%' }).to(el, { scaleY: 0.86, y: 10, duration: 0.13 })
        .to(el, { x, duration: 0.95, ease: 'power1.inOut' }, 'go').to(el, { y, duration: 0.95, ease: 'back.in(-1.1)' }, 'go').to(el, { rotation: -360, duration: 0.95, ease: 'power1.inOut' }, 'go').to(el, { scaleX: k, scaleY: k, color: '#fff0da', duration: 0.95, ease: 'power2.inOut' }, 'go').to(box.current.firstChild, { yPercent: 101, duration: 0.8, ease: 'power3.inOut' }, 'go+=0.08');
    };
    return () => { stop = true; tl?.kill(); };
  }, [ready]);
  if (gone) return null;
  return <div className="pre" ref={box} role="status" aria-label="Loading"><div className="paper" /><i ref={drop} /><div className="stepper" ref={shoe}><Logo id="prelogo" /></div></div>;
}
