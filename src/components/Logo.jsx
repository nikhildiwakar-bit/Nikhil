// Logo: joote ki shakal, andar D COMPANY kata hua.
export default function Logo({ id = 'logo', className }) {
  return (
    <svg className={className} viewBox="0 0 260 120" role="img" aria-label="D Company">
      <defs><mask id={id}><rect width="260" height="120" fill="#fff" />
        <text x="17" y="92" fontFamily="Anton" fontSize="44" textLength="222" lengthAdjust="spacingAndGlyphs" fill="#000">D COMPANY</text>
        <g stroke="#000" strokeWidth="5" strokeLinecap="round"><path d="M103 24l17-10M117 33l17-11M132 41l16-11M147 47l15-10" /></g></mask></defs>
      <path mask={`url(#${id})`} fill="currentColor" d="M8 97 C6 72 7 52 13 32 C15 25 23 23 27 29 C39 45 62 40 80 17 C86 9 96 5 104 8 L160 40 C178 50 210 50 232 58 C250 65 256 80 254 97 Z" />
      <path fill="currentColor" d="M7 102 H254 C254 111 246 115 236 115 H18 C10 115 6 110 7 102 Z" data-sole />
    </svg>
  );
}
