'use strict';
/* =====================================================================
   REGALO DE CUMPLEAÑOS INTERACTIVO · "Muchas felicidades Farfalla"
   Capa 1: jardín ASCII fino  |  Capa 2: flor 3D de partículas (WebGL)  |  Capa 3: carta
   Extras: GIF descargable, música de fondo opcional (apagada por defecto) y
           "jardín desbloqueado" tras ver el ramo (flores ASCII tocables)
   ===================================================================== */

/* ---------- Configuración ---------- */
const ORDEN = [
  { k: 'gazania',     carta: 'cartas/carta1.png', color: '#ff9f1c', nombre: 'Gazania' },
  { k: 'rosa_blanca', carta: 'cartas/carta2.png', color: '#f5f5ef', nombre: 'Rosa blanca' },
  { k: 'ranunculus',  carta: 'cartas/carta3.png', color: '#ff8fc0', nombre: 'Ranúnculo' },
  { k: 'gerbera',     carta: 'cartas/carta4.png', color: '#ffd93d', nombre: 'Gerbera' },
  { k: 'rosa_roja',   carta: 'cartas/carta5.png', color: '#e11d2e', nombre: 'Rosa roja' }
];
// Posición de cada estrella en el pasto: [fracción horizontal, fracción vertical del pasto]
const POS = [[.2, .15], [.74, .05], [.46, .6], [.88, .72], [.1, .85]];
const FLIP_Y = 1;            // pon -1 si tus flores salen al revés (eje Y invertido)
const ESCALA_Z = 1.3;        // exagera la profundidad z para que el 3D se note
const ESCALA_ENTEROS = 1 / 10000;   // [ix, iy, iz] enteros -> coordenadas normalizadas [-0.5, 0.5]

// Capa 2 · ajustes visuales del motor WebGL
const LIMITE_ROT = 0.22;     // giro máximo de la flor en radianes (nunca se ve de perfil)
const INCL_USUARIO = 0.16;   // cuánto puede inclinarla el dedo o el cursor (antes del límite)
const NUM_HILOS = 450;       // hilos de constelación entre puntos cercanos
const ALFA_HILOS = 0.08;     // opacidad de los hilos de constelación
const ALFA_PELOS = 0.32;     // opacidad de los pelitos aterciopelados de la silueta
const PELO_MIN = 0.008, PELO_MAX = 0.016;   // largo de los pelitos (coordenadas normalizadas)
const REDUCCION_HALO_CLARAS = 0.35;         // el halo baja 35% donde el color es claro (blanco, amarillo, rosa)
const BRILLO_PARTICULAS = 1.25;             // +25% de luz en puntos, pelitos e hilos (flores y ramo)
// Curva de tono final: lineal hasta la "rodilla" y después un hombro suave hacia el blanco
// (antes comprimía desde el principio y los colores medios se veían apagados)
const TONO_PENDIENTE = 1.2, TONO_RODILLA = 0.5;
// Perfiles de densidad: flores individuales (~18,000 puntos) y ramo final (~60,000 puntos).
// Flores: puntos 15% más generosos (≈2.1–3.45 px) para pétalos tupidos y definidos,
//         con 20% menos ganancia de luz para un brillo más suave y elegante.
// Ramo: puntos 25% más finos (≈1.6–2.5 px), pelitos más cortos y halo más contenido,
// para que no se empasten y se distinga la mariposa sobre el listón.
const PERFIL_FLOR = { punto: 1.15, min: 2.07, max: 3.45, pelo: 1.00, alfaPelo: ALFA_PELOS,     ganancia: 0.80, halo: .95 };
const PERFIL_RAMO = { punto: 0.75, min: 1.6, max: 2.5, pelo: 0.70, alfaPelo: ALFA_PELOS * .75, ganancia: 1.25, halo: .70 };
const HDR = 0.5;             // margen de brillo en el búfer intermedio (evita que se queme a blanco)
const FREC_VIVO = [1.15, 0.74, 2.513];      // frecuencias de la brisa en pantalla (rad/s)
const FREC_GIF = [1, 1, 2];                 // enteras: la brisa cierra el bucle del GIF sin saltos

const VERSION = '2026-12-17b';      // debe coincidir con el "?v=" de index.html
console.info(`Regalo para Farfalla · versión ${VERSION}`);

const $ = id => document.getElementById(id);
const jardin = $('jardin'), jc = jardin.getContext('2d');
const flowerCanvas = $('flowerCanvas');

let W = 0, H = 0, dpr = 1, datos = null, paso = 0, fug = null;
let jAlpha = 1, jMeta = 1, t0 = performance.now();
let plantadas = [];
// Jardín desbloqueado: tras ver el ramo, las 5 flores ASCII se vuelven tocables
let ramoVisto = false, jardinDesbloqueado = false, desbloqueoT0 = 0, revisita = -1, resaltada = -1;

/* ---------- Aviso flotante ---------- */
function aviso(txt, ms, arriba = false) {
  const a = $('aviso'); a.textContent = txt; a.classList.add('on');
  a.classList.toggle('arriba', arriba);       // arriba: en el cielo, sin tapar las flores del pasto
  if (ms) setTimeout(() => a.classList.remove('on'), ms);
}

/* ---------- Utilidades ---------- */
const sat = v => Math.max(0, Math.min(1, v));
const suave = (e0, e1, x) => { const k = sat((x - e0) / (e1 - e0)); return k * k * (3 - 2 * k); };
function aclarar(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const m = v => Math.round(v + (255 - v) * k).toString(16).padStart(2, '0');
  return '#' + m(n >> 16) + m(n >> 8 & 255) + m(n & 255);
}

/* =====================================================================
   CAPA 1 · JARDÍN ASCII (cuadrícula fina de alta resolución)
   ---------------------------------------------------------------------
   Cada carácter se dibuja una sola vez en un "atlas" y luego se copia
   con drawImage: así miles de briznas se animan a 60 fps en el celular.
   ===================================================================== */
const FUENTE = 'Menlo, Consolas, "DejaVu Sans Mono", "Courier New", monospace';
const RAMPA = " .·':;-~=+*#%";          // rampa tipográfica delicada (de tenue a denso)
const rampa = v => RAMPA[Math.round(sat(v) * (RAMPA.length - 1))];
const ALTO_TALLO = 6;                    // filas del tallo de cada flor ASCII

let fs = 8, cw = 5, ch = 9, cwD = 10, chD = 18, cols = 0, rows = 0, hz = 0;
let estrellas = [], luna = [], lunaGeo = null, floreria = null, pasto = null, blancos = [];
let ocupado = new Uint8Array(0);
let humo = [], humoT = 0, chispas = [], ultJ = 0, saltoJ = 0;
let luciernagas = [], fugacesDeco = [], proximaDeco = 0;
// 0 → 1 en los 3 s siguientes al desbloqueo: luciérnagas, estrellas extra y fugaces entran con suavidad
const vivo = ts => jardinDesbloqueado ? sat((ts - desbloqueoT0) / 3000) : 0;
const capaFija = document.createElement('canvas');   // cielo, luna y florería (no cambian)

/* ----- Atlas de glifos ----- */
const atlas = { cv: document.createElement('canvas'), cx: null, mapa: new Map(), n: 0, sw: 0, sh: 0, porFila: 32, max: 32 * 48 };
function iniciarAtlas() {
  const extra = Math.max(6, Math.ceil(fs * dpr * 1.15) - cwD);
  atlas.sw = cwD + 2 * Math.ceil(extra / 2);            // misma paridad que la celda: trazos nítidos
  atlas.sh = chD + 2 * Math.ceil(fs * dpr * .25);
  atlas.cv.width = atlas.sw * atlas.porFila;
  atlas.cv.height = atlas.sh * (atlas.max / atlas.porFila);
  atlas.cx = atlas.cv.getContext('2d');
  atlas.cx.font = `${fs * dpr}px ${FUENTE}`;
  atlas.cx.textAlign = 'center'; atlas.cx.textBaseline = 'middle';
  atlas.mapa.clear(); atlas.n = 0;
}
function glifo(s, col) {
  const clave = s + col;
  let i = atlas.mapa.get(clave);
  if (i === undefined) {
    if (atlas.n >= atlas.max) return 0;
    i = atlas.n++;
    atlas.cx.fillStyle = col;
    atlas.cx.fillText(s, (i % atlas.porFila) * atlas.sw + atlas.sw / 2, (i / atlas.porFila | 0) * atlas.sh + atlas.sh / 2);
    atlas.mapa.set(clave, i);
  }
  return i;
}
// Dibuja el glifo i centrado en (x, y) en píxeles CSS
function dibujarGlifo(ctx, i, x, y) {
  const aw = atlas.sw, ah = atlas.sh;
  ctx.drawImage(atlas.cv, (i % atlas.porFila) * aw, (i / atlas.porFila | 0) * ah, aw, ah,
                x - aw / (2 * dpr), y - ah / (2 * dpr), aw / dpr, ah / dpr);
}
const letra = (ctx, s, col, x, y) => dibujarGlifo(ctx, glifo(s, col), x, y);
const cx0 = c => c * cw + cw / 2, cy0 = r => r * ch + ch / 2;

/* ----- Resplandores suaves precalculados ----- */
function crearHalo(rgb) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, `rgba(${rgb},1)`); g.addColorStop(.25, `rgba(${rgb},.35)`); g.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return cv;
}
const haloFrio = crearHalo('220,228,255'), haloCalido = crearHalo('255,214,140'), haloLuz = crearHalo('214,255,140');

/* ----- Construcción de la escena (se rehace al cambiar el tamaño) ----- */
function construirEscena() {
  fs = Math.max(6.5, Math.min(8.5, Math.min(W, H * .75) / 50));
  cwD = Math.max(3, Math.round(fs * .6 * dpr)); chD = Math.max(6, Math.round(fs * 1.18 * dpr));
  cw = cwD / dpr; ch = chD / dpr;
  cols = Math.ceil(W / cw) + 1; rows = Math.ceil(H / ch) + 1; hz = Math.floor(rows * .7);
  iniciarAtlas();
  ocupado = new Uint8Array(cols * rows);

  construirLuna();
  construirFloreria();
  construirCielo();
  construirPasto();
  construirLuciernagas();

  // Puntos de aterrizaje de las 5 estrellas
  blancos = POS.map(([fx, fy]) => ({
    c: Math.floor(fx * (cols - 8)) + 4,
    r: hz + 3 + Math.floor(fy * Math.max(1, rows - hz - ALTO_TALLO - 6))
  }));
  for (const pl of plantadas) marcarFlor(pl.i);
  pintarCapaFija();
  posEstrella();
  posicionarFloresJardin();
}

/* ----- Luna menguante: distancia entre dos círculos con sombreado gradual ----- */
function construirLuna() {
  luna = [];
  const R = Math.min(W, H) * .105, mx = W * .79, my = H * .14;
  const sx = mx + R * .62, sy = my - R * .16, SR = R * .9;    // círculo que la "muerde"
  lunaGeo = { x: mx, y: my, R };
  const c0 = Math.max(0, Math.floor((mx - R * 1.1) / cw)), c1 = Math.min(cols - 1, Math.ceil((mx + R * 1.1) / cw));
  const r0 = Math.max(0, Math.floor((my - R * 1.1) / ch)), r1 = Math.min(hz - 1, Math.ceil((my + R * 1.1) / ch));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const x = cx0(c), y = cy0(r);
    const d1 = Math.hypot(x - mx, y - my) / R, d2 = Math.hypot(x - sx, y - sy) / SR;
    if (d1 > 1.04) continue;
    const luz = (1 - suave(.86, 1.04, d1)) * suave(.96, 1.45, d2);   // tenue en el terminador, clara en el limbo
    let k = null, a = 0, col = '#f4e8bd';
    if (luz > .8) k = '*'; else if (luz > .52) k = '+'; else if (luz > .27) k = ':'; else if (luz > .06) k = '.';
    if (k) a = .3 + .62 * luz;
    else if (d1 < .95 && (c + r) % 2 === 0) { k = '.'; a = .08; col = '#8c9bc4'; }   // luz cenicienta
    else continue;
    luna.push({ x, y, k, a, col });
  }
}

