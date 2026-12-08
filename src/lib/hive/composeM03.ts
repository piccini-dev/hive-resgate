// Compositor da Hive — M03 (Conceito / Lente). Diagramas geométricos que tornam
// visível uma ESTRUTURA necessária pra compreender a ideia (não decoram).
// 4 modelos (o estilo: fundo, título, operação), cada um com mais de uma FORMA de desenho:
//   A · conectar    — relacao (2 polos, arcos recíprocos) · intersecao (2–3 círculos e o que nasce do encontro)
//   B · aprofundar  — camadas (3–5 círculos concêntricos, sobre navy) · iceberg (o que aparece × o que fica escondido)
//   C · transformar — movimento (2–4 estados em ordem) · ciclo (3–6, volta ao início) · contraste (de → para)
//   D · integrar    — mapa (3–6 partes, espiral no centro) · convergencia (forças → resultado) · matriz (2×2)
// A forma vem da peça (hive-decide, `diagram.form`); sem ela vale a forma própria do modelo.
//
// Vocabulário: ponto, linha, círculo, plano, camadas, conectores, números,
// tipografia, espaço negativo, espiral. Playfair nos títulos, Inter no apoio.
// Conteúdo estrutural vem do DADO curável (design_variacoes.layer_stack); só os
// polos do A podem ser extraídos do texto pelo motor. "Silêncio visual."
//
// NÃO altera o texto (EDITORIAL_LOCKED). Feed 1080x1350 (IG + LinkedIn).

import { layoutText } from '@/lib/templates/layout';
import { layerConnector, organizeLayerDiagram } from './diagramConnections';
import type { M01Recipe, DesignLayer } from './composeM01';

const FONT_SERIF = 'Playfair Display';
const FONT_SANS = 'Inter, "Hanken Grotesk", sans-serif';
const SPIRAL_NATIVE = 1080;

export interface ComposeM03Input {
  recipe: M01Recipe;
  colors: Record<string, string>;
  spiralUrl: string;
  text: string;
  highlight?: { target: string } | null;
  canvas: { w: number; h: number };
  diagram?: DiagramContent | null;
}
/** Conteúdo do diagrama escrito para a peça (hive-decide). Sem ele, vale o exemplo da receita. */
export interface DiagramContent {
  form?: string; items?: Array<{ nome: string; desc?: string }>; center?: string; above?: number;
  axes?: { x?: string; y?: string }; sides?: { a?: string; b?: string };
  poleA?: string; poleB?: string; support?: string;
  // formato anterior às formas (decisões já gravadas)
  layers?: Array<{ nome: string; desc: string }>;
  states?: Array<{ nome: string; desc: string }>;
  nodes?: Array<{ nome: string; desc: string }>;
}
const FORMS = ['relacao', 'intersecao', 'camadas', 'iceberg', 'movimento', 'ciclo', 'contraste', 'mapa', 'convergencia', 'matriz'];

interface DiagramData {
  poleA?: string; poleB?: string; support?: string;
  layers?: Array<{ nome: string; desc: string }>;
  states?: Array<{ n: string; nome: string; desc: string; cor: string }>;
  nodes?: Array<{ nome: string; desc: string; angle: number }>;
  center?: string;
}

function resolveColor(colors: Record<string, string>, slug?: string, fallback = '#EFE8DB'): string {
  if (!slug) return fallback;
  return colors[slug] ?? fallback;
}
const num = (v: unknown, d = 0): number => (typeof v === 'number' && isFinite(v) ? v : d);

