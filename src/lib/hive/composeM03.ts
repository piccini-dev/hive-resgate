// Compositor da Hive — M03 (Conceito / Lente): infográficos. Não há desenho pronto: a Hive compõe cada
// um a partir do texto (hive-decide, _shared/diagram-drawing.ts) e aqui ele ganha a marca: paleta
// oficial, Playfair no título, Inter no apoio e a assinatura. NÃO altera o texto (EDITORIAL_LOCKED).

import { layoutText } from '@/lib/templates/layout';
import { AREA, center, fillAt, fitTitle, LABEL_SIZE, linkLine, nodeText, pathPoints, wrap, type Box, type Drawing, type Fill, type Pt } from '../../../supabase/functions/_shared/diagram-drawing';
import type { ComposedSlide } from './composeM01';

const FONT_SERIF = 'Playfair Display';
const FONT_SANS = 'Inter';
const SPIRAL_NATIVE = 1080;
const ALIGN = { esquerda: 'left', centro: 'center', direita: 'right' } as const;
const DASH = [6, 7];

export interface ComposeM03Input {
  colors: Record<string, string>;
  spiralUrl: string;
  text: string;
  highlight?: { target: string } | null;
  canvas: { w: number; h: number };
  diagram?: Drawing | null;
}

// Trecho de destaque em laranja (uma ocorrência), mesmo quando ele continua na linha de baixo.
function highlightStyles(lines: string[], target: string, fill: string): Record<number, Record<number, object>> {
  const needle = target.trim().toLowerCase(), at = needle ? lines.join(' ').toLowerCase().indexOf(needle) : -1;
  const styles: Record<number, Record<number, object>> = {};
  let start = 0;
  if (at >= 0) lines.forEach((line, li) => {
    for (let c = 0; c < line.length; c++) if (start + c >= at && start + c < at + needle.length) (styles[li] ??= {})[c] = { fill };
    start += line.length + 1;
  });
  return styles;
}