/* ----- Florería lejana: techo a dos aguas, puerta, macetas y ventanas cálidas ----- */
function construirFloreria() {
  const x0 = Math.floor(cols * .58) - 15, y0 = hz - 12, mapa = new Map(), luz = [];
  const C = { est: '#3a4866', teja: '#283149', muro: '#1d2436', marco: '#4c5b7e', letrero: '#e2b56c',
              madera: '#5d3e25', puerta: '#7d5636', barro: '#a65a30', hoja: '#3f8a52' };
  const pon = (c, r, k, col, a = 1) => mapa.set(c + ',' + r, { c: x0 + c, r: y0 + r, k, col, a });

  // Textura muy tenue de los muros
  for (let r = 7; r <= 11; r++) for (let c = 6; c <= 23; c++)
    if ((c * 7 + r * 5) % 13 === 0) pon(c, r, '.', C.muro, .7);
  // Techo a dos aguas (filas 1-6); la fila 6 es el alero
  for (let k = 0; k < 6; k++) {
    const r = k + 1, iz = 14 - 2 * k, de = 15 + 2 * k;
    for (let c = iz + 1; c < de; c++) pon(c, r, k === 5 ? '_' : k % 2 ? '.' : "'", k === 5 ? C.est : C.teja, k === 5 ? 1 : .85);
    pon(iz, r, '/', C.est); pon(de, r, '\\', C.est);
    if (k > 0) { pon(iz - 1, r, '_', C.est); pon(de + 1, r, '_', C.est); }
  }
  // Chimenea
  for (const c of [19, 20, 21]) pon(c, 0, '_', C.est);
  for (const r of [1, 2]) { pon(19, r, '|', C.est); pon(20, r, ':', C.teja, .7); pon(21, r, '|', C.est); }
  // Muros y letrero
  for (let r = 7; r <= 11; r++) { pon(5, r, '|', C.est); pon(24, r, '|', C.est); }
  [...'flores'].forEach((l, i) => pon(12 + i, 7, l, C.letrero, .85));
  // Ventanas con jardineras
  for (const x of [7, 18]) {
    for (let c = x + 1; c <= x + 3; c++) pon(c, 7, '_', C.marco);
    for (const r of [8, 9]) {
      pon(x, r, '|', C.marco); pon(x + 4, r, '|', C.marco);
      for (let c = x + 1; c <= x + 3; c++) luz.push({ c: x0 + c, r: y0 + r, f: Math.random() * 6.28, base: r === 8 ? .78 : .62 });
    }
    pon(x + 1, 10, '*', '#ff8fc0'); pon(x + 2, 10, ',', C.hoja); pon(x + 3, 10, '*', '#ffd93d');
    pon(x, 11, '(', C.barro); for (let c = x + 1; c <= x + 3; c++) pon(c, 11, '_', C.barro); pon(x + 4, 11, ')', C.barro);
  }
  // Puerta entreabierta con su luz
  pon(13, 8, '.', C.puerta); pon(14, 8, '-', C.puerta); pon(15, 8, '-', C.puerta); pon(16, 8, '.', C.puerta);
  for (const r of [9, 10, 11]) {
    pon(13, r, '|', C.puerta); pon(16, r, '|', C.puerta); pon(15, r, ':', C.madera, .9);
    luz.push({ c: x0 + 14, r: y0 + r, f: Math.random() * 6.28, base: .5, puerta: true });
  }
  pon(15, 10, '·', '#ffd27a');
  // Diminutas macetas en la entrada
  pon(12, 10, '*', '#ff8fc0'); pon(12, 11, 'v', C.hoja); pon(12, 12, 'u', C.barro);
  pon(17, 10, '*', '#f5f5ef'); pon(17, 11, 'v', C.hoja); pon(17, 12, 'u', C.barro);
  // Línea del suelo y umbral
  for (let c = 4; c <= 25; c++) if (c !== 12 && c !== 17) pon(c, 12, '_', c === 14 || c === 15 ? '#8a6a3a' : C.est, .9);

  floreria = {
    x0, y0, est: [...mapa.values()], luz,
    ventanas: [[x0 + 9, y0 + 8.5], [x0 + 20, y0 + 8.5]], puerta: [x0 + 14.5, y0 + 10],
    chimenea: [x0 + 20, y0 - .5], caja: [x0, y0 - 1, x0 + 29, y0 + 12]
  };
  for (let c = x0 + 3; c <= x0 + 26; c++) if (c >= 0 && c < cols) ocupado[hz * cols + c] = 1;
}

/* ----- Cielo: estrellas finas con parpadeo orgánico y una vía láctea tenue ----- */
let via = null;
function construirCielo() {
  estrellas = [];
  via = { x: W * .38, y: H * .3, ang: -.5 };
  const sn = Math.sin(via.ang), cs = Math.cos(via.ang), [bc0, br0, bc1, br1] = floreria.caja;
  const tintes = ['#cfd8ff', '#cfd8ff', '#cfd8ff', '#fff1d6', '#a9c1ff'];
  for (let r = 0; r < hz - 1; r++) for (let c = 0; c < cols; c++) {
    const x = cx0(c), y = cy0(r);
    const d = Math.abs(-(x - via.x) * sn + (y - via.y) * cs) / (H * .11);
    let dens = .012 + .045 * Math.exp(-d * d);
    if (r > hz - 7) dens *= .5;
    const u0 = Math.random();
    if (u0 > dens * 1.5) continue;
    const extra = u0 > dens;                 // +50% de estrellas que solo salen con el jardín desbloqueado
    if (Math.hypot(x - lunaGeo.x, y - lunaGeo.y) < lunaGeo.R * 1.6) continue;
    if (c >= bc0 - 1 && c <= bc1 + 1 && r >= br0 - 1) continue;
    const u = Math.random();
    const k = u < .03 ? '✦' : u < .14 ? '+' : u < .45 ? '.' : '·';
    const b = k === '✦' ? .85 + Math.random() * .15 : k === '+' ? .5 + Math.random() * .35 : .18 + Math.pow(Math.random(), 1.5) * .6;
    estrellas.push({
      x, y, s: glifo(k, tintes[Math.random() * tintes.length | 0]), b, brillo: k === '✦', extra,
      v1: .5 + Math.random() * 1.7, v2: 1.7 + Math.random() * 2.4, f1: Math.random() * 6.28, f2: Math.random() * 6.28
    });
  }
}

/* ----- Pasto nocturno en tres capas de profundidad ----- */
const PASTO_CH = ['|', '/', '\\', "'", '.'];
const PASTO_PAL = [
  { base: ['#10203a', '#12263f', '#0e1c30'], hi: '#2e4d6e', amp: .6,  dens: .55, alfa: .75 },   // lejana: azul noche
  { base: ['#14322b', '#173a30', '#193c3d', '#122b33'], hi: '#2f5f57', amp: .9, dens: .68, alfa: .85 },  // media
  { base: ['#1b4732', '#205338', '#1a4239', '#25603f'], hi: '#3f8560', amp: 1.15, dens: .8, alfa: .95 }  // cercana: verde bosque
];
function construirPasto() {
  const lista = [], colores = [];
  const idx = col => { let k = colores.indexOf(col); if (k < 0) { k = colores.length; colores.push(col); } return k; };
  for (let r = hz; r < rows; r++) {
    const q = (r - hz) / Math.max(1, rows - 1 - hz);
    for (let c = 0; c < cols; c++) {
      if (ocupado[r * cols + c]) continue;
      const z = q + (Math.random() - .5) * .22;
      const capa = z < .2 ? 0 : z < .55 ? 1 : 2, P = PASTO_PAL[capa];
      if (Math.random() > P.dens * (.8 + .2 * q)) continue;
      lista.push([c, r, capa, idx(P.base[Math.random() * P.base.length | 0]), idx(P.hi),
                  (Math.random() - .5) * .9, P.alfa * (.72 + .28 * Math.random()), Math.random() < .5 ? 1 : 0]);
    }
  }
  const n = lista.length;
  pasto = {
    n, c: new Int16Array(n), r: new Int16Array(n), capa: new Uint8Array(n), col: new Int16Array(n),
    hi: new Int16Array(n), ph: new Float32Array(n), a: new Float32Array(n), alt: new Uint8Array(n),
    spr: new Int16Array(colores.length * PASTO_CH.length)
  };
  lista.forEach((e, i) => {
    pasto.c[i] = e[0]; pasto.r[i] = e[1]; pasto.capa[i] = e[2]; pasto.col[i] = e[3];
    pasto.hi[i] = e[4]; pasto.ph[i] = e[5]; pasto.a[i] = e[6]; pasto.alt[i] = e[7];
  });
  colores.forEach((col, k) => PASTO_CH.forEach((s, j) => { pasto.spr[k * PASTO_CH.length + j] = glifo(s, col); }));
}

/* ----- Capa fija: degradado del cielo, vía láctea, luna y florería ----- */
function pintarCapaFija() {
  capaFija.width = Math.round(W * dpr); capaFija.height = Math.round(H * dpr);
  const x = capaFija.getContext('2d'), yh = hz * ch;
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  let g = x.createLinearGradient(0, 0, 0, yh);
  g.addColorStop(0, '#020308'); g.addColorStop(.72, '#050a16'); g.addColorStop(1, '#0c1729');
  x.fillStyle = g; x.fillRect(0, 0, W, yh);
  g = x.createLinearGradient(0, yh, 0, H);
  g.addColorStop(0, '#07101a'); g.addColorStop(.25, '#04080d'); g.addColorStop(1, '#020405');
  x.fillStyle = g; x.fillRect(0, yh, W, H - yh);

  // Vía láctea apenas insinuada
  x.save(); x.translate(via.x, via.y); x.rotate(via.ang); x.scale(1, .16);
  g = x.createRadialGradient(0, 0, 0, 0, 0, Math.max(W, H) * .75);
  g.addColorStop(0, 'rgba(130,150,210,.075)'); g.addColorStop(1, 'rgba(130,150,210,0)');
  x.fillStyle = g; x.fillRect(-W * 2, -H * 5, W * 4, H * 10); x.restore();

  // Halo radial muy tenue de la luna + caracteres sombreados
  const L = lunaGeo;
  g = x.createRadialGradient(L.x, L.y, L.R * .6, L.x, L.y, L.R * 3.4);
  g.addColorStop(0, 'rgba(242,230,184,.085)'); g.addColorStop(1, 'rgba(242,230,184,0)');
  x.fillStyle = g; x.fillRect(L.x - L.R * 3.4, L.y - L.R * 3.4, L.R * 6.8, L.R * 6.8);
  for (const m of luna) { x.globalAlpha = m.a; letra(x, m.k, m.col, m.x, m.y); }
  x.globalAlpha = 1;

  // Silueta oscura de la florería (tapa el cielo) y sus caracteres
  const Fl = floreria, px = c => c * cw, py = r => r * ch;
  x.fillStyle = 'rgba(3,5,11,.92)';
  x.beginPath();
  x.moveTo(px(Fl.x0 + 15), py(Fl.y0 + 1));
  x.lineTo(px(Fl.x0 + 27), py(Fl.y0 + 7)); x.lineTo(px(Fl.x0 + 24.5), py(Fl.y0 + 7));
  x.lineTo(px(Fl.x0 + 24.5), py(Fl.y0 + 12.8)); x.lineTo(px(Fl.x0 + 5.5), py(Fl.y0 + 12.8));
  x.lineTo(px(Fl.x0 + 5.5), py(Fl.y0 + 7)); x.lineTo(px(Fl.x0 + 3), py(Fl.y0 + 7));
  x.closePath(); x.fill();
  x.fillRect(px(Fl.x0 + 19), py(Fl.y0 + .6), cw * 3, ch * 2.6);
  for (const e of Fl.est) { x.globalAlpha = e.a; letra(x, e.k, e.col, cx0(e.c), cy0(e.r)); }
  x.globalAlpha = 1;
}

