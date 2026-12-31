import type { Content, FormatCapability, PieceFormat, PiecePlan, UserPost, AcjId } from '@/types';
import { ACJ_IDS } from '@/types/acj';
export type TemplateFamily = 'M01' | 'M02' | 'M03' | 'M05';
export interface ProductionItem {
  library_chunk_id?: string; source_title?: string; source_preview?: string;
  content_id: string; platform: 'instagram' | 'linkedin'; format: PieceFormat; approach: string; purpose: string;
  architecture: string | null; template_family: TemplateFamily; editorial_slug: string;
  discovery_ids: string[];
  intent_scope?: 'recorte'; acj_primary?: AcjId; acj_secondary?: AcjId | null; acj_rationale?: string;
}
export interface ProductionProposal { summary: string; items: ProductionItem[] }
// These labels describe the existing compositors/recipes, rather than renamed registry headings.
export const FAMILY_LABELS: Record<TemplateFamily, string> = { M01: 'M01 · Texto e atmosfera', M02: 'M02 · Presença e fotografia', M03: 'M03 · Relações e mapas conceituais', M05: 'M05 · Metáfora visual' };
// available (mãe → ids de material livre) só no fluxo do estoque; sem ele, o material não é exigido.
export function productionProblems(items: ProductionItem[], bases: Content[], caps: FormatCapability[], families: string[], editorials: string[], available?: Map<string, string[]>): string[] {
  const errors: string[] = [];
  if (!items.length || items.length > 40) errors.push('Selecione de 1 a 40 peças.');
  const seen = new Set<string>(), usedMaterial = new Set<string>();
  items.forEach((p, i) => {
    const prefix = `Peça ${i + 1}: `;
    if (p.library_chunk_id) {
      if (p.content_id || !available || p.intent_scope!=='recorte' || p.discovery_ids.length>1 || usedMaterial.has(p.library_chunk_id))
        errors.push(prefix+'confira a fonte da Biblioteca.');
      usedMaterial.add(p.library_chunk_id);
    } else if (!bases.some(c => c.id === p.content_id && c.status === 'validated')) errors.push(prefix + 'escolha uma base validada.');
    if (!caps.some(c => c.platform === p.platform && c.format === p.format) || p.format === 'reel') errors.push(prefix + 'formato ainda sem produção disponível.');
    if (!families.includes(p.template_family)) errors.push(prefix + 'família visual indisponível nesta marca.');
    if (!editorials.includes(p.editorial_slug)) errors.push(prefix + 'escolha uma editoria disponível.');
    if (!p.approach.trim() || !p.purpose.trim()) errors.push(prefix + 'explique a abordagem e o propósito.');
    if (p.intent_scope === 'recorte' && (!p.acj_primary || !ACJ_IDS.includes(p.acj_primary) || !p.acj_rationale?.trim() || (p.acj_secondary != null && (!ACJ_IDS.includes(p.acj_secondary) || p.acj_secondary === p.acj_primary)))) errors.push(prefix + 'a intenção relacional da Hive está incompleta. Solicite outra proposta.');
    const key = [p.content_id, p.platform, p.format, p.editorial_slug, p.approach.trim().toLowerCase()].join('|');
    if (seen.has(key)) errors.push(prefix + 'repete a mesma abordagem de outra peça. Diferencie sua contribuição.');
    seen.add(key);
    if (available) {
      const ids = p.discovery_ids ?? [], free = available.get(p.content_id) ?? [];
      if ((!ids.length && p.intent_scope!=='recorte') || ids.length > 2 || ids.some(id => (!p.library_chunk_id&&!free.includes(id)) || usedMaterial.has(id)) || new Set(ids).size !== ids.length) {
        errors.push(prefix + 'escolha material ainda não usado deste conteúdo-mãe.');
      }
      ids.forEach(id => usedMaterial.add(id));
    }
  });
  return errors;
}
export const pendingProduction = (pieces: UserPost[]) => pieces.filter(p => ['idea', 'draft', 'pending_approval'].includes(p.status) && !p.metadata?.delivery_of);
export const editorialPieces = (pieces: UserPost[]) => pieces.filter(p => !p.metadata?.delivery_of);
// Peças da escolha de contas: as do lote atual e as aprovadas de lotes anteriores da semana, que
// ficavam prontas e sem nenhum lugar para receber conta quando uma produção nova era criada.
export const destinationPieces = (pieces: UserPost[], batch?: string) => editorialPieces(pieces).filter(p => p.status !== 'archived'
  && (!batch || p.metadata?.production_batch_id === batch || (p.status === 'approved' && p.metadata?.production_flow === 'base_v2')));
// reserve_production_piece cria a peça vazia antes de gerar o texto (e a reaproveita
// ao retomar). Enquanto nada foi escrito, ela não é pendência nem peça para o produtor.
export const isEmptyProductionShell = (p: Pick<UserPost,'status'|'caption'|'carousel_text'|'metadata'>): boolean =>
  p.metadata?.production_flow === 'base_v2' && p.status === 'pending_approval'
  && !String(p.caption ?? '').trim() && !String(p.carousel_text?.quote ?? '').trim();
export const samePlan = (a: ProductionItem[], b: ProductionItem[]) => JSON.stringify(a) === JSON.stringify(b);
export const canReviewProduction = (piece: UserPost, plans: PiecePlan[], batch?: string): boolean => !batch || ['approved','scheduled','published'].includes(piece.status)
  || plans.some(p=>p.id===piece.plan_id && p.production_batch_id===batch && p.status==='produced');

// Recortes com uma repetição concreta já confirmada não melhoram só porque o
// usuário clica "Retomar". Precisam de outra abordagem aprovada pelo produtor.
// Falhas transitórias (renderização/recurso) continuam na fila de retomada.
export function needsEditorialRebrief(plan: Pick<PiecePlan,'generation_error'>): boolean {
  return typeof plan.generation_error === 'string'
    && plan.generation_error.startsWith('Este texto retomou um argumento já publicado nesta marca:');
}

// A Hive resolve sozinha a peça barrada por repetição: pede à função outro material do mesmo
// conteúdo-mãe e escreve de novo. Uma troca por rodada, para a espera não crescer sem limite.
export async function writeWithFreshMaterial<T>(plan: Pick<PiecePlan,'generation_error'|'discovery_ids'>, write: (swap: boolean) => Promise<T>): Promise<T> {
  const stock = (plan.discovery_ids?.length ?? 0) > 0;
  try { return await write(stock && needsEditorialRebrief(plan)); }
  catch (e) {
    if (!stock || !needsEditorialRebrief({ generation_error: (e as Error).message })) throw e;
    return write(true);
  }
}