export function composeM03({ colors, spiralUrl, text, highlight, canvas, diagram: d }: ComposeM03Input): ComposedSlide {
  if (!d?.elementos?.length) throw new Error('Este modelo não tem desenho pronto: a Hive compõe um a partir do texto. Peça uma nova proposta.');
  const W = canvas.w, H = canvas.h;
  // A área de 100 × 125 fica centrada em qualquer formato (feed, stories).
  const s = Math.min(W / 100, H / 125), ox = (W - 100 * s) / 2, oy = (H - 125 * s) / 2;
  const round = (v: number) => Math.round(v * 10) / 10;
  const px = (x: number) => round(ox + x * s), py = (y: number) => round(oy + y * s), len = (v: number) => round(v * s);

  const laranja = colors.laranja ?? '#E08A3C', creme = colors.creme ?? '#EFE8DB', azul = colors.azul_mp ?? '#1C2E4A';
  const dark = d.fundo === 'escuro', background = dark ? azul : creme, ink = dark ? creme : azul;
  const tint = (a: number) => (dark ? `rgba(239,232,219,${a})` : `rgba(28,46,74,${a})`);
  const inkOn = (f: Fill | null) => (f === 'cheio' ? background : f === 'destaque' ? azul : ink);

  const area = (f: Fill, dashed: boolean) => ({
    version: '6.0.0', selectable: false,
    fill: f === 'cheio' ? ink : f === 'destaque' ? laranja : f === 'suave' ? tint(0.1) : 'transparent',
    stroke: f === 'contorno' ? tint(0.7) : f === 'suave' ? tint(0.3) : '', strokeWidth: f === 'contorno' || f === 'suave' ? 3 : 0,
    ...(dashed ? { strokeDashArray: DASH } : {}),
  });
  const stroke = (path: string, color: string, dashed: boolean): object =>
    ({ type: 'Path', version: '6.0.0', path, fill: '', stroke: color, strokeWidth: 4, selectable: false, ...(dashed ? { strokeDashArray: DASH } : {}) });
  const arrow = (at: Pt, from: Pt, fill: string): object => {
    const a = Math.atan2(at[1] - from[1], at[0] - from[0]);
    const wing = (k: number) => `${px(at[0] - 2 * Math.cos(a + k))} ${py(at[1] - 2 * Math.sin(a + k))}`;
    return { type: 'Path', version: '6.0.0', path: `M ${px(at[0])} ${py(at[1])} L ${wing(-0.42)} L ${wing(0.42)} Z`, fill, stroke: '', selectable: false };
  };
  const through = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'} ${px(p[0])} ${py(p[1])}`).join(' ');
  // Quebra medida com a fonte real, no corpo que a conferência aprovou. `middle`: centrado na altura prevista.
  const words = (t: string, box: Box, size: number, maxLines: number, fill: string, align: string, font: { weight: string; serif?: boolean }, middle = false): object => {
    const fontFamily = font.serif ? FONT_SERIF : FONT_SANS, max = Math.round(size * s);
    const { fontSize, lines } = layoutText(t, { textWidth: len(box.w), maxLines, maxFontSize: max, minFontSize: Math.round(max * 0.85), fontFamily, fontWeight: font.weight, balance: false, step: 1 });
    return { type: 'Textbox', version: '6.0.0', text: lines.join('\n'), left: px(box.x), width: len(box.w),
      top: middle ? round(py(box.y) + (len(box.h) - lines.length * fontSize * 1.2) / 2) : py(box.y),
      fontSize, fontFamily, fontWeight: font.weight, ...(font.serif ? { fontStyle: 'italic' } : {}), fill, textAlign: align, lineHeight: 1.2, selectable: false };
  };

  // Formas atrás, ligações no meio, textos na frente.
  const shapes: object[] = [], links: object[] = [], texts: object[] = [];
  for (const e of d.elementos) {
    if (e.tipo === 'ligacao') {
      const l = linkLine(d, e), color = e.destaque ? laranja : tint(0.75);
      if (!l) continue;
      links.push(stroke(`M ${px(l.from[0])} ${py(l.from[1])} ${e.curva ? `Q ${px(l.ctrl[0])} ${py(l.ctrl[1])}` : 'L'} ${px(l.to[0])} ${py(l.to[1])}`, color, e.tracejado));
      if (e.seta !== 'nenhuma') links.push(arrow(l.to, e.curva ? l.ctrl : l.from, color));
      if (e.seta === 'ambas') links.push(arrow(l.from, e.curva ? l.ctrl : l.to, color));
      continue;
    }
    if (e.tipo === 'texto') {
      const size = LABEL_SIZE[e.papel], lines = wrap(e.texto, e.w, size)?.length ?? 3;
      const x = e.alinhar === 'centro' ? e.x + e.w / 2 : e.alinhar === 'direita' ? e.x + e.w - 1 : e.x + 1, behind = fillAt(d, [x, e.y + size / 2]);
      texts.push(words(e.texto, { ...e, h: 0 }, size, lines, behind ? inkOn(behind) : e.papel === 'apoio' ? tint(0.75) : ink, ALIGN[e.alinhar],
        { weight: e.papel === 'nome' ? '600' : '400', serif: e.papel === 'fecho' }));
      continue;
    }
    if (e.tipo === 'circulo') shapes.push({ type: 'Circle', left: px(e.x - e.r), top: py(e.y - e.r), radius: len(e.r), ...area(e.estilo, e.tracejado) });
    else if (e.tipo === 'retangulo') shapes.push({ type: 'Rect', left: px(e.x), top: py(e.y), width: len(e.w), height: len(e.h), rx: len(e.canto), ry: len(e.canto), ...area(e.estilo, e.tracejado) });
    else {
      const pts = pathPoints(e);
      if (e.fechado) shapes.push({ type: 'Path', path: `${through(pts)} Z`, ...area(e.estilo, e.tracejado) });
      else {
        const color = e.estilo === 'destaque' ? laranja : e.estilo === 'cheio' ? ink : tint(e.estilo === 'suave' ? 0.35 : 0.7);
        shapes.push(stroke(through(pts), color, e.tracejado));
        if (e.seta) shapes.push(arrow(pts[pts.length - 1], pts[pts.length - 2], color));
      }
    }
    const inner = e.texto ? nodeText(e) : null;
    if (inner) texts.push(words(e.texto, inner.box, inner.size, inner.lines, inkOn(fillAt(d, center(e))), 'center', { weight: '600' }, true));
  }

  const t = d.titulo, fit = fitTitle(text, t);
  if (!fit) throw new Error('Este texto não cabe no espaço do título deste desenho. Encurte a frase ou peça uma nova proposta.');
  const { fontSize, lines } = layoutText(text, { textWidth: len(t.w), maxLines: fit.lines, maxFontSize: Math.round(fit.size * s), minFontSize: Math.round(3.2 * s),
    fontFamily: FONT_SERIF, fontWeight: 'bold', balance: true, step: 2 });
  const styles = highlight?.target ? highlightStyles(lines, highlight.target, laranja) : {};
  const mark = 4.2 * s, foot = AREA.bottom + 7.75;
  return { version: '6.0.0', background, objects: [
    { type: 'Textbox', version: '6.0.0', text: lines.join('\n'), left: px(t.x), top: py(t.y), width: len(t.w), fontSize, fontFamily: FONT_SERIF, fontWeight: 'bold',
      fill: ink, textAlign: ALIGN[t.alinhar], lineHeight: 1.1, editable: true, name: 'headline', ...(Object.keys(styles).length ? { styles } : {}) },
    ...shapes, ...links, ...texts,
    { type: 'Image', version: '6.0.0', src: spiralUrl, crossOrigin: 'anonymous', left: round(W / 2 - mark / 2), top: round(py(foot) - mark / 2),
      scaleX: mark / SPIRAL_NATIVE, scaleY: mark / SPIRAL_NATIVE, name: 'bee-spiral', filters: [{ type: 'BlendColor', color: laranja, mode: 'tint', alpha: 1 }] },
    { type: 'Textbox', version: '6.0.0', text: 'MARCOS PICCINI', left: round(W * 0.25), top: py(foot + 4.2), width: round(W * 0.5), fontSize: Math.round(1.5 * s),
      fontFamily: FONT_SANS, fontWeight: '600', fill: ink, textAlign: 'center', charSpacing: 360, name: 'signature', selectable: false },
  ] };
}