/* ----- Dibujo por cuadro ----- */
function dibujarEstrellas(t, A, viv) {
  const hr = 7, hondo = .1 * viv;            // desbloqueado: titilan un poco más hondo
  for (const s of estrellas) {
    if (s.extra && viv <= 0) continue;
    const v = .5 + .5 * (.62 * Math.sin(t * s.v1 + s.f1) + .38 * Math.sin(t * s.v2 + s.f2));
    const a = A * s.b * (.3 - hondo + (.7 + hondo) * v) * (s.extra ? viv : 1);
    if (s.brillo) { jc.globalAlpha = sat(a * .45); jc.drawImage(haloFrio, s.x - hr, s.y - hr, hr * 2, hr * 2); }
    jc.globalAlpha = sat(a);
    dibujarGlifo(jc, s.s, s.x, s.y);
  }
}

function dibujarFloreria(t, A, dt) {
  const Fl = floreria;
  // Halos ámbar difuminados de ventanas, puerta y luz sobre el suelo
  jc.globalCompositeOperation = 'lighter';
  Fl.ventanas.forEach(([c, r], i) => {
    const fl = .82 + .18 * Math.sin(t * 2.7 + i * 2.1) * Math.sin(t * 1.3 + i);
    const R = cw * 9;
    jc.globalAlpha = sat(A * .3 * fl);
    jc.drawImage(haloCalido, c * cw - R, r * ch - R * .8, R * 2, R * 1.6);
  });
  const [pcx, pcy] = Fl.puerta, fl = .85 + .15 * Math.sin(t * 3.3);
  jc.globalAlpha = sat(A * .22 * fl);
  jc.drawImage(haloCalido, pcx * cw - cw * 5, pcy * ch - ch * 2.2, cw * 10, ch * 4.4);
  jc.globalAlpha = sat(A * .16 * fl);
  jc.drawImage(haloCalido, pcx * cw - cw * 12, (hz + .6) * ch - ch * 1.6, cw * 24, ch * 3.2);
  jc.globalCompositeOperation = 'source-over';

  // Caracteres de luz que titilan como velas: ':' -> '+' -> '*'
  for (const l of Fl.luz) {
    const v = sat(l.base + .16 * Math.sin(t * 2.3 + l.f) + .1 * Math.sin(t * 5.7 + l.f * 3));
    const k = l.puerta ? ':' : v > .8 ? '*' : v > .58 ? '+' : ':';
    jc.globalAlpha = sat(A * (.5 + .5 * v));
    letra(jc, k, v > .8 ? '#ffe2a3' : l.puerta ? '#e9a453' : '#ffc65a', cx0(l.c), cy0(l.r));
  }

  // Humo fino de la chimenea
  humoT += dt;
  while (humoT > .45) {
    humoT -= .45;
    if (humo.length < 16) humo.push({ x: Fl.chimenea[0] * cw + cw / 2 + (Math.random() - .5) * cw, y: Fl.chimenea[1] * ch,
      vx: cw * (.5 + Math.random() * .4), vy: -ch * (.7 + Math.random() * .3), e: 0, V: 3.5 + Math.random() * 1.5, f: Math.random() * 6.28 });
  }
  humo = humo.filter(h => (h.e += dt) < h.V);
  for (const h of humo) {
    h.x += (h.vx + Math.sin(h.e * 1.8 + h.f) * cw * .6) * dt; h.y += h.vy * dt;
    const f = h.e / h.V;
    jc.globalAlpha = sat(A * .3 * (1 - f) * sat(h.e * 2));
    letra(jc, rampa(.58 - f * .5), '#8d97ad', h.x, h.y);      // '~' se deshace en '.' al subir
  }
}

function dibujarPasto(t, A) {
  const P = pasto, NCH = PASTO_CH.length, t1 = t * 1.25, t2 = t * .53;
  const aw = atlas.sw, ah = atlas.sh, por = atlas.porFila, img = atlas.cv;
  const sw = aw / dpr, sh = ah / dpr, ox = cw / 2 - sw / 2, oy = ch / 2 - sh / 2;
  const AMP = [PASTO_PAL[0].amp, PASTO_PAL[1].amp, PASTO_PAL[2].amp];
  for (let i = 0; i < P.n; i++) {
    const c = P.c[i], r = P.r[i];
    if (ocupado[r * cols + c]) continue;
    // Dos ondas que viajan con el viento: una corta y una ráfaga larga
    const w = Math.sin(t1 - c * .16 + r * .09 + P.ph[i]) * .62 + Math.sin(t2 - c * .045 + r * .02) * .38;
    const capa = P.capa[i], inc = w * AMP[capa];
    let k;
    if (capa === 0) k = w > .3 ? 3 : 4;
    else if (inc > .45) k = 1; else if (inc < -.45) k = 2; else k = capa === 1 && P.alt[i] ? 3 : 0;
    const cresta = w > .74;                      // la luz de la luna se posa en la cresta de la ola
    const s = P.spr[(cresta ? P.hi[i] : P.col[i]) * NCH + k];
    jc.globalAlpha = sat(A * P.a[i] * (cresta ? 1.1 : .78 + .22 * w));
    jc.drawImage(img, (s % por) * aw, (s / por | 0) * ah, aw, ah, c * cw + ox, r * ch + oy, sw, sh);
  }
}

/* ----- Flores ASCII que brotan (tallo + corola de cada especie) ----- */
// Roles: p = pétalo, l = pétalo claro, d = anillo oscuro, c = centro
const ESPECIES = {
  gazania:     { f: [' .\\|/. ', '-=(o)=-', " '/|\\' "], r: [' lpppl ', 'ppdcdpp', ' lpppl '], d: '#8a3412', c: '#ffd27a' },
  rosa_blanca: { f: ['  .-.  ', ' ((·)) ', "  '-'  "], r: ['  lpl  ', ' pdcdp ', '  lpl  '], d: '#cfc6a8', c: '#efe0b0' },
  ranunculus:  { f: [' .:::. ', '(:(o):)', " ':::' "], r: [' lpppl ', 'pldcdlp', ' lpppl '], d: '#d4588f', c: '#cfe39a' },
  gerbera:     { f: [' \\\\|// ', '=-(*)-=', ' //|\\\\ '], r: [' ppppp ', 'lpdcdpl', ' ppppp '], d: '#6b3a12', c: '#ff9f1c' },
  rosa_roja:   { f: [' .-~-. ', '(((·)))', " '-.-' "], r: [' lpppl ', 'ppdcdpp', ' lpppl '], d: '#8a0f1c', c: '#ff7a86' }
};
const TALLO = '#3b8f4d', HOJA = '#58b06a';

function marcarFlor(i) {
  const b = blancos[i];
  if (!b) return;
  const m = (c, r) => { if (c >= 0 && c < cols && r >= 0 && r < rows) ocupado[r * cols + c] = 1; };
  for (let r = b.r - 1; r <= b.r + 1; r++) for (let c = b.c - 3; c <= b.c + 3; c++) m(c, r);
  for (let j = 0; j < ALTO_TALLO; j++) for (let c = b.c - 1; c <= b.c + 1; c++) m(c, b.r + 2 + j);
  m(b.c - 2, b.r + ALTO_TALLO); m(b.c + 2, b.r + ALTO_TALLO - 2);   // hojas izquierda y derecha
}

function florASCII(i, g, t, A) {
  const b = blancos[i], o = ORDEN[i], E = ESPECIES[o.k] || ESPECIES.gazania;
  const colores = { p: o.color, l: aclarar(o.color, .45), d: E.d, c: E.c };
  const vaiven = Math.sin(t * 1.6 + b.c * .35) * cw * .75 + Math.sin(t * .9 + b.c) * cw * .25;
  const yBase = cy0(b.r + 1 + ALTO_TALLO), yCen = cy0(b.r), x = cx0(b.c);
  const dx = y => vaiven * Math.pow(sat((yBase - y) / (yBase - yCen)), 1.3);   // la punta se mece más

  // Tallo que crece de abajo hacia arriba, con hojas "_\|/_"
  const crec = sat(g / .45), visibles = Math.ceil(crec * ALTO_TALLO);
  for (let j = 0; j < visibles; j++) {
    const r = b.r + 1 + ALTO_TALLO - j, y = cy0(r), xx = x + dx(y);
    jc.globalAlpha = sat(A * .95);
    letra(jc, '|', TALLO, xx, y);
    if (j === 1 && visibles > 2) { letra(jc, '\\', HOJA, xx - cw, y); letra(jc, '_', HOJA, xx - cw * 2, y); }
    if (j === 3 && visibles > 4) { letra(jc, '/', HOJA, xx + cw, y); letra(jc, '_', HOJA, xx + cw * 2, y); }
  }
  // Botón y floración desde el centro hacia afuera
  const xc = x + dx(yCen);
  if (g > .4 && g < .62) { jc.globalAlpha = sat(A * (g - .4) * 6); letra(jc, g < .52 ? '.' : 'o', o.color, xc, yCen); }
  const ab = sat((g - .55) / .45);
  if (ab <= 0) return;
  const R = cw * 7;
  let halo = .3 * ab;
  if (jardinDesbloqueado) halo *= 1 + .3 * Math.sin(t * 1.7 + i * 1.3) + (i === resaltada ? 1.1 : 0);
  jc.globalCompositeOperation = 'lighter';
  jc.globalAlpha = sat(A * halo);
  jc.drawImage(haloTinte(o.color), xc - R, yCen - R * .75, R * 2, R * 1.5);
  jc.globalCompositeOperation = 'source-over';
  for (let fy = 0; fy < 3; fy++) for (let fx = 0; fx < 7; fx++) {
    const s = E.f[fy][fx];
    if (s === ' ') continue;
    const dd = Math.hypot((fx - 3) * .5, fy - 1) / 1.8;
    const vis = sat((ab * 1.15 - dd) * 4);
    if (vis <= 0) continue;
    jc.globalAlpha = sat(A * vis);
    letra(jc, s, colores[E.r[fy][fx]], xc + (fx - 3) * cw, cy0(b.r + fy - 1));
  }
}
const cacheHalos = {};
function haloTinte(hex) {
  if (!cacheHalos[hex]) { const n = parseInt(hex.slice(1), 16); cacheHalos[hex] = crearHalo(`${n >> 16},${n >> 8 & 255},${n & 255}`); }
  return cacheHalos[hex];
}

