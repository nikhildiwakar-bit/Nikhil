# D Company: 3D shoe shop

Ek page ki 3D dukaan: 13 joote, 8 screens (Pick, Look, Line, Walk, Ball, Portraits, Stories, Nest).
Next.js, React, three.js, GSAP, Lenis, Rapier, zustand aur plain CSS. Yeh demo hai, kuch bikta nahi.

## Chalana

1. [Node.js](https://nodejs.org) (LTS, 20.9 ya naya) install karo.
2. Is folder mein terminal kholo:

```bash
npm install
```

```bash
npm run dev
```

3. Browser mein http://localhost:3000 kholo.

## Internet par daalna

```bash
npm run build
```

`out/` folder ban jata hai. Use https://app.netlify.com/drop par kheench kar chhod do, ya project ko GitHub par daal kar Vercel se jodo.

### GitHub Pages

Yeh code `d-comney` branch par hai aur bani hui site `gh-pages` branch par. Badlaav ke baad site aise banao, phir `out/` ki files `gh-pages` branch par daalo:

```bash
BASE_PATH=/Nikhil npm run build
```

## Kya kahan hai

| Kaam | File |
|---|---|
| Joote: naam, daam, line, rang | `src/lib/shoes.js` |
| Kahaniyan | `src/lib/stories.js` |
| Bag aur chuna hua joota | `src/lib/store.js` |
| Page ka HTML | `src/components/Shop.jsx` |
| Logo, menu ki taar, bag, preloader | `src/components/` |
| Design | `src/app/globals.css` |
| Ek canvas, scroll, udta joota | `src/engine/index.js` |
| Har screen ka 3D kamra | `src/engine/rooms/` |
| Joote ko paanch parat mein kaatna | `src/engine/layers.js` |
| Dabba jo khud fold hota hai | `src/engine/packing.js` |
| Chidiyon ki drawing | `src/engine/birds.js` |

## Naya joota lagana

```bash
npm i -D @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
```

```bash
node scripts/prepare-model.mjs mera-joota.glb robin 90
```

Aakhri number ghumav hai: panja right (+x) taraf hona chahiye. Phir `src/engine/layers.js` ke `SEAMS` mein us joote ki seam likho.
Google Scanned Objects ke OBJ ke liye pehle `scripts/obj-to-glb.mjs` chalao.

## Credits

- Joote: [Google Scanned Objects](https://research.google/blog/scanned-objects-by-google-research-a-dataset-of-3d-scanned-common-household-items/), Google Research, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), chhote aur ek size ke kiye gaye. Yeh credit site par rehna zaroori hai.
- Fonts: Anton aur Special Gothic, SIL Open Font License.
- Design ka idea: [shoe-showcase](https://github.com/alagappan567/shoe-showcase) (Roost), alagappan567. Yahan ka code naya likha hai.

Scans mein asli brands ke logo dikhte hain. Sach mein bechne wali dukaan ke liye apne jooton ke model lagao.
