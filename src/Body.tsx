import { shape } from './Aperture'

const SPECS = <g fill="rgb(255 255 255 / 0.12)" stroke="#1a1a1c" strokeWidth="3.2"><circle cx="47" cy="73" r="13.5" /><circle cx="73" cy="73" r="13.5" /><path d="M60.5 72q0-1-1 0" /><path d="M33 70l-6-3M87 70l6-3" /></g>

/** The little one. What moves carries a name in data-p; standing still it looks like this. */
export const Body = ({ size, wear = '' }: { size: number; wear?: string }) => (
  <svg viewBox="0 0 120 120" width={size} height={size} aria-label="Iris" style={{ display: 'block', overflow: 'visible' }}>
    <defs>
      <radialGradient id="skin" cx="36%" cy="26%" r="82%"><stop offset="0" stopColor="#ffa066" /><stop offset="0.45" stopColor="#ff5b2e" /><stop offset="1" stopColor="#c8330c" /></radialGradient>
      <linearGradient id="flame" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ff5b2e" /><stop offset="0.5" stopColor="#ff8f3c" /><stop offset="1" stopColor="#ffd27a" /></linearGradient>
    </defs>
    <ellipse data-p="shadow" cx="60" cy="114" rx="27" ry="4" fill="#000" opacity="0.3" />
    <g data-p="all">
      {wear === 'cape' && <path d="M36 62C22 82 14 100 12 110q10 4 20-1 8 6 18 2h20q10 4 18-2 10 5 20 1C106 100 98 82 84 62Z" fill="#6d1a2c" />}
      <g data-p="legL"><path d="M49 102v7q0 4-5 4h-2q0-5 4-6" stroke="#7a1f06" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" /></g>
      <g data-p="legR"><path d="M71 102v7q0 4 5 4h2q0-5-4-6" stroke="#7a1f06" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" /></g>
      <g data-p="ball">
        <g data-p="tuft"><path d="M46 52C42 40 49 37 49 28c6 3 8 8 8 12 1-9 2-15 9-21-1 9 8 12 8 22 2-2 3-4 3-7 5 7 2 14-3 19Z" fill="url(#flame)" /><path d="M55 52c-2-7 3-8 4-15 5 5 8 9 6 16Z" fill="#ffe9b8" opacity="0.85" /></g>
        <g data-p="armL"><path d="M28 80v15" stroke="#d63d12" strokeWidth="9" strokeLinecap="round" /></g>
        <g data-p="armR"><path d="M92 80v15" stroke="#d63d12" strokeWidth="9" strokeLinecap="round" /></g>
        <path d="M60 42c21 0 34 15 34 34 0 20-14 32-34 32S26 96 26 76c0-19 13-34 34-34Z" fill="url(#skin)" />
        <ellipse cx="60" cy="97" rx="18" ry="8" fill="#ffb07a" opacity="0.28" />
        <ellipse cx="46" cy="53" rx="9" ry="4.5" fill="#fff" opacity="0.3" transform="rotate(-28 46 53)" />
        <g data-p="face">
          <ellipse cx="37" cy="85" rx="5.5" ry="3.2" fill="#ffc09a" opacity="0.5" />
          <ellipse cx="83" cy="85" rx="5.5" ry="3.2" fill="#ffc09a" opacity="0.5" />
          <g data-p="eyes">
            {([['L', 48], ['R', 72]] as const).map(([s, x]) => (
              <g data-p={`eye${s}`} key={s} transform={`translate(${x} 73)`}>
                <ellipse rx="9.5" ry="11.5" fill="#fff8f0" />
                <g data-p={`pup${s}`} transform="scale(0.145) translate(-50 -50)">
                  <circle cx="50" cy="50" r="46" fill="#2a0d02" />
                  <polygon data-p={`pup${s}h`} points={shape(0.5).hex} fill="#ff8a45" />
                  <circle cx="36" cy="32" r="13" fill="#fff" />
                </g>
              </g>
            ))}
          </g>
          <g data-p="joy" opacity="0" fill="none" stroke="#2a0d02" strokeWidth="4" strokeLinecap="round"><path d="M40 75q8-10 16 0" /><path d="M64 75q8-10 16 0" /></g>
          <path data-p="mouth" d="M53 88Q60 92 67 88Z" fill="#5c1403" stroke="#2a0d02" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
          {wear === 'specs' ? SPECS : <g data-p="specs" opacity="0">{SPECS}</g>}
        </g>
        {wear === 'scarf' && <g fill="#3f7fd6"><path d="M30 92q30 15 60 0l2 8q-32 17-64 0Z" /><path d="M76 99l9 1 2 16-10 1Z" fill="#336bb8" /></g>}
        {wear === 'beanie' && <g><path d="M31 62C30 42 44 35 60 35s30 7 29 27Z" fill="#2c4470" /><rect x="28" y="55" width="64" height="10" rx="5" fill="#3d5c94" /><circle cx="60" cy="34" r="6" fill="#e9edf5" /></g>}
        {wear === 'crown' && <path d="M40 50l-5-20 13 9 12-14 12 14 13-9-5 20Z" fill="#ffc53d" stroke="#b57a00" strokeWidth="2" strokeLinejoin="round" />}
      </g>
      <g data-p="phones" opacity="0"><path d="M27 72C27 34 93 34 93 72" fill="none" stroke="#1a1a1c" strokeWidth="5" /><rect x="20" y="66" width="12" height="22" rx="6" fill="#1a1a1c" /><rect x="88" y="66" width="12" height="22" rx="6" fill="#1a1a1c" /></g>
      <g data-p="book" opacity="0"><path d="M60 100q-14-7-28-2v16q14-5 28 2 14-7 28-2V98q-14-5-28 2Z" fill="#fff4e6" stroke="#7a1f06" strokeWidth="2.5" strokeLinejoin="round" /><path d="M60 100v16M38 103q8-2 16 1M38 108q8-2 16 1M66 104q8-3 16-1M66 109q8-3 16-1" stroke="#c9a88c" strokeWidth="1.5" fill="none" /></g>
    </g>
  </svg>
)
