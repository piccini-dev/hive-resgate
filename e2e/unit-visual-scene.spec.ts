import { expect, test } from '@playwright/test';
import { DRAWINGS } from './helpers/drawing-fixture';
import { declinesDiagram, drawingPrompt, readDrawing, retryPrompt, type Drawing } from '../supabase/functions/_shared/diagram-drawing';
import { isScene, normalizeScene, sceneImagePrompt, scenePrompt } from '../supabase/functions/_shared/visual-scene';
import { composeM01, type M01Recipe } from '../src/lib/hive/composeM01';
import { composeM03 } from '../src/lib/hive/composeM03';
import { DARK_TEXT } from '../src/lib/hive/imageZone';
import { bgGatePending } from '../src/lib/hive/bgGate';

type Obj = { type: string; name?: string; text?: string; top: number; left: number; width: number; height: number; textAlign?: string; fill?: unknown; src?: string };
const cena = 'Duas mesas iguais, uma perfeitamente posta e outra vazia, ligadas pela mesma toalha esticada.';

test('M05: a cena precisa de dinâmica e descrição concreta; campos fora do contrato têm saída segura', () => {
  expect(normalizeScene({ dinamica: 'x', cena: 'curta' })).toBeNull();
  expect(normalizeScene({ cena })).toBeNull();
  expect(normalizeScene('texto solto')).toBeNull();
  expect(normalizeScene({ dinamica: 'Cada área acerta e o conjunto piora', cena, luz: 'neon', respiro: 'meio' })).toMatchObject({ cena, luz: 'claro', respiro: 'topo', alinhar: 'esquerda', acento: '' });
});

test('M05: o pedido leva a intenção do modelo e as cenas recentes; a imagem nunca leva texto nem laranja sem função', () => {
  expect(scenePrompt('M05-C', ['Pedras empilhadas'])).toContain('PARADOXO');
  expect(scenePrompt('M05-C', ['Pedras empilhadas'])).toContain('- Pedras empilhadas');
  expect(scenePrompt('M05-A', [])).not.toContain('Cenas recentes');
  const base = normalizeScene({ dinamica: 'd', cena, acento: 'o fio da toalha', luz: 'escuro', respiro: 'baixo' })!;
  expect(sceneImagePrompt(base)).toContain('o fio da toalha');
  expect(sceneImagePrompt(base)).toContain('40% inferiores');
  expect(sceneImagePrompt({ ...base, respiro: 'direita' })).toContain('metade direita');
  expect(sceneImagePrompt({ ...base, acento: '' })).toContain('Sem nenhum elemento em laranja');
  expect(sceneImagePrompt(base)).toContain('Sem texto');
});

test('M05: imagem criada por IA espera aprovação humana', () => {
  expect(isScene('M05-B')).toBe(true);
  expect(bgGatePending({ visual_decision: { variant: 'M05-B' }, metadata: {} })).toBe(true);
  expect(bgGatePending({ visual_decision: { variant: 'M05-B' }, metadata: { bg_approved: true } })).toBe(false);
});

test('M05: o título ocupa o lugar que a cena reservou, e o véu tem a cor da zona', () => {
  const recipe: M01Recipe = { id: 'M05-A', manifestacao_id: 'M05', nome: 'Contraste', limites: { max_linhas: 3 }, layer_stack: [
    { role: 'photo' }, { role: 'readability_overlay' }, { role: 'headline', source: { token_color: 'creme' }, geometry: { x: 9, w: 80, align: 'left' } }, { role: 'bee_spiral_official', geometry: { w: 6, cx: 90, cy: 93 } }] };
  const slide = (layout: Parameters<typeof composeM01>[0]['layout']) => {
    const objects = composeM01({ recipe, colors: {}, spiralUrl: '/s.png', text: 'Todas as partes estão certas. O todo está errado.', canvas: { w: 1080, h: 1350 },
      assets: { photos: [{ url: 'cena', width: 1080, height: 1350 }] }, layout }).objects as Obj[];
    return { title: objects.find((o) => o.name === 'headline')!, veil: JSON.stringify(objects.find((o) => o.name === 'overlay')!.fill) };
  };
  expect(slide({ zone: 'top', textColor: DARK_TEXT }).veil).toContain('239,232,219');
  expect(slide({ zone: 'top', textColor: '#F1E9DA' }).veil).toContain('11,17,30');
  const right = slide({ zone: 'bottom', side: 'right' }).title, left = slide({ zone: 'bottom', side: 'left' }).title;
  expect(right.left).toBeGreaterThan(540);
  expect(right.left + right.width).toBeLessThanOrEqual(1080);
  expect(left.left + left.width).toBeLessThan(540);
  expect(slide({ zone: 'top', align: 'center' }).title.textAlign).toBe('center');
});

