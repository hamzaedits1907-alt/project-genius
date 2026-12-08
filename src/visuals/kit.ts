// The designs Iris builds websites from. A small model composes and draws poorly but writes and arranges well:
// so the type, the colours, the layouts and the movement are made here, by hand, and the model fills them.
import css from './kit.css.txt?raw'
import js from './kit.js.txt?raw'

/** Background, second background, text, quiet text, accent, text on the accent. */
type Colours = [string, string, string, string, string, string]
type World = { when: string; fonts: string; display: string; text: string; heroes: string; colours: Record<string, Colours>; css: string }

/** In dark worlds a dark section is only a little lighter; turned over, it would be glaring. */
const DARK = '.foot{background:var(--alt);color:var(--ink)}.credits{background:var(--alt);color:var(--soft)}section.deep{background:var(--alt);color:var(--ink);--line:color-mix(in srgb,var(--ink) 18%,transparent);--soft:color-mix(in srgb,var(--ink) 70%,transparent)}.deep .btn.quiet:hover{background:var(--ink);color:var(--bg)}.deep label :is(input,select,textarea){color:var(--ink)}.deep [role=tab][aria-selected=true]{background:var(--ink);color:var(--bg)}'

export const WORLDS: Record<string, World> = {
  editorial: {
    when: 'writers, museums, wine, culture, good restaurants, book shops', heroes: 'big or half', fonts: 'Fraunces:ital,opsz,wght@0,9..144,300..700;1,9..144,300..700&family=Instrument+Sans:wght@400;600', display: "'Fraunces',Georgia,serif", text: "'Instrument Sans',sans-serif",
    colours: { linden: ['#eef0e6', '#dfe4d3', '#1d2a1f', '#55614f', '#2f5d3a', '#ffffff'], plum: ['#f3edf0', '#e6dae0', '#2b1420', '#6c5561', '#7b1e4b', '#ffffff'], ink: ['#e9eef2', '#d7e0e8', '#101c2b', '#4b5a6b', '#1b4b8f', '#ffffff'] },
    css: ':root{--dw:380;--dl:-.04em;--dh:.98;--rb:99px}.nav{border-bottom:1px solid var(--ink)}section>h2,.two h2,.aside h2{font-style:italic;font-weight:340}.list b{font-style:italic}',
  },
  swiss: {
    when: 'agencies, architects, portfolios, photographers, conferences, serious companies', heroes: 'big', fonts: 'Archivo:wdth,wght@100..125,400..900', display: "'Archivo',Helvetica,sans-serif", text: "'Archivo',Helvetica,sans-serif",
    colours: { red: ['#f4f3f1', '#e4e2de', '#141414', '#5a5856', '#d81f26', '#ffffff'], cobalt: ['#f2f4f8', '#dde3ee', '#0a1230', '#4a5370', '#1238d6', '#ffffff'], lemon: ['#ffe14a', '#f3d22b', '#151300', '#4f4a12', '#151300', '#ffe14a'] },
    css: ':root{--dw:800;--dl:-.05em;--dh:.92}h1,h2,.foot .word{font-stretch:110%}section>h2{max-width:none}.steps li{border-top:4px solid var(--ink);padding-top:16px}.deep .steps li,.color .steps li{border-color:currentColor}.tiles,.strip{gap:3px}.list li{border-top:3px solid}.list li:last-child{border-bottom:3px solid}',
  },
  noir: {
    when: 'bars, jewellery, evening restaurants, perfume, grand hotels, theatre, expensive cars', heroes: 'full', fonts: 'Bodoni+Moda:opsz,wght@6..96,400..700&family=Jost:wght@300;400;500', display: "'Bodoni Moda',Didot,serif", text: "'Jost',sans-serif",
    colours: { forest: ['#0e1b17', '#152620', '#efe9da', '#a9b3a6', '#d9b777', '#16130a'], wine: ['#1d0d13', '#2a141c', '#f4e8e4', '#bfa3a5', '#e6a08f', '#1d0d13'], night: ['#0c1424', '#131e33', '#e9edf5', '#9ba8bf', '#b9cdf2', '#0c1424'] },
    css: `${DARK}:root{--dw:400;--dl:-.02em;--dh:1.04;--price:var(--accent);--photo:contrast(1.06) saturate(.85) brightness(.92)}section>h2,section>h2+p,section>.say{margin-inline:auto;text-align:center}.list:not(.cols){max-width:860px;margin-inline:auto}.deep .steps li::before{color:var(--accent)}.hero.full{justify-items:center;text-align:center}.hero.full .acts{justify-content:center}.hero.full p{margin-inline:auto}`,
  },
  market: {
    when: 'street food, ice cream, cafés, markets, bakeries, local shops, festivals', heroes: 'collage or half', fonts: 'Bricolage+Grotesque:opsz,wght@12..96,400..800&family=Karla:wght@400;700', display: "'Bricolage Grotesque',sans-serif", text: "'Karla',sans-serif",
    colours: { tomato: ['#fff1dc', '#ffdfae', '#2b1209', '#6f4a38', '#c92f12', '#ffffff'], pistachio: ['#e7f3d4', '#cfe6ad', '#152b16', '#48613f', '#c2185b', '#ffffff'], sea: ['#dff3f5', '#b9e3e8', '#06283a', '#3b6070', '#f2541b', '#1f0a02'] },
    css: ':root{--dw:800;--dl:-.045em;--dh:.95;--r:18px;--rb:14px;--rp:26px}.btn,button:not(.menu):not([role=tab]){box-shadow:0 4px 0 var(--ink)}.btn:active,button:not(.menu):not([role=tab]):active{translate:0 4px;box-shadow:none;scale:1}.btn.quiet{background:var(--bg);box-shadow:inset 0 0 0 2.5px var(--ink),0 4px 0 var(--ink);color:var(--ink)}.list li{border-top:2.5px solid}.list li:last-child{border-bottom:2.5px solid}.list em{background:var(--accent);color:var(--on);padding:.4em .7em;border-radius:10px;rotate:-3deg}.list li:nth-child(even) em{rotate:2deg}.color .list em{background:var(--on);color:var(--accent)}section.ticker{rotate:-1.4deg;margin:0 -2vw}.pics figure:nth-child(odd){rotate:-1.5deg}.pics figure:nth-child(even){rotate:2deg}section.alt,section.color,section.deep{border-radius:clamp(28px,4vw,56px);margin:0 clamp(0px,1.4vw,24px)}section.ticker{border-radius:0}',
  },
  soft: {
    when: 'wellness, skin care, yoga, doctors, babies, florists, therapists', heroes: 'frame or half', fonts: 'Gloock&family=Manrope:wght@400;600', display: "'Gloock',Georgia,serif", text: "'Manrope',sans-serif",
    colours: { rose: ['#fbf0ee', '#f5dfda', '#3a1f22', '#7d5c5d', '#a63d4f', '#ffffff'], sage: ['#eef3ee', '#dbe7dc', '#1f332b', '#587066', '#2f6f5a', '#ffffff'], lilac: ['#f3f0f8', '#e3dcf0', '#2a2140', '#665c80', '#5b3f9e', '#ffffff'] },
    css: ':root{--dw:400;--dl:-.02em;--dh:1.06;--r:24px;--rb:99px;--rp:32px;--photo:saturate(.92) brightness(1.04)}.two>figure{border-radius:999px 999px 32px 32px}section.alt,section.deep,section.color{border-radius:clamp(32px,4vw,64px);margin:0 clamp(0px,1.4vw,24px)}section.ticker{border-radius:0}.list li{background:var(--alt);border:0!important;border-radius:20px;padding:20px 24px;margin-bottom:10px}section.alt .list li{background:var(--bg)}',
  },
  engine: {
    when: 'technology, engineering, software, rockets, electronics, science, aviation', heroes: 'half or full', fonts: 'Sora:wght@400;600;700&family=IBM+Plex+Mono:wght@400;500', display: "'Sora',sans-serif", text: "'Sora',sans-serif",
    colours: { lime: ['#101413', '#181e1c', '#eaf0ec', '#96a39c', '#c9f24b', '#131a02'], ice: ['#0c1620', '#13202d', '#e8f0f6', '#93a5b5', '#7fd4ff', '#04141f'], amber: ['#15130f', '#1f1c16', '#f2ede2', '#a69e8d', '#ffb224', '#1c1200'] },
    css: `${DARK}:root{--dw:600;--dl:-.045em;--dh:1.04;--r:4px;--price:var(--accent)}.list em,.facts dt,.hours,small,.nav nav{font-family:'IBM Plex Mono',monospace;letter-spacing:0}.steps li::before{content:'0' counter(s);font:500 1.2rem 'IBM Plex Mono',monospace}.steps,.facts{gap:0;border:1px solid var(--line)}.steps li,.facts>div{padding:28px;box-shadow:1px 0 0 var(--line),0 1px 0 var(--line)}section:not(.hero):not(.ticker):not(.wide){border-top:1px solid var(--line)}`,
  },
  arena: {
    when: 'sport, gyms, football, motor racing, music, concerts, e-sport', heroes: 'full or big', fonts: 'Anton&family=Barlow:wght@400;500;700', display: "'Anton',Impact,sans-serif", text: "'Barlow',sans-serif",
    colours: { volt: ['#12131a', '#1c1e29', '#f5f6fa', '#a2a6b8', '#e4ff3a', '#15180a'], flame: ['#170c0a', '#241412', '#fbf1ee', '#bfa49d', '#ff5a36', '#1d0600'], pitch: ['#0b2a1c', '#113826', '#f0f7ee', '#a3bfae', '#ffd21f', '#1b1500'] },
    css: `${DARK}:root{--dw:400;--dl:-.005em;--dh:1.08;--price:var(--accent);--photo:contrast(1.14) saturate(.75)}h1,h2,.foot .word,.ticker,.list b{text-transform:uppercase}h1{font-size:clamp(3.4rem,10vw,10rem)}.hero.half h1{font-size:clamp(3.2rem,7.4vw,8rem)}h2{font-size:clamp(2.8rem,7vw,6.6rem)}.btn:not(.quiet){clip-path:polygon(0 0,100% 0,calc(100% - 14px) 100%,0 100%);padding-right:2em}.hero.full::after{background:linear-gradient(100deg,rgb(0 0 0/.86),rgb(0 0 0/.2) 80%)}.foot,.credits{background:var(--accent);color:var(--on)}`,
  },
  play: {
    when: 'children, schools, toys, games, pets, birthdays, youth clubs', heroes: 'collage or half', fonts: 'Baloo+2:wght@500..800&family=Nunito:wght@400;700', display: "'Baloo 2',sans-serif", text: "'Nunito',sans-serif",
    colours: { sun: ['#fff3c9', '#ffe28a', '#23224f', '#56557f', '#5b34e6', '#ffffff'], mint: ['#d8f7ea', '#aeeace', '#0d3042', '#3f6272', '#d42350', '#ffffff'], bubble: ['#e6efff', '#c6dbff', '#1a1f4b', '#4f5684', '#d62a7a', '#ffffff'] },
    css: ':root{--dw:800;--dl:-.03em;--dh:1;--r:28px;--rb:99px;--rp:44px}.btn,button{transition:scale .3s cubic-bezier(.34,1.56,.64,1),background-color .18s}@media(hover:hover){.btn:hover{scale:1.06 .97}}.two>figure{border-radius:44% 56% 52% 48%/52% 46% 54% 48%;aspect-ratio:1}section.alt,section.deep,section.color{border-radius:clamp(40px,7vw,110px)}section.ticker{border-radius:0}.list li{border:0!important;background:var(--alt);border-radius:24px;padding:18px 26px;margin-bottom:12px}section.alt .list li{background:var(--bg)}.steps li::before{display:grid;place-items:center;width:1.5em;height:1.5em;border-radius:50%;background:var(--accent);color:var(--on)!important;font-size:2.4rem}.color .steps li::before{background:var(--on);color:var(--accent)!important}',
  },
  craft: {
    when: 'barbers, carpenters, coffee roasters, farms, ceramics, tailors, workshops, family businesses', heroes: 'half or full', fonts: 'Young+Serif&family=Work+Sans:wght@400;600', display: "'Young Serif',Georgia,serif", text: "'Work Sans',sans-serif",
    colours: { petrol: ['#e3ebe8', '#cfdcd8', '#0f2b2c', '#4a6564', '#a83e1a', '#ffffff'], oxblood: ['#f1e9e1', '#e3d5c7', '#2c1414', '#6b5049', '#8c1c24', '#ffffff'], navy: ['#e6e9ee', '#d3d9e2', '#14213d', '#4d5a75', '#a04a14', '#ffffff'] },
    css: ':root{--dw:400;--dl:-.025em;--dh:1.02;--r:4px;--rp:6px;--photo:contrast(1.04) saturate(.8)}.two>figure{border-radius:50vw 50vw 6px 6px}.nav{border-bottom:2px solid var(--ink)}.nav.over:not(.solid){border-color:transparent}.list li{border-top:0;border-bottom:2px dotted var(--soft)!important}.hero.half>figure{margin:clamp(12px,2vw,32px);border-radius:50vw 50vw 6px 6px}@media(max-width:820px){.hero.half>figure{margin:0 var(--edge);border-radius:40vw 40vw 6px 6px;height:100vw}}',
  },
  coast: {
    when: 'travel, cities, holiday homes, nature, mountains, outdoors, weddings', heroes: 'full or frame', fonts: 'Cormorant:wght@400..600&family=Mulish:wght@400;600', display: "'Cormorant',Georgia,serif", text: "'Mulish',sans-serif",
    colours: { sand: ['#f4efe7', '#e7ddcf', '#24323a', '#5e6a70', '#1f6f78', '#ffffff'], glacier: ['#ebf2f5', '#d5e4ea', '#12303f', '#4c6876', '#b23a48', '#ffffff'], dusk: ['#f6ecea', '#ebd7d4', '#2d2141', '#655a78', '#7a3b8f', '#ffffff'] },
    css: ':root{--dw:500;--dl:-.03em;--dh:.96;--r:2px;--rb:99px;--rp:4px}h1{font-size:clamp(3.2rem,9.4vw,9.4rem)}h2{font-size:clamp(2.5rem,6vw,5.6rem)}.list b,.facts dd{font-size:clamp(1.5rem,2.3vw,2.1rem)}.strip>:nth-child(3n+2){margin-top:64px}@media(min-width:821px){.two>figure{width:auto;max-height:none}.two:not(.flip)>figure{margin-left:calc(var(--edge)*-1)}.two.flip>figure{margin-right:calc(var(--edge)*-1)}}',
  },
}