/* ----- Estrella fugaz con estela de partículas ASCII ----- */
const COL_CHISPA = ['#ffad5a', '#ffd98c', '#fff6d8'];
const CH_CHISPA = '.·:+*';    // tramo fino de la RAMPA para la estela
// Suelta partículas a lo largo del tramo recorrido (sep: px entre chispas, k: intensidad)
function emitirChispas(x0, y0, x1, y1, sep, k, vMin, vRango, max) {
  const dx = x1 - x0, dy = y1 - y0, dist = Math.hypot(dx, dy);
  if (dist <= .5) return;
  const ux = dx / dist, uy = dy / dist, n = Math.min(max, Math.ceil(dist / sep));
  for (let j = 0; j < n && chispas.length < 320; j++) {
    const f = (j + Math.random()) / n, V = vMin + Math.random() * vRango;
    chispas.push({ x: x0 + dx * f + (Math.random() - .5) * 3, y: y0 + dy * f + (Math.random() - .5) * 3,
      vx: -ux * 10 + (Math.random() - .5) * 18, vy: -uy * 10 + (Math.random() - .5) * 18, v: V, V, k });
  }
}
function actualizarFugaz(ts, dt) {
  if (fug) {
    const k = Math.min(1, (ts - fug.t0) / fug.dur), q = k * k * (3 - 2 * k);
    const hx = fug.x0 + (fug.x1 - fug.x0) * q, hy = fug.y0 + (fug.y1 - fug.y0) * q;
    emitirChispas(fug.px, fug.py, hx, hy, 3, 1, .45, .7, 16);
    fug.px = hx; fug.py = hy;
    fug.hx = hx; fug.hy = hy;
    if (k >= 1) { fug = null; mostrarEstrella(); }
  }
  // Partículas: nacen como '*' y recorren la rampa hasta '·' mientras viran a ámbar
  chispas = chispas.filter(p => (p.v -= dt) > 0);
  for (const p of chispas) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 12 * dt; p.vx *= .985;
    const f = p.v / p.V;
    jc.globalAlpha = sat(Math.pow(f, 1.2) * jAlpha * p.k);
    letra(jc, CH_CHISPA[Math.min(4, f * 5 | 0)], COL_CHISPA[Math.min(2, f * 3 | 0)], p.x, p.y);
  }
  if (fug && fug.hx !== undefined) {
    jc.globalCompositeOperation = 'lighter';
    jc.globalAlpha = 1; jc.drawImage(haloCalido, fug.hx - 16, fug.hy - 16, 32, 32);
    jc.globalAlpha = .9; jc.drawImage(haloFrio, fug.hx - 7, fug.hy - 7, 14, 14);
    jc.globalCompositeOperation = 'source-over';
    jc.globalAlpha = 1; letra(jc, '✦', '#fffbe6', fug.hx, fug.hy);
  }
}

/* ----- Jardín desbloqueado: luciérnagas y estrellas fugaces al azar ----- */
function construirLuciernagas() {
  const yMin = (hz - 4) * ch, yMax = H - ch * 2;
  luciernagas = Array.from({ length: 12 }, (_, i) => ({
    x: .06 + Math.random() * .88, y: yMin + Math.random() * Math.max(1, yMax - yMin),
    ax: 14 + Math.random() * 26, ay: 8 + Math.random() * 16,
    fx: .18 + Math.random() * .3, fy: .23 + Math.random() * .35, f: Math.random() * 6.28,
    pulso: .7 + Math.random() * .9, fase: Math.random() * 6.28, orden: (i + .5) / 12
  }));
}
function dibujarLuciernagas(t, A, viv) {
  jc.globalCompositeOperation = 'lighter';
  for (const l of luciernagas) {
    const ap = sat((viv - l.orden * .7) * 3.5);                         // aparecen de una en una
    if (ap <= 0) continue;
    const x = l.x * W + Math.sin(t * l.fx + l.f) * l.ax + Math.sin(t * l.fx * 2.3 + l.f * 2) * l.ax * .3;
    const y = l.y + Math.sin(t * l.fy + l.f * 1.7) * l.ay;
    const b = Math.pow(Math.max(0, Math.sin(t * l.pulso + l.fase)), 3);  // se encienden y apagan con calma
    const a = A * ap * (.12 + .88 * b);
    jc.globalAlpha = sat(a * .7); jc.drawImage(haloLuz, x - 9, y - 9, 18, 18);
    jc.globalAlpha = sat(a); letra(jc, '·', '#f2ffb8', x, y);
  }
  jc.globalCompositeOperation = 'source-over';
}
function fugacesDecorativas(ts, dt, viv) {
  const libre = viv > .5 && jAlpha > .6 && !flowerCanvas.classList.contains('on') && !fug;
  if (libre && ts > proximaDeco) {
    if (proximaDeco) {                       // la primera vez solo se agenda
      const dir = Math.random() < .5 ? 1 : -1, ang = .32 + Math.random() * .3, vel = 360 + Math.random() * 180;
      const x = W * (.12 + Math.random() * .76), y = H * (.04 + Math.random() * .2);
      const vx = Math.cos(ang) * vel * dir, vy = Math.sin(ang) * vel;
      const V = Math.min(.8 + Math.random() * .5, Math.max(.3, (hz * ch * .8 - y) / vy));   // nunca baja al pasto
      fugacesDeco.push({ x, y, vx, vy, e: 0, V });
    }
    proximaDeco = ts + 5000 + Math.random() * 8000;   // una cada 5–13 s
  }
  fugacesDeco = fugacesDeco.filter(f => (f.e += dt) < f.V);
  for (const f of fugacesDeco) {
    const x0 = f.x, y0 = f.y, k = Math.sin(Math.PI * f.e / f.V);       // nace, brilla y se apaga
    f.x += f.vx * dt; f.y += f.vy * dt;
    emitirChispas(x0, y0, f.x, f.y, 5, .75 * k, .3, .45, 8);
    jc.globalCompositeOperation = 'lighter';
    jc.globalAlpha = sat(k * .8 * jAlpha); jc.drawImage(haloCalido, f.x - 10, f.y - 10, 20, 20);
    jc.globalCompositeOperation = 'source-over';
    jc.globalAlpha = sat(k * jAlpha); letra(jc, '*', '#fffbe6', f.x, f.y);
  }
}

/* ----- Bucle principal del jardín ----- */
function pintarJardin(ts) {
  requestAnimationFrame(pintarJardin);
  // Detrás de la flor (velo oscuro) el jardín se actualiza a 20 fps para ahorrar batería
  if (flowerCanvas.classList.contains('on') && !fug && !chispas.length && (++saltoJ % 3)) return;
  const t = (ts - t0) / 1000, dt = Math.min(.05, Math.max(0, (ts - ultJ) / 1000)); ultJ = ts;
  jAlpha += (jMeta - jAlpha) * (1 - Math.exp(-dt * 2.4));

  jc.setTransform(dpr, 0, 0, dpr, 0, 0);
  jc.globalAlpha = 1; jc.fillStyle = '#000'; jc.fillRect(0, 0, W, H);

  // Apertura: negro total con una sola estrella; zoom-out de 3 s (de 6x a 1x) que revela el jardín
  const p = Math.min(1, t / 3), e = 1 - Math.pow(1 - p, 3), s = 1 + (1 - e) * 5;
  const A = sat((t - .45) / 1.8) * jAlpha, viv = vivo(ts);

  jc.save();
  jc.translate(W / 2, H / 2); jc.scale(s, s); jc.translate(-W / 2, -H / 2);
  if (A > .004) {
    jc.globalAlpha = A; jc.drawImage(capaFija, 0, 0, W, H);
    dibujarEstrellas(t, A, viv);
    dibujarFloreria(t, A, dt);
    dibujarPasto(t, A);
    for (const pl of plantadas) florASCII(pl.i, Math.min(1, (ts - pl.t) / 2400), t, A);
    if (viv > 0) dibujarLuciernagas(t, A, viv);
  }
  // Estrella inicial: se queda como la más brillante del cielo
  jc.globalAlpha = sat(jAlpha);
  const tam = Math.max(18, fs * 2.6) * (1 + .08 * Math.sin(t * 2));
  jc.drawImage(haloCalido, W / 2 - tam * 1.3, H / 2 - tam * 1.3, tam * 2.6, tam * 2.6);
  jc.font = `${tam}px ${FUENTE}`; jc.textAlign = 'center'; jc.textBaseline = 'middle';
  jc.fillStyle = '#fff6c8'; jc.shadowColor = '#ffe9a0'; jc.shadowBlur = 16;
  jc.fillText('✦', W / 2, H / 2); jc.shadowBlur = 0;
  jc.restore();

  fugacesDecorativas(ts, dt, viv);
  actualizarFugaz(ts, dt);
  jc.globalAlpha = 1;
}

/* =====================================================================
   FLUJO: ESTRELLAS Y CARTAS
   ===================================================================== */
function posEstrella() {
  const b = blancos[paso], el = $('estrella');
  if (!b) return;
  el.style.left = (b.c * cw + cw / 2) + 'px'; el.style.top = (b.r * ch + ch / 2) + 'px';
}
function lanzarEstrella() {
  if (!blancos[paso]) return;
  const b = blancos[paso], x1 = b.c * cw + cw / 2, y1 = b.r * ch + ch / 2;
  const x0 = Math.max(20, Math.min(W - 20, x1 + (Math.random() - .5) * W * .7));
  fug = { x0, y0: -30, x1, y1, px: x0, py: -30, t0: performance.now(), dur: 1500 };
}
function mostrarEstrella() { posEstrella(); $('estrella').classList.add('on'); }
function actualizarContador() { $('progreso').textContent = `${paso} / 5 estrellas descubiertas`; }

$('estrella').onclick = () => {
  if (!datos) return aviso('No se pudo cargar puntos_flores.json. Abre el sitio con un servidor local o súbelo a Netlify.', 6000);
  $('estrella').classList.remove('on');
  $('cartaImg').src = ORDEN[paso].carta;
  $('modal').classList.add('on');
  activarFlor(ORDEN[paso].k, false);      // ¡la flor empieza a formarse detrás del modal!
};
$('btnCerrar').onclick = () => { $('modal').classList.remove('on'); $('accRegresar').classList.add('on'); };
$('btnRegresar').onclick = () => {
  $('accRegresar').classList.remove('on');
  desactivarFlor();
  if (revisita >= 0) {                       // jardín desbloqueado: solo se vuelve al jardín
    setTimeout(() => {
      revisita = -1; $('accRegresar').classList.remove('revisita');
      $('btnCelebrar').classList.add('on'); mostrarFloresJardin(true);
    }, 900);
    return;
  }
  setTimeout(() => {
    plantadas.push({ i: paso, t: performance.now() });   // brota la flor ASCII
    marcarFlor(paso);                                     // el pasto le deja espacio
    paso++; actualizarContador();
    if (paso < 5) setTimeout(lanzarEstrella, 1200);
    else setTimeout(() => $('btnCelebrar').classList.add('on'), 1800);
  }, 900);
};

/* ----- Gran final ----- */
$('btnCelebrar').onclick = () => {
  $('btnCelebrar').classList.remove('on');
  mostrarFloresJardin(false);
  ramoVisto = true;                          // al volver, el jardín queda desbloqueado
  jMeta = 0; $('progreso').classList.add('off');
  activarFlor('ramo_final', true);
  setTimeout(() => { $('titulo').classList.add('on'); $('accFinal').classList.add('on'); }, 2200);
};
$('btnVolver').onclick = () => {
  $('titulo').classList.remove('on'); $('accFinal').classList.remove('on');
  desactivarFlor(); jMeta = 1; $('progreso').classList.remove('off');
  const primeraVez = ramoVisto && !jardinDesbloqueado;
  if (primeraVez) { jardinDesbloqueado = true; desbloqueoT0 = performance.now(); }
  $('btnCelebrar').textContent = 'Ver Regalo';
  setTimeout(() => {
    $('btnCelebrar').classList.add('on'); mostrarFloresJardin(true);
    if (primeraVez) aviso('Toca cualquier flor del jardín para volver a verla 🌸', 5000, true);
  }, 1200);
};