const m03 = (title: string, diagram: Drawing | null, canvas = { w: 1080, h: 1350 }) => composeM03({ colors: {}, spiralUrl: '/s.png', text: title, canvas, diagram }).objects as Obj[];
const circle = (id: string, x: number, y: number, texto: string) => ({ tipo: 'circulo', id, x, y, r: 12, estilo: 'contorno', texto });
const drawing = (elementos: unknown[]) => ({ estrutura: 'teste', titulo: { x: 12, y: 9, w: 76, h: 20, alinhar: 'centro' }, elementos });
const problemsOf = (elementos: unknown[]) => readDrawing(drawing(elementos), 'Título curto')!.problems.join('\n');

test('M03: desenhos de estruturas diferentes viram arte, com as palavras inteiras e dentro da tela', () => {
  for (const { title, raw } of DRAWINGS) {
    const read = readDrawing(raw, title)!;
    expect(read.problems, title).toEqual([]);
    // Reabrir a peça lê o desenho gravado: nada muda.
    expect(readDrawing(JSON.parse(JSON.stringify(read.drawing)), title)!.drawing).toEqual(read.drawing);
    for (const canvas of [{ w: 1080, h: 1350 }, { w: 1080, h: 1920 }]) {
      const objects = m03(title, read.drawing, canvas), words = objects.map((o) => (o.text ?? '').replace(/\n/g, ' '));
      for (const e of raw.elementos as Array<{ texto?: string }>) if (e.texto) expect(words).toContain(e.texto);
      expect(words).toContain(title);
      for (const o of objects.filter((o) => o.type === 'Textbox')) { expect(o.left).toBeGreaterThanOrEqual(0); expect(o.left + o.width).toBeLessThanOrEqual(canvas.w); expect(o.top).toBeLessThan(canvas.h); }
      // A marca assina embaixo; nunca ocupa o centro da ideia.
      expect(objects.filter((o) => o.src === '/s.png').map((o) => o.top > canvas.h * 0.7)).toEqual([true]);
    }
  }
});

test('M03: o destaque continua colorido quando quebra de linha', () => {
  const { title, highlight, raw } = DRAWINGS[0];
  const headline = composeM03({ colors: {}, spiralUrl: '/s.png', text: title, highlight: { target: highlight! }, canvas: { w: 1080, h: 1350 }, diagram: readDrawing(raw, title)!.drawing }).objects[0] as { text: string; styles: Record<string, Record<string, object>> };
  const painted = headline.text.split('\n').map((l, i) => [...l].filter((_, c) => headline.styles[i]?.[c]).join('')).filter(Boolean);
  expect(painted.join(' ')).toBe(highlight);
});

test('M03: a conferência aponta texto sobreposto, cortado ou fora da área e ligação solta', () => {
  const a = circle('a', 25, 50, 'Meta'), b = circle('b', 75, 50, 'Vínculo');
  expect(problemsOf([a, b, { tipo: 'ligacao', de: 'a', para: 'b', seta: 'fim' }])).toBe('');
  expect(problemsOf([a, b, { tipo: 'ligacao', de: 'a', para: 'sumiu' }])).toContain('não existe');
  expect(problemsOf([a, { ...b, x: 92 }])).toContain('sai da área');
  expect(problemsOf([a, { ...b, texto: 'Interdependência organizacional' }])).toContain('não cabe dentro');
  expect(problemsOf([a, b, { tipo: 'texto', x: 18, y: 48, w: 20, papel: 'nome', texto: 'Por cima' }])).toContain('em cima de');
  expect(problemsOf([a, b, circle('c', 50, 50, 'Meio'), { tipo: 'ligacao', de: 'a', para: 'b' }])).toContain('atravessa "c"');
  expect(problemsOf([a, b, { tipo: 'caminho', id: 'l', pontos: [[10, 50], [40, 50]] }])).toContain('A linha de "l" passa por cima');
  expect(problemsOf([{ tipo: 'texto', x: 10, y: 50, w: 60, texto: 'Só texto' }])).toContain('Falta o desenho');
  expect(retryPrompt(drawing([a]), ['Falta X.'])).toContain('- Falta X.');
});

test('M03: sem desenho não há arte de exemplo; texto sem estrutura é recusado', () => {
  expect(() => m03('Título', null)).toThrow('não tem desenho pronto');
  expect(readDrawing({ form: 'camadas', items: [{ nome: 'Visível' }] }, 'Título')).toBeNull();
  expect(drawingPrompt('M03-B', ['duas curvas'])).toContain('- duas curvas');
  expect(drawingPrompt('M03-B', [])).toContain('"estrutura":"nenhuma"');
  expect([declinesDiagram({ estrutura: 'nenhuma' }), declinesDiagram({ estrutura: 'duas curvas' }), declinesDiagram(null)]).toEqual([true, false, false]);
});
