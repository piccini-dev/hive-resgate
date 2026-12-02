// Variação dentro do layout: a receita é ponto de partida, não molde. A partir de uma chave
// estável (a peça), a Hive muda paleta, alinhamento e altura do texto, sempre com os tokens e
// limites da marca. Mesma peça → mesma variação: refazer a imagem não troca o desenho.
import type { M01Recipe } from './composeM01';
import type { SequenceDirection } from './composeSequence';

export interface Arrangement { scheme: 'original' | 'invertido'; anchor: 'receita' | 'esquerda'; height: 'alto' | 'meio' | 'baixo' }

function hash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}
const pick = <T,>(options: readonly T[], n: number): T => options[n % options.length];

// Só a família de texto sobre cor. Com foto ou textura, a imagem já decide onde o texto vai;
// diagramas (M03) e convites (M04) têm geometria própria.
export function arrangementFor(recipe: M01Recipe, key: string): Arrangement | null {
  const roles = new Set(recipe.layer_stack.map((l) => l.role));
  if ((recipe.manifestacao_id ?? recipe.id.split('-')[0]) !== 'M01') return null;
  if (!roles.has('background') || !roles.has('headline') || roles.has('photo') || roles.has('texture')) return null;
  // Moldura e assinatura são centradas no compositor: o texto fica no eixo delas.
  const framed = roles.has('author_signature') || recipe.layer_stack.some((l) => l.role === 'structural_graphic' && String(l.source?.kind ?? '').includes('moldura'));
  const h = hash(`${recipe.id}:${key}`);
  return {
    scheme: pick(['original', 'invertido'] as const, h),
    anchor: framed ? 'receita' : pick(['receita', 'esquerda'] as const, h >>> 1),
    height: pick(framed ? (['meio', 'baixo'] as const) : (['alto', 'meio', 'baixo'] as const), h >>> 2),
  };
}

const INVERTED: Record<string, string> = { creme: 'azul_mp', azul_mp: 'creme', neutro_texto: 'neutro_linha' };
const LEFT_MARGIN = 9; // % da largura: a mesma margem das receitas alinhadas à esquerda

export function varyRecipe(recipe: M01Recipe, a: Arrangement): M01Recipe {
  const left = a.anchor === 'esquerda';
  const dy = a.height === 'alto' ? -7 : a.height === 'baixo' ? 7 : 0;
  const token = (t: unknown) => (a.scheme === 'invertido' && typeof t === 'string' && INVERTED[t]) || t;
  return {
    ...recipe,
    layer_stack: recipe.layer_stack.map((layer) => {
      const source = layer.source && { ...layer.source,
        ...('token' in layer.source ? { token: token(layer.source.token) } : {}),
        ...('token_color' in layer.source ? { token_color: token(layer.source.token_color) } : {}) };
      if (!layer.geometry) return { ...layer, source };
      const g = { ...layer.geometry };
      const w = typeof g.w === 'number' ? g.w : 0;
      if (layer.role === 'headline') {
        g.cy = (typeof g.cy === 'number' ? g.cy : 43) + dy;
        if (left) { g.align = 'left'; g.x = LEFT_MARGIN; g.w = Math.min(w + 8, 80); }
      } else if (left && (layer.role === 'bee_spiral_official' || layer.role === 'structural_graphic')) {
        g.cx = LEFT_MARGIN + w / 2; // borda esquerda alinhada ao texto
      }
      return { ...layer, source, geometry: g };
    }),
  };
}

// Carrossel e Stories: o conjunto ganha um fundo e uma composição de página, sorteados uma vez.
export function sequenceVariation(key: string): Pick<SequenceDirection, 'theme' | 'style'> {
  const h = hash(key);
  return { theme: pick(['claro', 'escuro'] as const, h), style: pick(['editorial', 'centro', 'margem'] as const, h >>> 1) };
}