/* ----- Jardín desbloqueado: las 5 flores ASCII se vuelven tocables ----- */
const botonesFlor = [...document.querySelectorAll('.florJardin')];
botonesFlor.forEach((el, i) => {
  const n = parseInt(ORDEN[i].color.slice(1), 16);
  el.style.setProperty('--brillo', `rgba(${n >> 16},${n >> 8 & 255},${n & 255},.45)`);
  el.setAttribute('aria-label', `Ver de nuevo: ${ORDEN[i].nombre}`);
  el.addEventListener('pointerenter', () => { resaltada = i; });
  el.addEventListener('pointerleave', () => { if (resaltada === i) resaltada = -1; });
  el.addEventListener('focus', () => { resaltada = i; });
  el.addEventListener('blur', () => { if (resaltada === i) resaltada = -1; });
  el.onclick = () => revisitarFlor(i);
});
// Cada botón cubre corola + tallo (mínimo 52x52 px) y sigue al jardín cuando cambia el tamaño
function posicionarFloresJardin() {
  document.querySelectorAll('.florJardin').forEach((el, i) => {
    const b = blancos[i];
    if (!b) return;
    const top = cy0(b.r - 1) - ch * .5 - 6;
    el.style.left = cx0(b.c) + 'px'; el.style.top = top + 'px';
    el.style.width = Math.max(52, cw * 9) + 'px';
    el.style.height = Math.max(52, (ALTO_TALLO + 3) * ch + 12) + 'px';
    el.style.setProperty('--yc', (cy0(b.r) - top) + 'px');
  });
}
function mostrarFloresJardin(on) {
  $('floresJardin').classList.toggle('on', on && jardinDesbloqueado);
  if (!on) resaltada = -1;
}
function revisitarFlor(i) {
  if (revisita >= 0 || !datos) return;
  revisita = i;
  mostrarFloresJardin(false);
  $('btnCelebrar').classList.remove('on');
  $('accRegresar').classList.add('revisita');          // muestra "Leer carta"
  activarFlor(ORDEN[i].k, false);
  setTimeout(() => { if (revisita === i) $('accRegresar').classList.add('on'); }, 900);
}
$('btnLeer').onclick = () => {
  if (revisita < 0) return;
  $('accRegresar').classList.remove('on');
  $('cartaImg').src = ORDEN[revisita].carta;
  $('modal').classList.add('on');                     // "Cerrar carta" regresa a la flor 3D
};

/* =====================================================================
   CAPA 2 · FLOR 3D EN WEBGL
   ---------------------------------------------------------------------
   Cada vértice lleva 17 floats (los tres búferes comparten el formato):
     aTgt  (3)  posición final en la flor
     aIni  (3)  posición dispersa de partida
     aCol  (3)  color 0..1
     aAnim (4)  retardo, velocidad, semilla, t (0 raíz / 1 punta del pelito)
     aOff  (3)  vector raíz -> punta (solo pelitos; 0 en puntos e hilos)
     aTipo (1)  borde: 0 interior · 1 silueta exterior · 2 pliegue interno
   El ensamblaje y la brisa se calculan en el vertex shader, así que
   puntos, pelitos e hilos se mueven exactamente igual y nunca se separan.
   ===================================================================== */
const F = 17, PASO_VTX = F * 4;
const ATRIB = { aTgt: 0, aIni: 1, aCol: 2, aAnim: 3, aOff: 4, aTipo: 5, aD: 0, aPos: 0 };

/* ----- Geometría: se construye una vez por flor y se guarda ----- */
const cacheGeo = {};
function geometria(clave) {
  if (!cacheGeo[clave]) {
    if (!datos || !datos[clave]) throw new Error(`Falta "${clave}" en puntos_flores.json`);
    cacheGeo[clave] = construirGeometria(datos[clave].puntos);
  }
  return cacheGeo[clave];
}

function construirGeometria(lista) {
  const n = lista.length;
  const T = new Float32Array(n * 3), I = new Float32Array(n * 3);
  const C = new Float32Array(n * 3), A = new Float32Array(n * 3), Ti = new Uint8Array(n);
  const bordes = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (let i = 0; i < n; i++) {
    const p = lista[i], j = i * 3;
    const x = p[0] * ESCALA_ENTEROS, y = FLIP_Y * p[1] * ESCALA_ENTEROS, z = p[2] * ESCALA_ENTEROS * ESCALA_Z;
    T[j] = x; T[j + 1] = y; T[j + 2] = z;
    C[j] = p[3] / 255; C[j + 1] = p[4] / 255; C[j + 2] = p[5] / 255;
    Ti[i] = p[6] === 1 || p[6] === 2 ? p[6] : 0;
    if (Ti[i] === 1) bordes.push(i);          // solo la silueta exterior lleva pelitos
    // Punto de partida: disperso en una esfera amplia
    const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), R = .9 + Math.random() * 1.1;
    I[j] = R * Math.sin(b) * Math.cos(a); I[j + 1] = R * Math.cos(b) * 1.2; I[j + 2] = R * Math.sin(b) * Math.sin(a) * .8;
    // Retardo, velocidad y semilla propios de cada partícula
    A[j] = Math.random() * .9; A[j + 1] = 1.1 + Math.random() * 2.2; A[j + 2] = Math.random();
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }

  // Escribe un vértice v tomando la partícula i como raíz
  function vert(dst, v, i, r, g, b, t, ox, oy, oz) {
    const o = v * F, j = i * 3;
    dst[o] = T[j]; dst[o + 1] = T[j + 1]; dst[o + 2] = T[j + 2];
    dst[o + 3] = I[j]; dst[o + 4] = I[j + 1]; dst[o + 5] = I[j + 2];
    dst[o + 6] = r; dst[o + 7] = g; dst[o + 8] = b;
    dst[o + 9] = A[j]; dst[o + 10] = A[j + 1]; dst[o + 11] = A[j + 2]; dst[o + 12] = t;
    dst[o + 13] = ox; dst[o + 14] = oy; dst[o + 15] = oz;
    dst[o + 16] = Ti[i];
  }

  /* 1) Búfer principal de puntos */
  const vPuntos = new Float32Array(n * F);
  for (let i = 0; i < n; i++) vert(vPuntos, i, i, C[i * 3], C[i * 3 + 1], C[i * 3 + 2], 0, 0, 0, 0);

  /* Rejilla espacial (orden por conteo) para buscar vecinos rápido */
  const G = .05;
  const nx = Math.max(1, Math.ceil((maxX - minX) / G) + 1);
  const ny = Math.max(1, Math.ceil((maxY - minY) / G) + 1);
  const nz = Math.max(1, Math.ceil((maxZ - minZ) / G) + 1);
  const nC = nx * ny * nz;
  const inicio = new Int32Array(nC + 1), celda = new Int32Array(n);
  const sx = new Float32Array(nC), sy = new Float32Array(nC), sz = new Float32Array(nC);
  for (let i = 0; i < n; i++) {
    const j = i * 3;
    const cx = Math.min(nx - 1, (T[j] - minX) / G | 0);
    const cy = Math.min(ny - 1, (T[j + 1] - minY) / G | 0);
    const cz = Math.min(nz - 1, (T[j + 2] - minZ) / G | 0);
    const id = (cz * ny + cy) * nx + cx;
    celda[i] = id; inicio[id + 1]++;
    sx[id] += T[j]; sy[id] += T[j + 1]; sz[id] += T[j + 2];
  }
  for (let c = 0; c < nC; c++) inicio[c + 1] += inicio[c];
  const cursor = inicio.slice(0, nC), orden = new Int32Array(n);
  for (let i = 0; i < n; i++) orden[cursor[celda[i]]++] = i;

  // Recorre las 27 celdas alrededor de la partícula i
  function vecinas(i, fn) {
    const id = celda[i], cx = id % nx, cy = (id / nx | 0) % ny, cz = id / (nx * ny) | 0;
    for (let z = Math.max(0, cz - 1); z <= Math.min(nz - 1, cz + 1); z++)
      for (let y = Math.max(0, cy - 1); y <= Math.min(ny - 1, cy + 1); y++)
        for (let x = Math.max(0, cx - 1); x <= Math.min(nx - 1, cx + 1); x++) fn((z * ny + y) * nx + x);
  }

  /* 2) Pelitos aterciopelados (HAIR): uno por cada punto de la silueta exterior (borde = 1) */
  let gx = 0, gy = 0, gz = 0;
  for (const i of bordes) { gx += T[i * 3]; gy += T[i * 3 + 1]; gz += T[i * 3 + 2]; }
  if (bordes.length) { gx /= bordes.length; gy /= bordes.length; gz /= bordes.length; }
  const vPelos = new Float32Array(bordes.length * 2 * F);
  let nPelos = 0;
  for (const i of bordes) {
    const j = i * 3, px = T[j], py = T[j + 1], pz = T[j + 2];
    // Dirección radial desde el centro de la flor (sobre todo en el plano XY)
    let rx = px - gx, ry = py - gy, rz = (pz - gz) * .4;
    let l = Math.hypot(rx, ry, rz);
    if (l < 1e-6) { rx = Math.random() - .5; ry = Math.random() - .5; rz = 0; l = Math.hypot(rx, ry) || 1; }
    rx /= l; ry /= l; rz /= l;
    // Normal local del contorno: del centroide de los vecinos hacia el punto
    let qx = 0, qy = 0, qz = 0, qn = 0;
    vecinas(i, c => {
      const k = inicio[c + 1] - inicio[c];
      if (k) { qx += sx[c]; qy += sy[c]; qz += sz[c]; qn += k; }
    });
    let mx = 0, my = 0, mz = 0;
    if (qn > 1) {
      mx = px - qx / qn; my = py - qy / qn; mz = (pz - qz / qn) * .4;
      const lm = Math.hypot(mx, my, mz);
      if (lm > 1e-5) { mx /= lm; my /= lm; mz /= lm; } else { mx = my = mz = 0; }
    }
    // Mezcla radial + contorno + jitter orgánico
    let dx = rx * .6 + mx * .4 + (Math.random() - .5) * .45;
    let dy = ry * .6 + my * .4 + (Math.random() - .5) * .45;
    let dz = rz * .6 + mz * .4 + (Math.random() - .5) * .2;
    const ld = Math.hypot(dx, dy, dz) || 1;
    const largo = PELO_MIN + Math.random() * (PELO_MAX - PELO_MIN);
    dx = dx / ld * largo; dy = dy / ld * largo; dz = dz / ld * largo;
    // Color más claro y luminoso que el pétalo
    const r = Math.min(1, C[j] * .7 + .32), g = Math.min(1, C[j + 1] * .7 + .3), b = Math.min(1, C[j + 2] * .7 + .28);
    vert(vPelos, nPelos++, i, r, g, b, 0, 0, 0, 0);
    vert(vPelos, nPelos++, i, r, g, b, 1, dx, dy, dz);
  }

  /* 3) Hilos de constelación (CONN): pares de puntos cercanos */
  const vHilos = new Float32Array(NUM_HILOS * 2 * F);
  const usados = new Set(), dMin2 = .03 * .03, dMax2 = .085 * .085;
  let nHilos = 0;
  for (let k = 0; k < NUM_HILOS * 14 && nHilos < NUM_HILOS && n > 1; k++) {
    const i = Math.random() * n | 0, j = i * 3;
    let elegido = -1, vistos = 0;
    vecinas(i, c => {
      for (let q = inicio[c]; q < inicio[c + 1]; q++) {
        const m = orden[q];
        if (m === i) continue;
        const dx = T[j] - T[m * 3], dy = T[j + 1] - T[m * 3 + 1], dz = T[j + 2] - T[m * 3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > dMin2 && d2 < dMax2 && Math.random() * ++vistos < 1) elegido = m;
      }
    });
    if (elegido < 0) continue;
    const clave = i < elegido ? i * n + elegido : elegido * n + i;
    if (usados.has(clave)) continue;
    usados.add(clave);
    const e3 = elegido * 3;
    vert(vHilos, nHilos * 2, i, C[j], C[j + 1], C[j + 2], 0, 0, 0, 0);
    vert(vHilos, nHilos * 2 + 1, elegido, C[e3], C[e3 + 1], C[e3 + 2], 0, 0, 0, 0);
    nHilos++;
  }

  return {
    n,
    puntos: vPuntos,
    pelos: vPelos, nPelos,
    hilos: vHilos.subarray(0, nHilos * 2 * F), nHilos: nHilos * 2,
    brillo: Math.min(1, Math.max(.42, Math.sqrt(14000 / n)))  // nubes más densas brillan menos por punto
  };
}

