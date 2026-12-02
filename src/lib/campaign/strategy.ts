// Estratégia da campanha: mix % das 5 funções + matriz de intensidade.
import type { CampaignStrategy, IntensityLevel, StrategicFunction, StrategyBlock, StrategyMix } from '@/types';
import { FUNCTION_LABELS, STRATEGIC_FUNCTIONS } from '@/types';

// Inteiros não negativos somando exatamente 100 (maior resto). Espelha o servidor.
export function normalizeMix(raw: Partial<Record<StrategicFunction, number>>): StrategyMix {
  const vals = STRATEGIC_FUNCTIONS.map((f) => Math.max(0, Number(raw[f]) || 0));
  const total = vals.reduce((a, b) => a + b, 0);
  if (total <= 0) return { presenca: 20, posicionamento: 20, autoridade: 20, relacionamento: 20, produtos: 20 };
  const exact = vals.map((v) => (v / total) * 100);
  const out = exact.map(Math.floor);
  let rest = 100 - out.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (rest <= 0) break; out[i]++; rest--; }
  return Object.fromEntries(STRATEGIC_FUNCTIONS.map((f, i) => [f, out[i]])) as StrategyMix;
}

export const mixTotal = (m: Partial<StrategyMix>) => STRATEGIC_FUNCTIONS.reduce((a, f) => a + (Number(m[f]) || 0), 0);

// Divide `weeks` semanas em até 4 blocos contíguos (as 4 fases da estratégia).
// 8 → [1-2][3-4][5-6][7-8] · 4 → [1][2][3][4] · 12 → [1-3]… · 6 → [1-2][3-4][5][6]
export function blocksForWeeks(weeks: number): Array<[number, number]> {
  const n = Math.min(4, Math.max(1, weeks));
  const base = Math.floor(weeks / n), extra = weeks % n;
  const out: Array<[number, number]> = [];
  let w = 1;
  for (let i = 0; i < n; i++) {
    const len = base + (i < extra ? 1 : 0);
    out.push([w, w + len - 1]);
    w += len;
  }
  return out;
}

// Com menos de 4 blocos, pega as fases proporcionalmente (início…fim).
const phaseAt = (i: number, blocks: number, phases: number) => (blocks === 1 ? 0 : Math.round((i * (phases - 1)) / (blocks - 1)));

// Mapeia as 4 fases (vindas da IA) pros blocos de semanas da duração escolhida.
export function phasesToMatrix(phases: Array<Record<StrategicFunction, IntensityLevel>>, weeks: number): StrategyBlock[] {
  const blocks = blocksForWeeks(weeks);
  return blocks.map(([a, b], i) => ({ weeks: a === b ? `${a}` : `${a}–${b}`, levels: phases[phaseAt(i, blocks.length, phases.length)] ?? phases[0] }));
}

type Phases = Array<Record<StrategicFunction, IntensityLevel>>;
// Linha estratégica: o objetivo de cada bloco de semanas. Usa o que a Hive escreveu para essa
// duração; senão, o das 4 semanas; senão (função antiga ou IA fora), as funções em alta na fase.
export function weeklyFocus(s: { phases: Phases; weekly_focus?: Record<string, string[]> }, weeks: number): string[] {
  const blocks = blocksForWeeks(weeks);
  const exact = s.weekly_focus?.[String(weeks)];
  if (exact?.length === blocks.length) return exact;
  const four = s.weekly_focus?.['4'];
  return blocks.map((_, i) => {
    if (four?.length === 4) return four[phaseAt(i, blocks.length, 4)];
    const levels = s.phases[phaseAt(i, blocks.length, s.phases.length)] ?? s.phases[0] ?? {};
    const top = STRATEGIC_FUNCTIONS.filter((f) => levels[f] === 'alto').slice(0, 2);
    return top.length ? `Foco em ${top.map((f) => FUNCTION_LABELS[f].toLowerCase()).join(' e ')}.` : '';
  });
}

// Estratégia persistida na campanha (matriz já expandida pra duração final).
export function finalizeStrategy(
  s: { mix: StrategyMix; rationale: string; phases: Phases; recommended_weeks: number; duration_rationale: string; weekly_focus?: Record<string, string[]> },
  weeks: number,
  focus: string[] = weeklyFocus(s, weeks),
): CampaignStrategy & { phases: typeof s.phases } {
  return {
    mix: normalizeMix(s.mix),
    rationale: s.rationale,
    matrix: phasesToMatrix(s.phases, weeks).map((b, i) => ({ ...b, ...(focus[i]?.trim() ? { focus: focus[i].trim() } : {}) })),
    recommended_weeks: s.recommended_weeks,
    duration_rationale: s.duration_rationale,
    phases: s.phases,
  };
}

// Paleta das campanhas (barras/timeline da agenda). Legível em claro e escuro.
export const CAMPAIGN_PALETTE = ['#10B981', '#6366F1', '#F97316', '#EC4899', '#0EA5E9', '#EAB308'];