export function style(world: string, colour: string): string {
  const w = Object.hasOwn(WORLDS, world) ? WORLDS[world] : WORLDS.craft
  const [bg, alt, ink, soft, accent, on] = Object.hasOwn(w.colours, colour) ? w.colours[colour] : Object.values(w.colours)[0]
  return `@import url('https://fonts.googleapis.com/css2?family=${w.fonts}&display=swap');\n:root{--bg:${bg};--alt:${alt};--ink:${ink};--soft:${soft};--accent:${accent};--on:${on};--line:color-mix(in srgb,${ink} 20%,transparent);--display:${w.display};--text:${w.text}}\n${css}\n${w.css}`
}

const [A, Z] = ['<!--kit-->', '<!--/kit-->']
/** The page with its design around it, and back to only what the model wrote. */
export const dress = (html: string, world: string, colour: string) => `${A}<!--${world} ${colour}--><style>${style(world, colour)}</style><script>${js}</script>${Z}\n${html}`
export function undress(page: string): { html: string; world: string; colour: string } | null {
  const [i, j] = [page.indexOf(A), page.indexOf(Z)]
  if (i < 0 || j < 0) return null
  const m = page.slice(i, j).match(/<!--(\w+) (\w+)-->/)
  return { html: page.slice(j + Z.length).trim(), world: m?.[1] ?? '', colour: m?.[2] ?? '' }
}

export const WORLD_LIST = Object.entries(WORLDS).map(([k, w]) => `${k}: ${w.when}. Colours: ${Object.keys(w.colours).join(', ')}. First screen: ${w.heroes}.`).join('\n')