// --- Primitivas em Path absoluto (confiáveis no loadFromJSON do Fabric) ---
function line(x1: number, y1: number, x2: number, y2: number, color: string, w = 2, dashed = false): object {
  return {
    type: 'Path', version: '6.0.0', path: `M ${x1} ${y1} L ${x2} ${y2}`,
    stroke: color, strokeWidth: w, fill: '', selectable: false,
    ...(dashed ? { strokeDashArray: [4, 6] } : {}),
  };
}
function quad(sx: number, sy: number, cx: number, cy: number, ex: number, ey: number, color: string, w = 3): object {
  return {
    type: 'Path', version: '6.0.0', path: `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`,
    stroke: color, strokeWidth: w, fill: '', selectable: false,
  };
}
function arrowHead(x: number, y: number, ang: number, size: number, color: string): object {
  const a1 = ang - 0.45, a2 = ang + 0.45;
  const p1x = x - size * Math.cos(a1), p1y = y - size * Math.sin(a1);
  const p2x = x - size * Math.cos(a2), p2y = y - size * Math.sin(a2);
  return {
    type: 'Path', version: '6.0.0',
    path: `M ${x} ${y} L ${p1x} ${p1y} L ${p2x} ${p2y} Z`,
    fill: color, stroke: '', selectable: false,
  };
}
function circle(cx: number, cy: number, r: number, fill: string, stroke = '', sw = 0, opacity = 1): object {
  return {
    type: 'Circle', version: '6.0.0', left: cx - r, top: cy - r, radius: r,
    fill, stroke, strokeWidth: sw, opacity, selectable: false,
  };
}
function label(text: string, left: number, top: number, w: number, fs: number, fill: string, align: string, weight = '400'): object {
  return {
    type: 'Textbox', version: '6.0.0', text, left, top, width: w,
    fontSize: fs, fontFamily: FONT_SANS, fontWeight: weight, fill, textAlign: align,
    lineHeight: 1.2, selectable: false,
  };
}
function highlightStyles(lines: string[], target: string, fill: string): Record<number, Record<number, object>> {
  const styles: Record<number, Record<number, object>> = {};
  const needle = target.trim().toLowerCase();
  if (!needle) return styles;
  for (let li = 0; li < lines.length; li++) {
    const at = lines[li].toLowerCase().indexOf(needle);
    if (at === -1) continue;
    styles[li] = styles[li] ?? {};
    for (let c = at; c < at + needle.length; c++) styles[li][c] = { fill };
    break;
  }
  return styles;
}

export interface ComposedSlide { version: string; background: string; objects: object[] }