/* ----- Shaders ----- */
const VS_FLOR = `
precision highp float;
attribute vec3 aTgt;
attribute vec3 aIni;
attribute vec3 aCol;
attribute vec4 aAnim;   // x: retardo  y: velocidad  z: semilla  w: 0 raíz / 1 punta
attribute vec3 aOff;    // raíz -> punta del pelito
attribute float aTipo;  // 0 interior · 1 silueta · 2 pliegue interno

uniform float uEnsamble;  // segundos desde que se activó la flor
uniform float uTime;      // reloj de la brisa
uniform vec3  uFrec;      // frecuencias: onda 1, onda 2, titileo
uniform float uViento;    // intensidad global de la brisa
uniform vec2  uRot;       // x: giro en Y   y: inclinación en X (ya acotados a ±0.22)
uniform vec2  uRes;       // tamaño del búfer en píxeles reales
uniform vec2  uCentro;    // centro de la flor en píxeles reales
uniform float uTam;       // tamaño de la flor en píxeles reales
uniform float uDpr;
uniform float uAlfa;      // opacidad base del búfer
uniform float uModo;      // 0 puntos · 1 pelitos · 2 hilos
uniform float uEscalaPunto;   // 1.15 flores · 0.75 ramo de alta densidad
uniform float uTamMin;        // límites del punto en px reales
uniform float uTamMax;
uniform float uLargoPelo;     // largo relativo de los pelitos

varying vec3 vCol;
varying float vAlfa;
varying float vPliegue;

// Viaje desde la posición dispersa hasta la flor, en espiral suave
vec3 ensamblar(out float f) {
  float tt = max(0.0, uEnsamble - aAnim.x);
  f = exp(-aAnim.y * tt);
  vec3 d = aIni - aTgt;
  float giro = f * f * (1.4 + aAnim.z * 1.6) * (aAnim.z < 0.5 ? -1.0 : 1.0);
  float cg = cos(giro), sg = sin(giro);
  d = vec3(d.x * cg - d.z * sg, d.y, d.x * sg + d.z * cg);
  return aTgt + d * f;
}

// Brisa: la base/tallo queda anclada y las puntas de los pétalos se mecen
vec3 brisa(vec3 p) {
  float flex = clamp(0.55 - p.y, 0.0, 1.0);
  float r = length(p.xy);
  float a1 = uTime * uFrec.x + p.y * 3.1 + r * 6.0;
  float a2 = uTime * uFrec.y - p.x * 4.3 + r * 4.2 + 1.9;
  float o1 = sin(a1), o2 = sin(a2), c1 = cos(a1), c2 = cos(a2);
  vec3 d;
  d.x = 0.014 * o1 + 0.008 * o2 + 0.012 * sin(uTime * uFrec.y + 0.4);
  d.y = 0.005 * c2 - 0.004 * o1;
  d.z = 0.012 * c1 + 0.007 * o2;
  return d * flex * uViento;
}

void main() {
  float f;
  vec3 raiz = ensamblar(f);
  float llegada = 1.0 - smoothstep(0.0, 0.3, f);          // 0 en vuelo · 1 al llegar
  raiz.y += sin(uTime * uFrec.z + aAnim.z * 40.0) * 0.0035;  // titileo vivo

  // La misma deformación para puntos, pelitos e hilos (evaluada en la raíz)
  vec3 p = raiz + brisa(raiz);
  float aleteo = 1.0 + 0.25 * sin(uTime * uFrec.z + aAnim.z * 23.0) * aAnim.w;
  p += aOff * llegada * aleteo * uLargoPelo;

  // Rotación acotada + perspectiva
  float a = cos(uRot.x), b = sin(uRot.x), c = cos(uRot.y), d = sin(uRot.y);
  float x1 = p.x * a + p.z * b;
  float z1 = -p.x * b + p.z * a;
  float y1 = p.y * c - z1 * d;
  float z2 = p.y * d + z1 * c;
  float s = 2.4 / (2.4 - z2);
  vec2 px = uCentro + vec2(x1, y1) * s * uTam;
  gl_Position = vec4(px.x / uRes.x * 2.0 - 1.0, 1.0 - px.y / uRes.y * 2.0, 0.0, 1.0);

  // Pliegue interno (borde = 2): punto un poco más fino, nítido y brillante
  float pliegue = step(1.5, aTipo) * step(uModo, 0.5);
  vPliegue = pliegue;

  // Tamaño fino adaptativo según dpr y profundidad: ≈2.1–3.45 px (flores) · 1.6–2.5 px (ramo)
  float base = (1.5 + 0.55 * uDpr) * (0.85 + 0.3 * fract(aAnim.z * 7.13));
  gl_PointSize = clamp(base * s * uEscalaPunto * mix(1.0, 0.9, pliegue), uTamMin, uTamMax);

  float prof = clamp(0.62 + z2 * 0.9, 0.35, 1.0);
  vAlfa = uAlfa * prof * mix(1.0, 0.4, aAnim.w) * mix(1.0, 1.3, pliegue);
  vAlfa *= uModo > 0.5 ? llegada : mix(0.7, 1.0, llegada);
  vCol = aCol;
}`;

const FS_PUNTOS = `
precision mediump float;
varying vec3 vCol;
varying float vAlfa;
varying float vPliegue;
uniform float uGanancia;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q);
  if (d > 0.5) discard;
  // Interior: núcleo brillante con caída suave · Pliegue: borde más duro y núcleo más concentrado
  float nucleo = exp(-d * d * mix(12.0, 22.0, vPliegue));
  float borde = 1.0 - smoothstep(mix(0.3, 0.4, vPliegue), 0.5, d);
  float perfil = mix(0.42 + 0.58 * nucleo, 0.28 + 0.92 * nucleo, vPliegue);
  float a = vAlfa * borde * perfil * uGanancia;
  // Contraste del pliegue: color más saturado y algo más luminoso
  float l = dot(vCol, vec3(0.299, 0.587, 0.114));
  vec3 col = mix(vCol, clamp(mix(vec3(l), vCol, 1.35) * 1.12, 0.0, 1.0), vPliegue);
  gl_FragColor = vec4(col * (1.0 + 0.3 * nucleo) * a, a);
}`;

const FS_LINEAS = `
precision mediump float;
varying vec3 vCol;
varying float vAlfa;
uniform float uGanancia;
void main() {
  float a = vAlfa * uGanancia;
  gl_FragColor = vec4(vCol * a, a);
}`;

const VS_DEST = `
precision highp float;
attribute vec4 aD;    // x, y (px reales), alfa, largo del brazo (px reales)
uniform vec2 uRes;
varying float vA;
void main() {
  gl_Position = vec4(aD.x / uRes.x * 2.0 - 1.0, 1.0 - aD.y / uRes.y * 2.0, 0.0, 1.0);
  gl_PointSize = aD.w * 2.0 + 3.0;
  vA = aD.z;
}`;

const FS_DEST = `
precision mediump float;
varying float vA;
uniform float uGanancia;
void main() {
  vec2 c = (gl_PointCoord - 0.5) * 2.0;
  float h = (1.0 - smoothstep(0.0, 1.0, abs(c.x))) * exp(-c.y * c.y * 120.0);
  float v = (1.0 - smoothstep(0.0, 1.0, abs(c.y))) * exp(-c.x * c.x * 120.0);
  float n = exp(-dot(c, c) * 40.0);
  float a = clamp(max(h, v) + n, 0.0, 1.0) * vA * uGanancia;
  gl_FragColor = vec4(vec3(1.0, 0.953, 0.784) * a, a);
}`;

const VS_PANTALLA = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FS_REDUCIR = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb
         + texture2D(uTex, vUv + uTexel * vec2( 1.0, -1.0)).rgb
         + texture2D(uTex, vUv + uTexel * vec2(-1.0,  1.0)).rgb
         + texture2D(uTex, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;

const FS_DIFUMINAR = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uPaso;
void main() {
  vec3 c = texture2D(uTex, vUv).rgb * 0.227027;
  c += texture2D(uTex, vUv + uPaso * 1.3846154).rgb * 0.3162162;
  c += texture2D(uTex, vUv - uPaso * 1.3846154).rgb * 0.3162162;
  c += texture2D(uTex, vUv + uPaso * 3.2307692).rgb * 0.0702703;
  c += texture2D(uTex, vUv - uPaso * 3.2307692).rgb * 0.0702703;
  gl_FragColor = vec4(c, 1.0);
}`;

// Composición final: halo atenuado en colores claros + tono suave + alfa recto (premultipliedAlpha: false)
const FS_FINAL = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uEscena;
uniform sampler2D uHalo;
uniform float uHaloFuerza;
uniform float uReduccion;
uniform float uExpo;
uniform float uPendiente;   // pendiente del tramo lineal
uniform float uRodilla;     // valor donde empieza el hombro
void main() {
  vec3 h = texture2D(uHalo, vUv).rgb;
  // Claridad del color (independiente de la intensidad): blanco/amarillo/rosa ~1, rojo profundo ~0.3
  float m = max(h.r, max(h.g, h.b));
  float claridad = m > 0.0001 ? dot(h, vec3(0.2126, 0.7152, 0.0722)) / m : 0.0;
  float k = 1.0 - uReduccion * smoothstep(0.45, 0.65, claridad);
  vec3 c = (texture2D(uEscena, vUv).rgb + h * uHaloFuerza * k) * uExpo;
  // Tono suave: lineal hasta la rodilla y luego un hombro exponencial continuo (misma pendiente) hacia 1
  float tope = uPendiente * uRodilla;
  vec3 hombro = 1.0 - (1.0 - tope) * exp(-uPendiente * (c - uRodilla) / (1.0 - tope));
  c = mix(c * uPendiente, hombro, step(uRodilla, c));
  float a = max(c.r, max(c.g, c.b));
  if (a < 0.002) { gl_FragColor = vec4(0.0); return; }
  gl_FragColor = vec4(c / a, a);
}`;

/* ----- Utilidades WebGL ----- */
function compilar(gl, tipo, src) {
  const s = gl.createShader(tipo);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
  return s;
}
function programa(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compilar(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compilar(gl, gl.FRAGMENT_SHADER, fs));
  for (const nombre in ATRIB) gl.bindAttribLocation(p, ATRIB[nombre], nombre);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Programa: ' + gl.getProgramInfoLog(p));
  const u = {}, nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nu; i++) { const nombre = gl.getActiveUniform(p, i).name; u[nombre] = gl.getUniformLocation(p, nombre); }
  return { p, u };
}
function crearDestino(gl, w, h, viejo) {
  if (viejo) { gl.deleteTexture(viejo.tex); gl.deleteFramebuffer(viejo.fb); }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fb, w, h };
}

// Destellos suaves alrededor del ramo (m entero => bucle limpio en el GIF)
const DEST = Array.from({ length: 40 }, () => ({
  a: Math.random() * 6.283, r: .38 + Math.random() * .42,
  ph: Math.random() * 6.283, m: 2 + Math.floor(Math.random() * 4), z: 3 + Math.random() * 4
}));
function datosDestellos(arr, cx, cy, tam, fase, esc) {
  let k = 0;
  for (const s of DEST) {
    arr[k++] = (cx + Math.cos(s.a) * s.r * tam) * esc;
    arr[k++] = (cy + Math.sin(s.a) * s.r * tam * 1.1) * esc;
    arr[k++] = Math.pow(Math.max(0, Math.sin(fase * s.m + s.ph)), 2) * .9;
    arr[k++] = s.z * esc;
  }
}

