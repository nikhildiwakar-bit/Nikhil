import { create } from 'zustand';
import SHOES from './shoes';

// Ek chhota store: HTML (React) aur 3D engine dono isi se baat karte hain.
export const useShop = create((set, get) => ({
  shoe: 4, dir: 1, size: 8, screen: 0, ready: false, landed: false,
  bag: [], bagOpen: false, packing: null, layer: -1, shut: false,
  near: false, filter: 'everything', picked: null,
  portrait: null, story: 0, back: false,
  set: (v) => set(v),
  choose: (i, dir) => {
    const n = SHOES.length, to = ((i % n) + n) % n;
    if (to !== get().shoe) set({ shoe: to, dir: dir ?? Math.sign(i - get().shoe) });
  },
  // Joota pack karo. Agar pehle se pack ho raha hai to bas jaldi karo.
  pack: (size = get().size, shoe = get().shoe) => {
    if (get().packing) return set((s) => ({ packing: { ...s.packing, hurry: true } }));
    set({ size, packing: { shoe, size, hurry: false, key: Date.now() } });
  },
  packed: () => { const p = get().packing; if (p) { get().add(p.shoe, p.size, 1); set({ packing: null }); } },
  add: (shoe, size, n) => set((s) => {
    const bag = s.bag.map((b) => ({ ...b })), hit = bag.find((b) => b.shoe === shoe && b.size === size);
    if (hit) hit.n += n; else if (n > 0) bag.push({ shoe, size, n });
    return { bag: bag.filter((b) => b.n > 0) };
  }),
}));
export const bagCount = (s) => s.bag.reduce((t, b) => t + b.n, 0);
export const bagTotal = (s) => s.bag.reduce((t, b) => t + b.n * SHOES[b.shoe].price, 0);
