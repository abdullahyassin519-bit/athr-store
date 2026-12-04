/* ATHR product art engine — renders consistent studio-style product visuals as SVG.
   Shared by browser (window.AthrArt) and server (require) so OG images match the site. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AthrArt = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function shade(hex, amt) {
    let h = String(hex || '#888').replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = (c) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
    return '#' + [f(r), f(g), f(b)].map((c) => c.toString(16).padStart(2, '0')).join('');
  }
  function lum(hex) {
    let h = String(hex || '#888').replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  }

  // Silhouettes drawn on a 400 x 500 canvas.
  const SHAPES = {
    tee: {
      body: 'M140,70 Q200,98 260,70 L332,96 L378,178 L322,204 L302,172 L304,444 Q200,456 96,444 L98,172 L78,204 L22,178 L68,96 Z',
      back: 'M140,70 Q200,80 260,70 L332,96 L378,178 L322,204 L302,172 L304,444 Q200,456 96,444 L98,172 L78,204 L22,178 L68,96 Z',
      trims: ['M140,70 Q200,112 260,70', 'M98,172 L102,300', 'M302,172 L298,300'],
      chest: [200, 175], backPos: [200, 190], scale: 1,
    },
    hoodie: {
      body: 'M138,78 Q150,16 200,14 Q250,16 262,78 L334,102 L384,330 L344,344 L304,196 L306,446 Q200,460 94,446 L96,196 L56,344 L16,330 L66,102 Z',
      back: 'M138,78 Q150,10 200,8 Q250,10 262,78 L334,102 L384,330 L344,344 L304,196 L306,446 Q200,460 94,446 L96,196 L56,344 L16,330 L66,102 Z',
      trims: ['M150,80 Q200,130 250,80', 'M184,112 L182,176', 'M216,112 L218,176', 'M130,330 L270,330 L284,410 L116,410 Z', 'M94,428 Q200,440 306,428'],
      chest: [200, 210], backPos: [200, 200], scale: 1,
    },
    jacket: {
      body: 'M142,66 L200,110 L258,66 L334,94 L382,420 L338,430 L304,200 L306,450 L94,450 L96,200 L62,430 L18,420 L66,94 Z',
      back: 'M142,66 Q200,76 258,66 L334,94 L382,420 L338,430 L304,200 L306,450 L94,450 L96,200 L62,430 L18,420 L66,94 Z',
      trims: ['M200,110 L200,450', 'M142,66 L170,150 L200,110', 'M258,66 L230,150 L200,110', 'M120,300 L170,300', 'M230,300 L280,300'],
      chest: [255, 190], backPos: [200, 200], scale: 0.7,
    },
    pants: {
      body: 'M118,40 L282,40 L312,462 L228,462 L200,150 L172,462 L88,462 Z',
      back: 'M118,40 L282,40 L312,462 L228,462 L200,150 L172,462 L88,462 Z',
      trims: ['M118,62 L282,62', 'M200,62 L200,150', 'M140,90 Q160,110 180,92', 'M260,90 Q240,110 220,92'],
      chest: [150, 120], backPos: [150, 120], scale: 0.45,
    },
    cap: {
      body: 'M90,300 Q96,150 200,140 Q304,150 310,300 Z M80,300 Q200,330 372,318 Q360,352 260,350 Q160,346 80,320 Z',
      back: 'M90,300 Q96,150 200,140 Q304,150 310,300 Z',
      trims: ['M200,140 L200,300', 'M145,150 Q160,230 150,300', 'M255,150 Q240,230 250,300'],
      chest: [200, 240], backPos: [200, 250], scale: 0.6,
    },
    tote: {
      body: 'M86,170 L314,170 L330,450 L70,450 Z',
      back: 'M86,170 L314,170 L330,450 L70,450 Z',
      trims: ['M140,170 Q140,60 200,60 Q260,60 260,170', 'M152,170 Q152,76 200,76 Q248,76 248,170'],
      chest: [200, 300], backPos: [200, 300], scale: 1,
      strapsOutline: true,
    },
    sneaker: {
      body: 'M40,330 Q44,262 96,250 L170,236 Q210,200 250,214 L300,256 Q360,268 372,316 L376,350 Q200,366 40,352 Z',
      back: 'M40,330 Q44,262 96,250 L170,236 Q210,200 250,214 L300,256 Q360,268 372,316 L376,350 Q200,366 40,352 Z',
      trims: ['M40,340 Q200,356 376,338', 'M180,240 L200,262', 'M196,232 L216,254', 'M212,226 L232,248', 'M110,300 Q200,280 300,300'],
      chest: [260, 300], backPos: [260, 300], scale: 0.4,
      sole: 'M36,344 Q200,362 380,342 L382,372 Q200,390 34,374 Z',
    },
    flask: {
      body: 'M160,60 L240,60 L244,96 Q300,120 304,190 L304,420 Q304,456 268,456 L132,456 Q96,456 96,420 L96,190 Q100,120 156,96 Z',
      back: 'M160,60 L240,60 L244,96 Q300,120 304,190 L304,420 Q304,456 268,456 L132,456 Q96,456 96,420 L96,190 Q100,120 156,96 Z',
      trims: ['M150,40 L250,40 L248,66 L152,66 Z', 'M96,230 L304,230', 'M96,380 L304,380'],
      chest: [200, 305], backPos: [200, 305], scale: 0.8,
    },
    bottle: {
      body: 'M176,110 L224,110 L226,160 Q300,176 300,250 L300,420 Q300,450 270,450 L130,450 Q100,450 100,420 L100,250 Q100,176 174,160 Z',
      back: 'M176,110 L224,110 L226,160 Q300,176 300,250 L300,420 Q300,450 270,450 L130,450 Q100,450 100,420 L100,250 Q100,176 174,160 Z',
      trims: ['M164,50 L236,50 L236,112 L164,112 Z'],
      chest: [200, 330], backPos: [200, 330], scale: 0.7,
    },
    scarf: {
      body: 'M70,90 L330,90 L330,150 Q290,190 300,260 L330,460 L250,460 L236,250 Q200,220 164,250 L150,460 L70,460 L100,260 Q110,190 70,150 Z',
      back: 'M70,90 L330,90 L330,150 Q290,190 300,260 L330,460 L250,460 L236,250 Q200,220 164,250 L150,460 L70,460 L100,260 Q110,190 70,150 Z',
      trims: ['M70,120 L330,120', 'M70,440 L150,440', 'M250,440 L330,440'],
      chest: [200, 160], backPos: [200, 160], scale: 0.6,
    },
    ring: {
      body: 'M200,150 A110,110 0 1,1 199.9,150 Z M200,190 A70,70 0 1,0 200.1,190 Z',
      back: 'M200,150 A110,110 0 1,1 199.9,150 Z M200,190 A70,70 0 1,0 200.1,190 Z',
      trims: ['M150,170 Q200,150 250,170'],
      chest: [200, 160], backPos: [200, 160], scale: 0.3, evenodd: true,
    },
  };

  function sadu(x, y, w, color, alt) {
    let s = '';
    const step = 16;
    for (let i = 0; i < w / step; i++) {
      const px = x + i * step;
      s += `<path d="M${px},${y + 14} L${px + 8},${y} L${px + 16},${y + 14} Z" fill="${i % 2 ? alt : color}"/>`;
    }
    return `<g>${s}<rect x="${x}" y="${y + 16}" width="${w}" height="3" fill="${color}"/></g>`;
  }

  function printLayer(print, cx, cy, s, ink, accent) {
    if (!print || print === 'none') return '';
    const t = `translate(${cx},${cy}) scale(${s})`;
    switch (print) {
      case 'arch':
        return `<g transform="${t}" fill="none" stroke="${ink}" stroke-width="5"><path d="M-36,46 L-36,-6 Q-36,-46 0,-52 Q36,-46 36,-6 L36,46"/><path d="M-20,46 L-20,0 Q-20,-28 0,-32 Q20,-28 20,0 L20,46" stroke="${accent}"/></g>`;
      case 'dune':
        return `<g transform="${t}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"><path d="M-70,-10 Q-35,-40 0,-10 T70,-10"/><path d="M-70,10 Q-35,-20 0,10 T70,10" stroke="${accent}"/><path d="M-70,30 Q-35,0 0,30 T70,30"/></g>`;
      case 'script':
        return `<g transform="${t}" text-anchor="middle"><text y="0" font-family="Instrument Serif, serif" font-style="italic" font-size="44" fill="${ink}">Athr</text><text y="34" font-family="Reem Kufi, sans-serif" font-size="22" fill="${accent}">أثـر</text></g>`;
      case 'grid':
        return `<g transform="${t}">${sadu(-80, -10, 160, ink, accent)}</g>`;
      case 'mono':
        return `<g transform="${t}" text-anchor="middle"><text y="8" font-family="Inter Tight, sans-serif" font-weight="600" letter-spacing="10" font-size="22" fill="${ink}">ATHR</text></g>`;
      case 'number':
        return `<g transform="${t}" text-anchor="middle"><text y="18" font-family="Instrument Serif, serif" font-size="80" fill="${ink}">01</text></g>`;
      default:
        return '';
    }
  }

  /**
   * Render product art.
   * spec: { type, print, accent }
   * opts: { color, view: 'front'|'back'|'detail'|'editorial', bg, custom:{text,thread,placement,font}, label }
   */
  function render(spec, opts) {
    spec = spec || {}; opts = opts || {};
    const type = SHAPES[spec.type] ? spec.type : 'tee';
    const S = SHAPES[type];
    const color = opts.color || '#1a1a1a';
    const view = opts.view || 'front';
    const dark = lum(color) < 0.45;
    const ink = spec.ink || (dark ? '#EFEAE0' : '#151514');
    const accent = spec.accent || '#A4462A';
    const id = 'a' + Math.random().toString(36).slice(2, 8);
    const bgs = { front: '#E9E4D9', back: '#E4DED1', detail: '#DCD5C6', editorial: spec.editorialBg || shade(color, lum(color) > 0.6 ? -0.55 : 0.55) };
    const bg = opts.bg || bgs[view] || bgs.front;
    const path = view === 'back' ? S.back : S.body;
    const vb = view === 'detail' ? `${S.chest[0] - 95} ${S.chest[1] - 110} 190 240` : '0 0 400 500';
    const pos = view === 'back' ? S.backPos : S.chest;
    let print = view === 'back' ? (spec.backPrint || '') : (spec.print || '');
    if (type === 'tote' || type === 'cap' || type === 'flask' || type === 'bottle') print = spec.print || '';
    if (opts.custom && opts.custom.text && ((opts.custom.placement === 'back') === (view === 'back') || view === 'detail')) print = '';
    const fillRule = S.evenodd ? ' fill-rule="evenodd"' : '';
    let custom = '';
    if (opts.custom && opts.custom.text) {
      const c = opts.custom;
      const place = c.placement === 'back' ? S.backPos : S.chest;
      if ((c.placement === 'back') === (view === 'back') || view === 'detail' || view === 'editorial') {
        const fam = c.font === 'kufi' ? 'Reem Kufi, sans-serif' : c.font === 'serif' ? 'Instrument Serif, serif' : 'Inter Tight, sans-serif';
        const len = [...c.text].length;
        const size = Math.max(16, Math.min(42, 300 / Math.max(len, 1))) * (S.scale || 1);
        custom = `<text x="${place[0]}" y="${place[1] + (c.placement === 'back' ? 10 : 30)}" text-anchor="middle" font-family="${fam}" font-size="${size}" ${c.font === 'serif' ? 'font-style="italic"' : 'font-weight="600"'} fill="${esc(c.thread || ink)}" letter-spacing="${c.font === 'sans' ? 2 : 0}">${esc(c.text)}</text>`;
      }
    }
    const strokes = S.trims.map((d) => `<path d="${d}" fill="none" stroke="${shade(color, dark ? 0.18 : -0.18)}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
    const sole = S.sole ? `<path d="${S.sole}" fill="${spec.soleColor || '#F4F1EA'}" stroke="${shade('#F4F1EA', -0.2)}" stroke-width="2"/>` : '';
    const editorialType = view === 'editorial'
      ? `<text x="200" y="250" text-anchor="middle" font-family="Instrument Serif, serif" font-style="italic" font-size="210" fill="${lum(bg) > 0.5 ? '#151514' : '#EFEAE0'}" opacity=".09">${esc(opts.label || 'Athr')}</text>`
      : '';
    const grain = `<filter id="g${id}"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .07 0"/></filter>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(opts.alt || type)}">
<defs>
<radialGradient id="l${id}" cx="35%" cy="25%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity="${dark ? 0.16 : 0.32}"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${dark ? 0.35 : 0.18}"/></radialGradient>
<radialGradient id="b${id}" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="${shade(bg, 0.12)}"/><stop offset="1" stop-color="${shade(bg, -0.08)}"/></radialGradient>
<clipPath id="c${id}"><path d="${path}"${fillRule}/></clipPath>${grain}
</defs>
<rect x="-400" y="-400" width="1200" height="1300" fill="url(#b${id})"/>${editorialType}
<ellipse cx="200" cy="${type === 'sneaker' ? 384 : type === 'cap' ? 352 : 470}" rx="${type === 'ring' ? 90 : 150}" ry="14" fill="#000" opacity=".16"/>
<g>${sole}<path d="${path}"${fillRule} fill="${color}"/>
<g clip-path="url(#c${id})">${strokes}${type === 'scarf' ? sadu(70, 400, 260, accent, ink) + sadu(70, 100, 260, ink, accent) : ''}${printLayer(print, pos[0], pos[1], S.scale || 1, ink, accent)}${custom}<rect x="-10" y="-10" width="420" height="520" fill="url(#l${id})"/></g>
<path d="${path}"${fillRule} fill="none" stroke="${shade(color, -0.35)}" stroke-opacity=".5" stroke-width="1.5"/></g>
<rect x="-400" y="-400" width="1200" height="1300" filter="url(#g${id})" opacity=".8" pointer-events="none"/>
</svg>`;
  }

  return { render, shade, lum, types: Object.keys(SHAPES) };
});