/* ----- Motor: dibuja una geometría en su propio canvas WebGL ----- */
class MotorFlor {
  constructor(canvas) {
    this.canvas = canvas;
    this.opciones = { alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true,
                      antialias: false, depth: false, stencil: false };
    this.ok = false; this.geo = null; this.css = null;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.ok = false; });
    canvas.addEventListener('webglcontextrestored', () => this.iniciar());
    this.iniciar();
  }

  iniciar() {
    const gl = this.gl = this.canvas.getContext('webgl', this.opciones) ||
                         this.canvas.getContext('experimental-webgl', this.opciones);
    if (!gl) { this.ok = false; return; }
    this.prPuntos = programa(gl, VS_FLOR, FS_PUNTOS);
    this.prLineas = programa(gl, VS_FLOR, FS_LINEAS);
    this.prDest = programa(gl, VS_DEST, FS_DEST);
    this.prReducir = programa(gl, VS_PANTALLA, FS_REDUCIR);
    this.prDifuminar = programa(gl, VS_PANTALLA, FS_DIFUMINAR);
    this.prFinal = programa(gl, VS_PANTALLA, FS_FINAL);

    this.bufTri = gl.createBuffer();     // un triángulo que cubre toda la pantalla
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTri);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.datosDest = new Float32Array(DEST.length * 4);
    this.bufDest = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufDest);
    gl.bufferData(gl.ARRAY_BUFFER, this.datosDest.byteLength, gl.DYNAMIC_DRAW);
    this.bufPuntos = gl.createBuffer(); this.bufPelos = gl.createBuffer(); this.bufHilos = gl.createBuffer();
    this.rtEscena = this.rtHaloA = this.rtHaloB = null;
    this.subida = null;
    this.ok = true;
    if (this.css) this.redimensionar(this.css.w, this.css.h, this.css.dpr);
    if (this.geo) this.cargar(this.geo);
  }

  redimensionar(anchoCss, altoCss, escala) {
    this.css = { w: anchoCss, h: altoCss, dpr: escala };
    const w = Math.max(1, Math.round(anchoCss * escala)), h = Math.max(1, Math.round(altoCss * escala));
    this.canvas.width = w; this.canvas.height = h;
    if (!this.ok) return;
    const gl = this.gl, bw = Math.max(1, Math.ceil(w / 4)), bh = Math.max(1, Math.ceil(h / 4));
    this.rtEscena = crearDestino(gl, w, h, this.rtEscena);
    this.rtHaloA = crearDestino(gl, bw, bh, this.rtHaloA);
    this.rtHaloB = crearDestino(gl, bw, bh, this.rtHaloB);
  }

  cargar(geo) {
    this.geo = geo;
    if (!this.ok || this.subida === geo) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPuntos); gl.bufferData(gl.ARRAY_BUFFER, geo.puntos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPelos); gl.bufferData(gl.ARRAY_BUFFER, geo.pelos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufHilos); gl.bufferData(gl.ARRAY_BUFFER, geo.hilos, gl.STATIC_DRAW);
    this.subida = geo;
  }

  atributosFlor(buf) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (let i = 0; i < 6; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, PASO_VTX, 0);    // aTgt
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, PASO_VTX, 12);   // aIni
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, PASO_VTX, 24);   // aCol
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, PASO_VTX, 36);   // aAnim
    gl.vertexAttribPointer(4, 3, gl.FLOAT, false, PASO_VTX, 52);   // aOff
    gl.vertexAttribPointer(5, 1, gl.FLOAT, false, PASO_VTX, 64);   // aTipo
  }

  atributoSimple(buf, tam) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, tam, gl.FLOAT, false, 0, 0);
    for (let i = 1; i < 6; i++) gl.disableVertexAttribArray(i);
  }

  uniformesFlor(pr, e, ganancia) {
    const gl = this.gl, u = pr.u, esc = this.css.dpr;
    gl.useProgram(pr.p);
    gl.uniform1f(u.uEnsamble, e.ensamble);
    gl.uniform1f(u.uTime, e.tiempo);
    gl.uniform3fv(u.uFrec, e.frec);
    gl.uniform1f(u.uViento, e.viento);
    gl.uniform2f(u.uRot, e.ry, e.rx);
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uCentro, e.cx * esc, e.cy * esc);
    gl.uniform1f(u.uTam, e.tam * esc);
    gl.uniform1f(u.uDpr, esc);
    gl.uniform1f(u.uGanancia, ganancia);
    gl.uniform1f(u.uEscalaPunto, e.perfil.punto);
    gl.uniform1f(u.uTamMin, e.perfil.min);
    gl.uniform1f(u.uTamMax, e.perfil.max);
    gl.uniform1f(u.uLargoPelo, e.perfil.pelo);
  }

  pantalla(pr, destino) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, destino ? destino.fb : null);
    gl.viewport(0, 0, destino ? destino.w : this.canvas.width, destino ? destino.h : this.canvas.height);
    gl.useProgram(pr.p);
    this.atributoSimple(this.bufTri, 2);
  }

  /* e = { perfil, ensamble, tiempo, frec, viento, ry, rx, cx, cy, tam, alfaLineas, destellos, faseDest } */
  dibujar(e) {
    if (!this.ok || !this.subida || !this.rtEscena || this.gl.isContextLost()) return;
    const gl = this.gl, geo = this.subida, W2 = this.canvas.width, H2 = this.canvas.height;
    const ganancia = HDR * geo.brillo * e.perfil.ganancia * BRILLO_PARTICULAS;

    /* Paso 1 · escena aditiva en un búfer intermedio */
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rtEscena.fb);
    gl.viewport(0, 0, W2, H2);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);

    // Hilos de constelación (CONN) y pelitos (HAIR) con gl.LINES
    this.uniformesFlor(this.prLineas, e, ganancia);
    if (geo.nHilos) {
      gl.uniform1f(this.prLineas.u.uAlfa, ALFA_HILOS * e.alfaLineas);
      gl.uniform1f(this.prLineas.u.uModo, 2);
      this.atributosFlor(this.bufHilos);
      gl.drawArrays(gl.LINES, 0, geo.nHilos);
    }
    if (geo.nPelos) {
      gl.uniform1f(this.prLineas.u.uAlfa, e.perfil.alfaPelo);
      gl.uniform1f(this.prLineas.u.uModo, 1);
      this.atributosFlor(this.bufPelos);
      gl.drawArrays(gl.LINES, 0, geo.nPelos);
    }

    // Micro-partículas (gl.POINTS)
    this.uniformesFlor(this.prPuntos, e, ganancia);
    gl.uniform1f(this.prPuntos.u.uAlfa, 1);
    gl.uniform1f(this.prPuntos.u.uModo, 0);
    this.atributosFlor(this.bufPuntos);
    gl.drawArrays(gl.POINTS, 0, geo.n);

    // Destellos del gran final
    if (e.destellos) {
      datosDestellos(this.datosDest, e.cx, e.cy, e.tam, e.faseDest, this.css.dpr);
      gl.useProgram(this.prDest.p);
      gl.uniform2f(this.prDest.u.uRes, W2, H2);
      gl.uniform1f(this.prDest.u.uGanancia, HDR);
      this.atributoSimple(this.bufDest, 4);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.datosDest);
      gl.drawArrays(gl.POINTS, 0, DEST.length);
    }
    gl.disable(gl.BLEND);

    /* Paso 2 · halo luminoso a 1/4 de resolución */
    gl.activeTexture(gl.TEXTURE0);
    this.pantalla(this.prReducir, this.rtHaloA);
    gl.bindTexture(gl.TEXTURE_2D, this.rtEscena.tex);
    gl.uniform1i(this.prReducir.u.uTex, 0);
    gl.uniform2f(this.prReducir.u.uTexel, 1 / W2, 1 / H2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Dos rondas de desenfoque gaussiano separable (horizontal + vertical), cada vez más amplias
    for (const paso of [1, 2]) {
      this.pantalla(this.prDifuminar, this.rtHaloB);
      gl.bindTexture(gl.TEXTURE_2D, this.rtHaloA.tex);
      gl.uniform1i(this.prDifuminar.u.uTex, 0);
      gl.uniform2f(this.prDifuminar.u.uPaso, paso / this.rtHaloA.w, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      this.pantalla(this.prDifuminar, this.rtHaloA);
      gl.bindTexture(gl.TEXTURE_2D, this.rtHaloB.tex);
      gl.uniform1i(this.prDifuminar.u.uTex, 0);
      gl.uniform2f(this.prDifuminar.u.uPaso, 0, paso / this.rtHaloB.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /* Paso 3 · composición final sobre fondo transparente */
    this.pantalla(this.prFinal, null);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.rtEscena.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.rtHaloA.tex);
    gl.uniform1i(this.prFinal.u.uEscena, 0);
    gl.uniform1i(this.prFinal.u.uHalo, 1);
    gl.uniform1f(this.prFinal.u.uHaloFuerza, e.perfil.halo);
    gl.uniform1f(this.prFinal.u.uReduccion, REDUCCION_HALO_CLARAS);
    gl.uniform1f(this.prFinal.u.uExpo, 1 / HDR);
    gl.uniform1f(this.prFinal.u.uPendiente, TONO_PENDIENTE);
    gl.uniform1f(this.prFinal.u.uRodilla, TONO_RODILLA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }
}

/* ----- Bucle y control de la Capa 2 ----- */
let motor = null, conDest = false, tF = 0, ult = 0, rafFlor = 0;
const incl = { x: 0, y: 0 }, metaIncl = { x: 0, y: 0 };   // inclinación del usuario (suavizada / meta)
let arr = false, raton = false, lx = 0, ly = 0;
const limitar = v => Math.max(-LIMITE_ROT, Math.min(LIMITE_ROT, v));

function activarFlor(clave, final) {
  conDest = final; tF = 0;
  incl.x = incl.y = metaIncl.x = metaIncl.y = 0;
  try {
    if (motor && motor.ok) motor.cargar(geometria(clave));
  } catch (err) { console.error(err); aviso(err.message, 6000); }
  flowerCanvas.classList.add('on');
  if (!rafFlor) { ult = performance.now(); rafFlor = requestAnimationFrame(bucleFlor); }
}
function desactivarFlor() {
  flowerCanvas.classList.remove('on');
  setTimeout(() => {   // detener el bucle solo si nadie la reactivó
    if (!flowerCanvas.classList.contains('on')) { cancelAnimationFrame(rafFlor); rafFlor = 0; }
  }, 1000);
}
function bucleFlor(ts) {
  const dt = Math.min(.05, Math.max(0, (ts - ult) / 1000)); ult = ts; tF += dt;

  // Paralaje: la inclinación del dedo vuelve sola al soltar; la del cursor sigue al ratón
  if (!arr && !raton) { const k = Math.exp(-dt * .9); metaIncl.x *= k; metaIncl.y *= k; }
  const sv = 1 - Math.exp(-dt * 4.5);
  incl.x += (metaIncl.x - incl.x) * sv; incl.y += (metaIncl.y - incl.y) * sv;

  // Péndulo automático suave + usuario, acotado estrictamente a ±0.22 rad
  const fase = tF * .7;
  const ry = limitar(.13 * Math.sin(fase) + incl.y);
  const rx = limitar(.05 * Math.sin(fase * .8 + 1) + incl.x);

  const tam = Math.min(W * .96, H * .56), cy = conDest ? H * .5 : H * .46;
  if (motor && motor.ok) motor.dibujar({
    perfil: conDest ? PERFIL_RAMO : PERFIL_FLOR,
    ensamble: tF, tiempo: tF, frec: FREC_VIVO, viento: 1,
    ry, rx, cx: W / 2, cy, tam,
    alfaLineas: Math.min(1, Math.max(0, (tF - 1) / 2.5)),
    destellos: conDest, faseDest: fase
  });
  rafFlor = requestAnimationFrame(bucleFlor);
}

// Respuesta táctil / cursor: inclinar sutilmente la flor
flowerCanvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse') return;
  arr = true; lx = e.clientX; ly = e.clientY;
  flowerCanvas.setPointerCapture(e.pointerId);
});
flowerCanvas.addEventListener('pointermove', e => {
  if (e.pointerType === 'mouse') {          // la flor mira hacia el cursor
    raton = true;
    metaIncl.y = (e.clientX / W - .5) * 2 * INCL_USUARIO;
    metaIncl.x = -(e.clientY / H - .5) * 2 * INCL_USUARIO * .75;
    return;
  }
  if (!arr) return;                         // con el dedo: arrastrar para inclinar
  metaIncl.y = Math.max(-INCL_USUARIO, Math.min(INCL_USUARIO, metaIncl.y + (e.clientX - lx) * .0035));
  metaIncl.x = Math.max(-INCL_USUARIO, Math.min(INCL_USUARIO, metaIncl.x - (e.clientY - ly) * .003));
  lx = e.clientX; ly = e.clientY;
});
['pointerup', 'pointercancel'].forEach(ev => flowerCanvas.addEventListener(ev, () => arr = false));
flowerCanvas.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') raton = false; });

