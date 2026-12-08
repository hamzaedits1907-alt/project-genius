// Drawings that come up all the time and have to be right, made by hand.
const use = (n: string, cx: number, cy: number, size: number) => `<use href="#${n}" x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}"/>`
const t = (x: number, y: number, s: string) => `<text x="${x}" y="${y}">${s}</text>`
const arrow = (d: string, c = '#f3f1ec', w = 5) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" marker-end="url(#arrow)"/>`
const svg = (s: string) => `<svg viewBox="0 0 800 480" xmlns="http://www.w3.org/2000/svg">${s}</svg>`

const shadow = '<defs><linearGradient id="z-half" x1="0" x2="1"><stop offset="0" stop-color="#7db4ff" stop-opacity=".34"/><stop offset="1" stop-color="#7db4ff" stop-opacity=".1"/></linearGradient><linearGradient id="z-ray" x1="0" x2="1"><stop offset="0" stop-color="#ffd166" stop-opacity=".5"/><stop offset="1" stop-color="#ffd166" stop-opacity=".12"/></linearGradient></defs>'

export const SCENES: Record<string, { title: string; svg: string }> = {
  solar_eclipse: {
    title: 'Güneş tutulması',
    // The Moon is between the Sun and the Earth. Its full shadow ends in a small spot on the Earth.
    svg: svg(`${shadow}<path d="M130 155L448 208V272L130 325z" fill="url(#z-ray)"/><path d="M450 209L660 162V318L450 271z" fill="url(#z-half)"/><path d="M450 209L612 234V246L450 271z" fill="#000" stroke="#5a5f6a" stroke-width="1.5"/>${use('sun', 130, 240, 220)}${use('earth', 680, 240, 150)}<ellipse cx="612" cy="240" rx="5" ry="13" fill="#000"/>${use('moon', 450, 240, 66)}${t(130, 240, 'Güneş')}${t(450, 240, 'Ay')}${t(690, 250, 'Dünya')}${t(540, 240, 'Tam gölge')}${t(585, 196, 'Yarı gölge')}${t(612, 244, 'Tam tutulma burada görülür')}`),
  },
  lunar_eclipse: {
    title: 'Ay tutulması',
    svg: svg(`${shadow}<path d="M130 155L385 178V302L130 325z" fill="url(#z-ray)"/><path d="M390 170L780 90V390L390 310z" fill="url(#z-half)"/><path d="M390 170L780 218V262L390 310z" fill="#000" opacity=".85"/>${use('sun', 130, 240, 220)}${use('earth', 390, 240, 140)}${use('moon', 660, 240, 62)}<circle cx="660" cy="240" r="30" fill="#8a2413" opacity=".72"/>${t(130, 240, 'Güneş')}${t(390, 240, 'Dünya')}${t(660, 240, 'Ay, kızıl görünür')}${t(530, 240, 'Tam gölge')}${t(560, 160, 'Yarı gölge')}`),
  },
  water_cycle: {
    title: 'Su döngüsü',
    svg: svg(`<path d="M470 420Q560 380 640 372H800V480H470z" fill="#3f7d52"/><path d="M0 400Q240 386 480 412V480H0z" fill="#2f7fe0"/><path d="M0 418Q240 404 480 430V480H0z" fill="#1f5fb3"/>${use('mountain', 650, 300, 200)}<path d="M640 380Q590 384 560 400T470 428" fill="none" stroke="#5aa9ff" stroke-width="11" stroke-linecap="round"/>${use('sun', 100, 92, 140)}${use('cloud', 350, 96, 130)}${use('rain', 640, 110, 150)}${use('tree', 745, 346, 90)}${arrow('M150 380Q160 320 148 270', '#ffb02e')}${arrow('M210 384Q222 306 250 190', '#ffb02e')}${arrow('M430 92L545 98')}${arrow('M612 396Q566 412 520 420', '#f3f1ec', 4)}${t(180, 300, 'Buharlaşma')}${t(350, 98, 'Yoğuşma')}${t(640, 190, 'Yağış')}${t(566, 408, 'Yüzey akışı')}${t(200, 440, 'Deniz')}${t(488, 96, 'Rüzgâr taşır')}`),
  },
  circuit: {
    title: 'Basit elektrik devresi',
    svg: svg(`<path d="M335 380H140V110H320M480 110H660V190M660 298V380H465" fill="none" stroke="#f3f1ec" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="325" cy="110" r="10" fill="#ffb02e"/><circle cx="475" cy="110" r="10" fill="#ffb02e"/><path d="M325 110L475 110" stroke="#ffb02e" stroke-width="9" stroke-linecap="round"/>${use('battery', 400, 380, 150)}<circle cx="660" cy="230" r="82" fill="#ffd166" opacity=".16"/>${use('bulb', 660, 244, 120)}${arrow('M500 350Q590 344 620 322', '#ff5b2e')}${arrow('M610 80H530', '#ff5b2e')}${arrow('M170 170V260', '#ff5b2e')}${t(400, 380, 'Pil')}${t(400, 110, 'Anahtar kapalı')}${t(660, 240, 'Ampul yanar')}${t(170, 215, 'Akım yönü')}`),
  },
}