export function composeM03(input: ComposeM03Input): ComposedSlide {
  const { recipe, colors, spiralUrl, text, highlight, canvas, diagram } = input;
  const W = canvas.w, H = canvas.h;
  const pctW = (p: unknown) => (num(p) / 100) * W;
  const pctH = (p: unknown) => (num(p) / 100) * H;
  const laranja = resolveColor(colors, 'laranja', '#E08A3C');
  const creme = resolveColor(colors, 'creme', '#EFE8DB');
  const azul = resolveColor(colors, 'azul_mp', '#1C2E4A');
  const cinza = resolveColor(colors, 'neutro_linha', '#B8BCC2');

  const layers = recipe.layer_stack as DesignLayer[];
  const bgLayer = layers.find((l) => l.role === 'background');
  const background = resolveColor(colors, (bgLayer?.source as Record<string, unknown>)?.token as string | undefined, creme);
  const onDark = background.toLowerCase() === azul.toLowerCase();
  const inkTitle = onDark ? creme : azul;
  const inkBody = onDark ? cinza : azul;
  const mutedBody = onDark ? 'rgba(239,232,219,0.7)' : 'rgba(28,46,74,0.62)';

  const objects: object[] = [];

  // --- Título (Playfair) com a virada em laranja ---
  const hl = layers.find((l) => l.role === 'headline');
  const hg = (hl?.geometry ?? {}) as Record<string, unknown>;
  const boxW = pctW(hg.w ?? 74);
  const { fontSize, lines } = layoutText(text, {
    textWidth: Math.round(boxW), maxLines: num(recipe.limites?.max_linhas, 3),
    maxFontSize: Math.round(W * 0.062), minFontSize: Math.round(W * 0.036),
    fontFamily: FONT_SERIF, fontWeight: 'bold', balance: true, step: 3,
  });
  if (lines.length > 1 && /^[.,;:!?"')\]…]+$/.test(lines[lines.length - 1].trim())) {
    lines[lines.length - 2] = lines[lines.length - 2] + lines[lines.length - 1];
    lines.pop();
  }
  const titleH = lines.length * fontSize * 1.1;
  const titleTop = Math.round(pctH(hg.cy ?? 22) - titleH / 2);
  if(titleTop<pctH(7)||titleTop+titleH>pctH(34))throw new Error('Este texto invade o espaço do diagrama. Encurte a frase ou escolha outro formato.');
  const titleStyles = highlight?.target ? highlightStyles(lines, highlight.target, laranja) : {};
  objects.push({
    type: 'Textbox', version: '6.0.0', text: lines.join('\n'),
    left: Math.round((W - boxW) / 2), top: titleTop, width: Math.round(boxW),
    fontSize, fontFamily: FONT_SERIF, fontWeight: 'bold', fill: inkTitle,
    textAlign: 'center', lineHeight: 1.1, editable: true, name: 'headline',
    ...(Object.keys(titleStyles).length ? { styles: titleStyles } : {}),
  });

  // --- Diagrama ---
  const dg = layers.find((l) => l.role === 'diagram');
  const ownKind = String((dg?.source as Record<string, unknown>)?.kind ?? '');
  // A forma escolhida para a peça prevalece sobre a do modelo; forma desconhecida cai na do modelo.
  const kind = diagram?.form && FORMS.includes(diagram.form) ? diagram.form : ownKind;
  const sample = ((dg?.source as Record<string, unknown>)?.data ?? {}) as DiagramData;
  const items = (diagram?.items ?? []).map((i) => ({ nome: String(i.nome ?? ''), desc: String(i.desc ?? '') }));
  const rings = diagram?.layers ?? (kind === 'camadas' ? items : []);
  const steps = diagram?.states ?? (kind === 'movimento' ? items : []);
  const parts = diagram?.nodes ?? (kind === 'mapa' ? items : []);
  // Os dados da receita são o exemplo de forma; o conteúdo vem da peça quando a Hive o escreveu.
  const data: DiagramData = {
    ...sample,
    ...(rings.length >= 3 && rings.length <= 5 ? { layers: rings } : {}),
    ...(steps.length >= 2 && steps.length <= 4 ? { support: diagram?.support ?? '',
      states: steps.map((s, i, all) => ({ ...s, n: String(i + 1), cor: i === all.length - 1 ? 'azul' : i === all.length - 2 ? 'laranja' : 'neutro' })) } : {}),
    ...(parts.length >= 3 ? { nodes: parts.map((n, i, all) => ({ ...n, angle: ((all.length % 2 ? 90 : 90 + 180 / all.length) - i * 360 / all.length + 360) % 360 })) } : {}), // polígono regular e simétrico
  };
  // A geometria da receita só vale para a forma própria do modelo.
  const geo = (kind === ownKind ? dg?.geometry ?? {} : {}) as Record<string, unknown>;
  const solid = onDark ? creme : azul, onSolid = onDark ? azul : creme;
  const tint = (a: number) => (onDark ? `rgba(239,232,219,${a})` : `rgba(28,46,74,${a})`);
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const serif = (t: string, left: number, top: number, w: number, fs: number, fill: string, italic = false): object => ({
    type: 'Textbox', version: '6.0.0', text: t, left, top, width: w, fontSize: fs, fontFamily: FONT_SERIF,
    fontWeight: italic ? 'normal' : 'bold', ...(italic ? { fontStyle: 'italic' } : {}), fill, textAlign: 'center', selectable: false,
  });
  const shape = (path: string, fill: string, stroke: string): object => ({ type: 'Path', version: '6.0.0', path, fill, stroke, strokeWidth: 1.5, selectable: false });
  const centerSpiral = (cx: number, cy: number) => {
    const cs = W * 0.085, csc = cs / SPIRAL_NATIVE;
    objects.push({
      type: 'Image', version: '6.0.0', src: spiralUrl, crossOrigin: 'anonymous',
      left: Math.round(cx - cs / 2), top: Math.round(cy - cs / 2), scaleX: csc, scaleY: csc,
      name: 'bee-spiral-center', filters: [{ type: 'BlendColor', color: laranja, mode: 'tint', alpha: 1 }],
    });
  };
  // divisor curto + frase de apoio em itálico (fecho do Movimento e do Contraste)
  const closing = (t?: string) => {
    objects.push(line(pctW(42), pctH(74), pctW(58), pctH(74), cinza, 1.5));
    if (t) objects.push(serif(t, pctW(18), Math.round(pctH(77)), pctW(64), Math.round(W * 0.026), solid, true));
  };

  if (kind === 'relacao') {
    const cy = pctH(geo.cy ?? 52);
    const r = pctW(geo.r ?? 9);
    const ax = pctW(38), bx = pctW(62);
    const poleA = (diagram?.poleA || (diagram?.form === 'relacao' && items[0]?.nome) || data.poleA || 'A');
    const poleB = (diagram?.poleB || (diagram?.form === 'relacao' && items[1]?.nome) || data.poleB || 'B');
    // linha pontilhada de base entre os polos
    objects.push(line(ax + r, cy, bx - r, cy, cinza, 1.5, true));
    // arco superior A -> B (azul)
    const topCy = cy - r * 2.1;
    objects.push(quad(ax + r * 0.66, cy - r * 0.66, (ax + bx) / 2, topCy, bx - r * 0.66, cy - r * 0.66, azul, 3));
    objects.push(arrowHead(bx - r * 0.66, cy - r * 0.66, Math.atan2((cy - r * 0.66) - topCy, (bx - r * 0.66) - (ax + bx) / 2), r * 0.34, azul));
    // arco inferior B -> A (laranja)
    const botCy = cy + r * 2.1;
    objects.push(quad(bx - r * 0.66, cy + r * 0.66, (ax + bx) / 2, botCy, ax + r * 0.66, cy + r * 0.66, laranja, 3));
    objects.push(arrowHead(ax + r * 0.66, cy + r * 0.66, Math.atan2((cy + r * 0.66) - botCy, (ax + r * 0.66) - (ax + bx) / 2), r * 0.34, laranja));
    // polos
    objects.push(circle(ax, cy, r, azul));
    objects.push(circle(bx, cy, r, creme, azul, 2));
    objects.push({ type: 'Textbox', version: '6.0.0', text: poleA, left: ax - r, top: cy - r * 0.42, width: r * 2, fontSize: Math.round(poleA.length > 2 ? W * 0.026 : W * 0.05), fontFamily: FONT_SERIF, fontWeight: 'bold', fill: creme, textAlign: 'center', selectable: false });
    objects.push({ type: 'Textbox', version: '6.0.0', text: poleB, left: bx - r, top: cy - r * 0.42, width: r * 2, fontSize: Math.round(poleB.length > 2 ? W * 0.026 : W * 0.05), fontFamily: FONT_SERIF, fontWeight: 'bold', fill: azul, textAlign: 'center', selectable: false });
    // apoio
    const sup = (data.support ?? '').replace(/\{A\}/g, poleA).replace(/\{B\}/g, poleB);
    if (sup) objects.push(label(sup, pctW(16), Math.round(pctH(74)), pctW(68), Math.round(W * 0.023), inkBody, 'center'));
  }

  if (kind === 'camadas') {
    const cx = pctW(geo.cx ?? 37), cy = pctH(58);
    const R = pctW(geo.r_outer ?? 27);
    const items = data.layers ?? [];
    const n = items.length || 4;
    const radii = n === 4 ? [R, R * 0.72, R * 0.47, R * 0.25] : items.map((_, i) => R * (1 - (0.75 * i) / (n - 1)));
    const alphas = n === 4 ? [0.06, 0.11, 0.18, 0.28] : items.map((_, i) => +(0.06 + (0.22 * i) / (n - 1)).toFixed(2));
    radii.forEach((rr, i) => objects.push({...circle(cx, cy, rr, tint(alphas[i]), tint(0.18), 1),name:`diagram-ring-${i}`}));
    objects.push({...circle(cx, cy, R * 0.07, laranja),name:'diagram-core'}); // núcleo (essência)
    // rótulos à direita, com conector até a borda de cada anel
    const lx = pctW(60);
    items.forEach((it, i) => {
      const ly = cy - R * 0.66 + i * ((R * 1.86) / (n - 1));
      const ringR = radii[i];
      objects.push({...line(cx + ringR, cy - ringR * 0.35 + i * 4, lx - pctW(2), ly + Math.round(W * 0.02), onDark ? 'rgba(239,232,219,0.35)' : 'rgba(28,46,74,0.3)', 1.2),name:`diagram-connector-${i}`,beeConnector:layerConnector(i,n)});
      objects.push({...label(it.nome, lx, ly, pctW(34), Math.round(W * 0.026), inkTitle, 'left', '600'),name:`diagram-label-${i}`});
      objects.push({...label(it.desc, lx, ly + Math.round(W * 0.03), pctW(34), Math.round(W * 0.019), mutedBody, 'left'),name:`diagram-description-${i}`});
    });
  }

  if (kind === 'movimento') {
    const cy = pctH(geo.cy ?? 44);
    const r = pctW(geo.r ?? 7);
    const states = data.states ?? [];
    const gap = Math.min(states.length === 2 ? 30 : 22, 64 / Math.max(1, states.length - 1)); // % da largura entre os centros
    const xs = states.map((_, i) => pctW(50 + gap * (i - (states.length - 1) / 2)));
    const colorOf = (c: string) => (c === 'laranja' ? laranja : c === 'azul' ? azul : cinza);
    // conectores entre os estados
    for (let i = 0; i < xs.length - 1; i++) {
      objects.push(line(xs[i] + r, cy, xs[i + 1] - r, cy, azul, 2));
      objects.push(arrowHead(xs[i + 1] - r, cy, 0, r * 0.4, azul));
    }
    states.forEach((st, i) => {
      objects.push(circle(xs[i], cy, r, colorOf(st.cor)));
      // número/nome/descrição sob o círculo
      const cw = pctW(Math.min(21, gap - 1)), lx = xs[i] - cw / 2; // a caixa cabe no intervalo entre os centros: mais larga, as descrições se sobrepunham
      objects.push(label(`${st.n}. ${st.nome.toUpperCase()}`, lx, Math.round(cy + r + pctH(3)), cw, Math.round(W * 0.021), azul, 'center', '700'));
      objects.push(label(st.desc, lx, Math.round(cy + r + pctH(6.2)), cw, Math.round(W * 0.018), mutedBody, 'center'));
    });
    closing(data.support);
  }

  if (kind === 'mapa') {
    const cx = pctW(geo.cx ?? 50), cy = pctH(geo.cy ?? 58);
    const R = pctW(geo.r ?? 24);
    const nodes = data.nodes ?? [];
    const pos = (ang: number) => ({ x: cx + R * Math.cos((ang * Math.PI) / 180), y: cy - R * Math.sin((ang * Math.PI) / 180) });
    // arestas do hexágono (ordena por ângulo p/ o perímetro)
    const sorted = [...nodes].sort((a, b) => a.angle - b.angle).map((n) => pos(n.angle));
    if (sorted.length) {
      let path = `M ${sorted[0].x} ${sorted[0].y}`;
      for (let i = 1; i < sorted.length; i++) path += ` L ${sorted[i].x} ${sorted[i].y}`;
      path += ' Z';
      objects.push({ type: 'Path', version: '6.0.0', path, stroke: 'rgba(28,46,74,0.4)', strokeWidth: 1.5, fill: '', selectable: false });
    }
    const nodeR = W * 0.03;
    for (const n of nodes) {
      const p = pos(n.angle);
      objects.push(line(cx, cy, p.x, p.y, 'rgba(28,46,74,0.18)', 1)); // raio discreto
      objects.push(circle(p.x, p.y, nodeR, azul));
      const right = Math.cos((n.angle * Math.PI) / 180) >= -0.01;
      const lw = pctW(24);
      const lx = right ? p.x + nodeR + pctW(1) : p.x - nodeR - pctW(1) - lw;
      const align = right ? 'left' : 'right';
      objects.push(label(n.nome, lx, p.y - Math.round(W * 0.026), lw, Math.round(W * 0.022), azul, align, '600'));
      objects.push(label(n.desc, lx, p.y + Math.round(W * 0.004), lw, Math.round(W * 0.016), mutedBody, align));
    }
    centerSpiral(cx, cy); // espiral no centro (assinatura do sistema)
  }

  // ---------- Formas novas: mesmo vocabulário (ponto, linha, círculo, espiral), outra estrutura ----------
  if (kind === 'intersecao') {
    const n = items.length, cx = pctW(50), cy = pctH(n === 3 ? 58 : 56);
    const r = pctW(n === 3 ? 14.5 : 15), d = r * (n === 3 ? 0.7 : 0.62);
    const cs = n === 3 ? [90, 210, 330].map((a) => ({ x: cx + d * Math.cos(rad(a)), y: cy - d * Math.sin(rad(a)), a }))
      : [{ x: cx - d, y: cy, a: 180 }, { x: cx + d, y: cy, a: 0 }];
    const bottom = Math.max(...cs.map((c) => c.y)) + r;
    cs.forEach((c) => objects.push(circle(c.x, c.y, r, tint(0.06), tint(0.55), 2)));
    objects.push(line(cx, cy, cx, bottom + pctH(1.4), tint(0.4), 1.5, true));
    objects.push(circle(cx, cy, W * 0.011, laranja));
    const fs = Math.round(W * 0.022), out = n === 3 ? 0.455 : 0.42;
    // cada nome fica na parte do círculo que não se sobrepõe às outras
    cs.forEach((c, i) => objects.push(label(items[i]?.nome ?? '', c.x + out * r * Math.cos(rad(c.a)) - r * 0.6, c.y - out * r * Math.sin(rad(c.a)) - fs * 0.6, r * 1.2, fs, inkTitle, 'center', '600')));
    objects.push(serif(diagram?.center ?? '', pctW(20), Math.round(bottom + pctH(2)), pctW(60), Math.round(W * 0.03), inkTitle));
    if (diagram?.support) objects.push(serif(diagram.support, pctW(18), Math.round(pctH(80)), pctW(64), Math.round(W * 0.023), mutedBody, true));
  }

  if (kind === 'iceberg') {
    const n = items.length, above = Math.max(1, Math.min(n - 1, 2, num(diagram?.above, 1))), below = n - above;
    const cx = pctW(30), yL = pctH(52);
    const px = (p: number) => Math.round(cx + pctW(p)), py = (p: number) => Math.round(yL + pctH(p));
    objects.push(shape(`M ${px(-7)} ${yL} L ${px(7.5)} ${yL} L ${px(13)} ${py(9)} L ${px(8)} ${py(21)} L ${px(-1)} ${py(27.5)} L ${px(-10)} ${py(17)} L ${px(-13)} ${py(6)} Z`, tint(0.1), tint(0.4)));
    objects.push(shape(`M ${px(-7)} ${yL} L ${px(-2.5)} ${py(-8.5)} L ${px(2)} ${py(-5)} L ${px(7.5)} ${yL} Z`, tint(0.3), tint(0.55)));
    objects.push(line(pctW(8), yL, pctW(92), yL, tint(0.45), 1.5, true)); // linha d'água
    const lx = pctW(56), lw = pctW(36), fsN = Math.round(W * 0.026), fsD = Math.round(W * 0.019);
    items.forEach((it, i) => {
      const k = i - above; // posição entre os itens submersos
      const anchor = i < above ? { x: px(above === 1 ? 0 : -2 + 5 * i), y: py(above === 1 ? -4.5 : -6.5 + 4 * i) } : { x: px(2), y: py(4 + (k * 18) / Math.max(1, below - 1)) };
      const top = i < above ? yL - pctH(above === 1 ? 7.5 : 15.6 - 8 * i) : yL + pctH(2.5 + k * Math.min(8.5, 26 / below));
      objects.push(line(anchor.x, anchor.y, lx - pctW(1.5), top + fsN * 0.6, tint(0.3), 1.2));
      objects.push(circle(anchor.x, anchor.y, W * 0.006, i === n - 1 ? laranja : solid));
      objects.push(label(it.nome, lx, top, lw, fsN, inkTitle, 'left', '600'));
      objects.push(label(it.desc, lx, top + Math.round(W * 0.03), lw, fsD, mutedBody, 'left'));
    });
  }

  if (kind === 'ciclo') {
    const n = items.length, cx = pctW(50), cy = pctH(59), R = pctW(19), nodeR = W * 0.032;
    const pos = (deg: number) => ({ x: cx + R * Math.cos(rad(deg)), y: cy - R * Math.sin(rad(deg)) });
    objects.push(circle(cx, cy, R, '', tint(0.35), 1.5));
    const lw = pctW(22), fsN = Math.round(W * 0.022), fsD = Math.round(W * 0.016);
    items.forEach((it, i) => {
      const a = 90 - (i * 360) / n, p = pos(a), half = a - 180 / n, m = pos(half); // sentido horário, a partir do topo
      objects.push(arrowHead(m.x, m.y, Math.atan2(Math.cos(rad(half)), Math.sin(rad(half))), W * 0.017, laranja));
      objects.push(circle(p.x, p.y, nodeR, solid));
      objects.push(serif(String(i + 1), p.x - nodeR, p.y - W * 0.0165, nodeR * 2, Math.round(W * 0.028), onSolid));
      const c = Math.cos(rad(a)), s = Math.sin(rad(a));
      if (Math.abs(c) < 0.2) { // topo ou base: rótulo centrado acima ou abaixo do nó
        const top = s > 0 ? p.y - nodeR - fsN * 1.35 - fsD * 1.6 : p.y + nodeR + fsN * 0.45;
        const tw = pctW(44);
        objects.push(label(it.nome, p.x - tw / 2, top, tw, fsN, inkTitle, 'center', '600'));
        objects.push(label(it.desc, p.x - tw / 2, top + fsN * 1.35, tw, fsD, mutedBody, 'center'));
      } else {
        const lx = c > 0 ? p.x + nodeR + pctW(1.2) : p.x - nodeR - pctW(1.2) - lw, align = c > 0 ? 'left' : 'right';
        objects.push(label(it.nome, lx, p.y - Math.round(W * 0.026), lw, fsN, inkTitle, align, '600'));
        objects.push(label(it.desc, lx, p.y + Math.round(W * 0.004), lw, fsD, mutedBody, align));
      }
    });
    centerSpiral(cx, cy);
  }

  if (kind === 'contraste') {
    const n = items.length, top = pctH(n > 3 ? 45 : 47), step = pctH(n > 3 ? 7.6 : 8.8);
    const fs = Math.round(W * 0.024), colW = pctW(31), fsH = Math.round(W * 0.015);
    const head = (t: string, left: number, align: string) => objects.push({ ...label(t.toUpperCase(), left, top - pctH(6.2), colW, fsH, mutedBody, align, '700'), charSpacing: 200 });
    head(diagram?.sides?.a || 'De', pctW(10), 'right');
    head(diagram?.sides?.b || 'Para', pctW(59), 'left');
    items.forEach((it, i) => {
      const y = top + i * step;
      objects.push(label(it.nome, pctW(10), y - fs * 0.6, colW, fs, mutedBody, 'right'));
      objects.push(circle(pctW(44.5), y, W * 0.006, '', tint(0.5), 1.5));
      objects.push(line(pctW(44.5) + W * 0.006, y, pctW(54.5), y, tint(0.4), 1.5));
      objects.push(arrowHead(pctW(55.5), y, 0, W * 0.014, laranja));
      objects.push(label(it.desc, pctW(59), y - fs * 0.6, colW, fs, inkTitle, 'left', '600'));
    });
    closing(diagram?.support);
  }

  if (kind === 'convergencia') {
    const n = items.length, tx = pctW(74), ty = pctH(59), r = pctW(10), dotX = pctW(42);
    const y0 = pctH(44), y1 = pctH(74);
    items.forEach((it, i) => {
      const y = y0 + (i * (y1 - y0)) / Math.max(1, n - 1), ang = Math.atan2(ty - y, tx - dotX);
      objects.push(line(dotX, y, tx - (r + W * 0.012) * Math.cos(ang), ty - (r + W * 0.012) * Math.sin(ang), tint(0.35), 1.5));
      objects.push(circle(dotX, y, W * 0.008, solid));
      objects.push(label(it.nome, pctW(7), y - Math.round(W * 0.03), pctW(32), Math.round(W * 0.022), inkTitle, 'right', '600'));
      objects.push(label(it.desc, pctW(7), y + Math.round(W * 0.002), pctW(32), Math.round(W * 0.016), mutedBody, 'right'));
    });
    objects.push(circle(tx, ty, r + W * 0.012, '', laranja, 2));
    objects.push(circle(tx, ty, r, solid));
    const c = diagram?.center ?? '', fsC = Math.round(W * (c.length > 9 ? 0.022 : 0.026));
    objects.push(serif(c, tx - r + 6, ty - fsC * 0.6, r * 2 - 12, fsC, onSolid));
  }

  if (kind === 'matriz') {
    const cx = pctW(50), cy = pctH(59), hw = pctW(37), hh = pctH(18.5);
    objects.push(line(cx - hw, cy, cx + hw, cy, tint(0.45), 1.5));
    objects.push(line(cx, cy + hh, cx, cy - hh, tint(0.45), 1.5));
    objects.push(arrowHead(cx + hw + W * 0.008, cy, 0, W * 0.014, solid));
    objects.push(arrowHead(cx, cy - hh - W * 0.008, -Math.PI / 2, W * 0.014, solid));
    const fsA = Math.round(W * 0.015);
    objects.push({ ...label((diagram?.axes?.x ?? '').toUpperCase(), cx + hw - pctW(32), cy + pctH(0.9), pctW(32), fsA, mutedBody, 'right', '700'), charSpacing: 160 });
    objects.push({ ...label((diagram?.axes?.y ?? '').toUpperCase(), cx + pctW(1.6), cy - hh - pctH(0.6), pctW(36), fsA, mutedBody, 'left', '700'), charSpacing: 160 });
    const qw = pctW(31);
    items.slice(0, 4).forEach((it, i) => { // ordem: y alto/x baixo, y alto/x alto, y baixo/x baixo, y baixo/x alto
      const x = cx + (i % 2 ? hw / 2 : -hw / 2), y = cy + (i < 2 ? -hh / 2 : hh / 2);
      if (i === 1) objects.push(circle(x, y - pctH(4.8), W * 0.007, laranja));
      objects.push(label(it.nome, x - qw / 2, y - pctH(3.2), qw, Math.round(W * 0.024), inkTitle, 'center', '600'));
      objects.push(label(it.desc, x - qw / 2, y - pctH(0.3), qw, Math.round(W * 0.017), mutedBody, 'center'));
    });
  }

  // --- Assinatura: espiral laranja + MARCOS PICCINI no rodapé (não no D central) ---
  const centered = kind === 'mapa' || kind === 'ciclo';
  if (!centered) {
    const s = W * 0.042, sc = s / SPIRAL_NATIVE;
    objects.push({
      type: 'Image', version: '6.0.0', src: spiralUrl, crossOrigin: 'anonymous',
      left: Math.round(W / 2 - s / 2), top: Math.round(pctH(87) - s / 2), scaleX: sc, scaleY: sc,
      name: 'bee-spiral', filters: [{ type: 'BlendColor', color: laranja, mode: 'tint', alpha: 1 }],
    });
  }
  const nameFs = Math.round(W * 0.015);
  objects.push({
    type: 'Textbox', version: '6.0.0', text: 'MARCOS PICCINI',
    left: Math.round(W * 0.25), top: Math.round(pctH(centered ? 90 : 91) - nameFs / 2), width: Math.round(W * 0.5),
    fontSize: nameFs, fontFamily: FONT_SANS, fontWeight: '600',
    fill: onDark ? creme : azul, textAlign: 'center', charSpacing: 360, name: 'signature', selectable: false,
  });

  return kind==='camadas'&&(data.layers?.length??0)>=3?organizeLayerDiagram({version:'6.0.0',background,objects},W,H,'M03-B') as ComposedSlide:{ version: '6.0.0', background, objects };
}