/* =====================================================================
   EXPORTAR GIF (480x640, 50 cuadros a 20 FPS = 2.5 s en bucle)
   ===================================================================== */
const TITULO = ['Muchas felicidades', 'Farfalla'];
const NOMBRE_GIF = 'Muchas_felicidades_farfalla.gif';
const FUENTE_TITULO = '"Cormorant Garamond",Georgia,serif';
// gif.worker.js: primero el CDN; si falla, una copia opcional junto a index.html
const WORKER_URLS = ['https://cdnjs.cloudflare.com/ajax/libs/gif.js/0.2.0/gif.worker.js', 'gif.worker.js'];
let workerBlobURL = null, motorGif = null;
const FONDO = Array.from({ length: 50 }, () => ({ x: Math.random(), y: Math.random() * .9, ph: Math.random() * 6.283, m: 1 + Math.floor(Math.random() * 3) }));

// El worker se descarga como texto y se sirve por Blob URL (mismo origen: sin errores de CORS)
async function obtenerWorker() {
  if (workerBlobURL) return workerBlobURL;
  for (const url of WORKER_URLS) {
    try {
      const r = await fetch(url);
      if (!r.ok) continue;
      const txt = await r.text();
      workerBlobURL = URL.createObjectURL(new Blob([txt], { type: 'application/javascript' }));
      return workerBlobURL;
    } catch (err) { /* se intenta la siguiente fuente */ }
  }
  throw new Error('No se pudo descargar gif.worker.js (revisa tu conexión).');
}

// Espera (como máximo 2.5 s) a que la tipografía del título esté lista para dibujarla en el GIF
async function cargarFuenteTitulo() {
  if (!document.fonts || !document.fonts.load) return;
  try {
    await Promise.race([
      Promise.all([document.fonts.load(`italic 600 34px ${FUENTE_TITULO}`), document.fonts.load(`italic 600 58px ${FUENTE_TITULO}`)]),
      new Promise(r => setTimeout(r, 2500))
    ]);
  } catch (err) { /* se usa Georgia */ }
}

// Título en dos líneas que se reduce solo si no cabe en el ancho del GIF
function tituloGIF(c, w) {
  const linea = (txt, px, y, blur) => {
    c.font = `italic 600 ${px}px ${FUENTE_TITULO}`;
    const ancho = c.measureText(txt).width, libre = w - 56;
    if (ancho > libre) c.font = `italic 600 ${px * libre / ancho}px ${FUENTE_TITULO}`;
    c.shadowBlur = blur; c.fillText(txt, w / 2, y);
  };
  c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  c.shadowColor = 'rgba(255,210,120,.8)'; c.fillStyle = '#ffe7a6';
  linea(TITULO[0], 34, 64, 12);
  linea(TITULO[1], 58, 120, 16);
  c.shadowBlur = 0;
}

function cuadroGIF(c, w, h, k, N) {
  const fase = 2 * Math.PI * k / N;
  c.globalAlpha = 1;
  c.fillStyle = '#03050a'; c.fillRect(0, 0, w, h);
  const g = c.createRadialGradient(w / 2, h * .57, 10, w / 2, h * .57, w * .8);
  g.addColorStop(0, 'rgba(40,50,90,.35)'); g.addColorStop(1, 'rgba(3,5,10,0)');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.fillStyle = '#cfd8ff';
  for (const s of FONDO) { c.globalAlpha = .25 + .5 * Math.max(0, Math.sin(fase * s.m + s.ph)); c.fillRect(s.x * w, s.y * h, 2, 2); }
  c.globalAlpha = 1;
  tituloGIF(c, w);
  const tam = Math.min(w * .95, h * .6), cy = h * .57;
  // Mismo motor WebGL y perfil fino del ramo, con tiempos en bucle exacto (fase 0..2π)
  motorGif.dibujar({
    perfil: PERFIL_RAMO, ensamble: 99, tiempo: fase, frec: FREC_GIF, viento: .8,
    ry: limitar(.13 * Math.sin(fase)), rx: limitar(.05 * Math.sin(fase + 1)),
    cx: w / 2, cy, tam, alfaLineas: 1, destellos: true, faseDest: fase
  });
  c.drawImage(motorGif.canvas, 0, 0, w, h);
}

$('btnGif').onclick = async () => {
  const btn = $('btnGif'); btn.disabled = true;
  try {
    if (!window.GIF) throw new Error('No se cargó gif.js (revisa tu conexión).');
    aviso('Creando regalo... 0%');
    const [workerScript] = await Promise.all([obtenerWorker(), cargarFuenteTitulo()]);
    const w = 480, h = 640, N = 50;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d', { willReadFrequently: true });
    if (!motorGif) motorGif = new MotorFlor(document.createElement('canvas'));
    if (!motorGif.ok) throw new Error('Tu navegador no tiene WebGL disponible.');
    motorGif.redimensionar(w, h, 1);
    motorGif.cargar(geometria('ramo_final'));
    const gif = new GIF({ workers: 2, quality: 10, width: w, height: h, workerScript, repeat: 0, background: '#03050a' });
    gif.on('progress', p => aviso(`Creando regalo... ${40 + Math.round(p * 60)}%`));
    gif.on('finished', blob => {
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = NOMBRE_GIF;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      aviso('¡Listo! Tu GIF se descargó 🎁', 4000); btn.disabled = false;
    });
    for (let k = 0; k < N; k++) {
      cuadroGIF(c, w, h, k, N);
      gif.addFrame(c, { copy: true, delay: 50 });          // 50 ms por cuadro = 20 FPS
      if (k % 5 === 0) { aviso(`Creando regalo... ${Math.round(k / N * 40)}%`); await new Promise(r => setTimeout(r)); }
    }
    gif.render();
  } catch (err) {
    console.error(err); aviso('No se pudo crear el GIF: ' + err.message, 6000); btn.disabled = false;
  }
};

/* =====================================================================
   MÚSICA DE FONDO OPCIONAL (apagada por defecto)
   ===================================================================== */
const VOL_MUSICA = .65, FUNDIDO_ENTRADA = 1.5, FUNDIDO_SALIDA = 1.2;
const musica = { audio: $('musica'), ctx: null, gain: null, on: false, pausa: 0, raf: 0 };
musica.audio.loop = true;

// Web Audio permite el fundido también en iPhone, donde audio.volume es de solo lectura
function prepararAudio() {
  if (musica.ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  try {
    musica.ctx = new AC();
    musica.gain = musica.ctx.createGain();
    musica.gain.gain.value = 0;
    musica.ctx.createMediaElementSource(musica.audio).connect(musica.gain);
    musica.gain.connect(musica.ctx.destination);
  } catch (err) { console.warn(err); musica.ctx = musica.gain = null; }
}
function fundir(destino, seg) {
  if (musica.gain) {
    const g = musica.gain.gain, ahora = musica.ctx.currentTime;
    g.cancelScheduledValues(ahora); g.setValueAtTime(g.value, ahora);
    g.linearRampToValueAtTime(destino, ahora + seg);
    return;
  }
  const a = musica.audio, v0 = a.volume, inicio = performance.now();   // respaldo sin Web Audio
  cancelAnimationFrame(musica.raf);
  const paso = () => {
    const k = Math.min(1, (performance.now() - inicio) / (seg * 1000));
    a.volume = v0 + (destino - v0) * k;
    if (k < 1) musica.raf = requestAnimationFrame(paso);
  };
  paso();
}
function estadoMusica(on) {
  musica.on = on;
  const b = $('btnMusica');
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? 'Silenciar música' : 'Activar música');
  $('creditoMusica').classList.toggle('on', on);
}
function errorMusica(err) {
  if (err) console.warn(err);
  if (!musica.on) return;
  estadoMusica(false);
  aviso('No se pudo reproducir cancion.mp3. Revisa que esté junto a index.html.', 5000);
}
$('btnMusica').onclick = () => {
  const a = musica.audio;
  clearTimeout(musica.pausa);
  if (!musica.on) {
    prepararAudio();
    if (musica.ctx && musica.ctx.state === 'suspended') musica.ctx.resume();
    if (!musica.gain && a.paused) a.volume = 0;
    estadoMusica(true);
    const p = a.play();                                    // dentro del toque: lo permiten los navegadores
    Promise.resolve(p).then(() => { if (musica.on) fundir(VOL_MUSICA, FUNDIDO_ENTRADA); }).catch(errorMusica);
  } else {
    estadoMusica(false);
    fundir(0, FUNDIDO_SALIDA);
    musica.pausa = setTimeout(() => { if (!musica.on) a.pause(); }, FUNDIDO_SALIDA * 1000 + 60);
  }
};
musica.audio.addEventListener('error', () => errorMusica());

/* =====================================================================
   ARRANQUE Y AJUSTE DE PANTALLA
   ===================================================================== */
function ajustar() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  jardin.width = Math.round(W * dpr); jardin.height = Math.round(H * dpr);
  if (motor) motor.redimensionar(W, H, dpr);
  construirEscena();
}
window.addEventListener('resize', ajustar);

try {
  motor = new MotorFlor(flowerCanvas);
  if (!motor.ok) aviso('Tu navegador no tiene WebGL activo: las flores 3D no se podrán mostrar.', 8000);
} catch (err) {
  console.error(err); motor = null;
  aviso('No se pudo iniciar WebGL: ' + err.message, 8000);
}

ajustar();
requestAnimationFrame(pintarJardin);
setTimeout(lanzarEstrella, 3600);   // tras la apertura de 3 s cae la primera estrella
setTimeout(() => $('btnMusica').classList.add('listo'), 2600);   // el botón de música aparece tras la apertura

// Precalcula las geometrías en ratos libres para que abrir cada carta sea instantáneo
const enReposo = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 60));
function precalentar() {
  const claves = [...ORDEN.map(o => o.k), 'ramo_final'].filter(k => datos[k] && !cacheGeo[k]);
  const siguiente = () => {
    const k = claves.shift();
    if (!k) return;
    try { geometria(k); } catch (err) { console.error(err); }
    enReposo(siguiente);
  };
  enReposo(siguiente);
}

// Se cargan los puntos desde el inicio (necesita servidor local o Netlify, no file://);
// 'no-cache' hace que tus correcciones al JSON se vean sin vaciar la caché
fetch('puntos_flores.json', { cache: 'no-cache' }).then(r => r.json()).then(d => { datos = d; precalentar(); })
  .catch(() => aviso('No se pudo leer puntos_flores.json. Ábrelo con un servidor local (ej. python -m http.server) o súbelo a Netlify.', 8000));
