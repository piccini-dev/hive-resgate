// Identidade em RASCUNHO (Fase 3 · Minha identidade): a configuração atual da marca com as
// propostas de uma sessão sobrepostas — sem gravar nada. Usado para propor blocos com o que
// já foi entendido e para CALIBRAR (gerar amostras com o perfil ainda não ativado).
import { fetchRest } from './gemini.ts';
import { brandOfUser, compose, focusEditorialAudience, type ResolvedContext } from './context.ts';
import { narrationEmitter, selectedEditorials, setupRevision, sameRevision, withEditorialNarration } from './setup-contract.ts';

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
export const ZERO = '00000000-0000-0000-0000-000000000000';
const isUuid = (x: unknown) => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);

export interface Identity {
  brand: Row; genesis: Row | null; emitters: Row[]; fronts: Row[]; audiences: Row[]; profiles: Row[];
  products: Row[]; editorials: Row[]; directives: number; knowledge: number;
}

export async function loadIdentity(brandId: string): Promise<Identity | null> {
  const [brand] = await fetchRest<Row[]>(`/brands?id=eq.${brandId}&select=id,workspace_id,name,essence,is_default`);
  if (!brand) return null;
  const B = `brand_id=eq.${brandId}`;
  const [genesis, emitters, fronts, audiences, profiles, products, editorials, directives, knowledge] = await Promise.all([
    fetchRest<Row[]>(`/genesis_core?${B}&select=pergunta_fundadora,pergunta_silenciosa,produto_real,frase_organizadora,missao,persona_nome,persona_postura,voz_como_escreve,voz_verbos,voz_nunca&limit=1`),
    fetchRest<Row[]>(`/emitters?${B}&status=neq.archived&select=*&order=created_at`),
    fetchRest<Row[]>(`/business_fronts?${B}&status=neq.archived&select=*&order=created_at`),
    fetchRest<Row[]>(`/audiences?${B}&status=neq.archived&select=*&order=created_at`),
    fetchRest<Row[]>(`/communication_profiles?${B}&status=neq.archived&select=*&order=is_default.desc,created_at`),
    fetchRest<Row[]>(`/bee_products?${B}&select=id,slug,name,promessa&order=name`),
    fetchRest<Row[]>(`/bee_editorials?${B}&is_active=eq.true&select=*&order=position`),
    fetchRest<Row[]>(`/bee_directives?${B}&ativo=eq.true&select=id`),
    fetchRest<Row[]>(`/knowledge_documents?${B}&select=id&limit=500`),
  ]);
  return { brand, genesis: genesis[0] ?? null, emitters, fronts, audiences, profiles, products, editorials, directives: directives.length, knowledge: (knowledge ?? []).length };
}

type Proposals = Record<string, { status?: string; items?: Row[]; essence?: string } | undefined>;
const LIVE = new Set(['proposed', 'accepted']);
const FIELDS: Record<string, string[]> = {
  emitters: ['kind', 'name', 'voice', 'authority', 'first_person', 'speaking_rules', 'facts_status'],
  fronts: ['name', 'slug', 'description', 'territories'],
  audiences: ['name', 'definition', 'situations', 'needs', 'language_notes', 'status', 'notes'],
  profiles: ['name', 'positioning', 'expression', 'cta_policy', 'status', 'needs_recalibration', 'narration_policy'],
  editorials: ['name', 'slug', 'description', 'objetivo', 'territorio', 'perguntas', 'material', 'exemplo', 'fazer', 'evitar', 'tom', 'structure_template', 'emotional_sequence', 'audience', 'curation_status', 'selected', 'source_ref'],
};

// Sobrepõe as propostas (vivas) à identidade atual. Chaves = ref (uuid existente ou "new:<chave>").
export function overlay(id: Identity, proposals: Proposals): Identity {
  const out: Identity = { ...id, brand: { ...id.brand }, emitters: [...id.emitters], fronts: [...id.fronts], audiences: [...id.audiences], profiles: [...id.profiles], editorials: [...id.editorials] };
  const bp = proposals.brand;
  if (bp && LIVE.has(bp.status ?? '') && bp.essence) out.brand.essence = bp.essence;
  for (const block of ['emitters', 'fronts', 'audiences', 'profiles', 'editorials'] as const) {
    const blk = proposals[block];
    if (!blk || !LIVE.has(blk.status ?? '')) continue;
    for (const it of blk.items ?? []) {
      const pick: Row = {};
      for (const f of FIELDS[block]) if (it[f] !== undefined && it[f] !== null) pick[f] = it[f];
      if ((block === 'audiences' || block === 'editorials') && it.front_ref) pick.front_id = it.front_ref;
      if (block === 'profiles') {
        if (it.emitter_ref) pick.emitter_id = it.emitter_ref;
        if (it.front_ref) pick.front_id = it.front_ref;
        if ('primary_audience_ref' in it) pick.primary_audience_id = it.primary_audience_ref;
        if (Array.isArray(it.secondary_audience_refs)) pick.secondary_audience_ids = it.secondary_audience_refs;
        if (Array.isArray(it.priority_audience_refs)) pick.priority_audience_ids = it.priority_audience_refs;
        if (Array.isArray(it.offers)) pick.offer_ids = id.products.filter((p) => it.offers.includes(p.slug)).map((p) => p.id);
      }
      if (it.action === 'create') out[block].push({ id: it.ref, version: 0, ...pick, _draft: true });
      else if (it.action === 'update') out[block] = out[block].map((r) => (r.id === it.ref ? { ...r, ...pick, _changed: true } : r));
      else if (it.action === 'archive') out[block] = out[block].filter((r) => r.id !== it.ref);
    }
  }
  out.profiles = out.profiles.map((p) => withEditorialNarration(p, proposals.editorials));
  return out;
}

// Contexto do perfil em rascunho (para calibrar). Ids ainda não criados viram ZERO (sem lições/diretrizes por escopo).
export async function draftContext(userId: string, sessionId: string, profileRef: string, options?: { editorial_ref?: string; narrator?: 'default' | 'authorial'; context_revision?: Row }): Promise<ResolvedContext | null> {
  const [s] = await fetchRest<Row[]>(`/setup_sessions?id=eq.${sessionId}&user_id=eq.${userId}&select=*`);
  if (!s?.brand_id) return null;
  const brand = await brandOfUser(userId, s.brand_id);
  if (!brand) return null;                                   // sem acesso à marca da sessão
  const base = await loadIdentity(s.brand_id);
  if (!base) return null;
  if (options && (!sameRevision(options.context_revision, setupRevision(s)) || !['accepted', 'skipped'].includes(s.proposals?.profiles?.status) || s.proposals?.editorials?.status !== 'accepted')) throw new Error('Revise e aceite o perfil e as editorias antes de calibrar.');
  if (options && s.mode === 'recalibrate' && !(s.target_profile_ids ?? []).includes(profileRef) && !(s.proposals?.profiles?.items ?? []).some((p: Row) => p.ref === profileRef && p.action === 'create')) throw new Error('Perfil fora dos alvos desta sessão.');
  const d = overlay(base, s.proposals ?? {});
  const p = d.profiles.find((x) => x.id === profileRef);
  if (!p) return null;
  const editorial = options ? selectedEditorials(d.editorials, p, s.proposals.editorials).find((e) => e.id === options.editorial_ref) : null;
  if (options && !editorial) throw new Error('Escolha uma editoria aprovada para este perfil.');
  const speaker = options ? narrationEmitter(p, editorial?.id, options.narrator ?? 'default') : p.emitter_id;
  const e = d.emitters.find((x) => x.id === speaker), f = d.fronts.find((x) => x.id === p.front_id);
  if (!e || !f) return null;
  const auds = d.audiences.filter((a) => a.id === p.primary_audience_id || (p.secondary_audience_ids ?? []).includes(a.id));
  const offers = d.products.filter((o) => (p.offer_ids ?? []).includes(o.id));
  const fix = (r: Row) => ({ ...r, id: isUuid(r.id) ? r.id : ZERO });
  const draftAudienceId = (id: string) => isUuid(id) ? id : `00000000-0000-0000-0000-${String(d.audiences.findIndex(a => a.id === id) + 1).padStart(12, '0')}`;
  const prof = { ...fix(p), secondary_audience_ids: (p.secondary_audience_ids ?? []).map(draftAudienceId), priority_audience_ids: Array.isArray(p.priority_audience_ids) ? p.priority_audience_ids.map(draftAudienceId) : undefined, primary_audience_id: p.primary_audience_id ? draftAudienceId(p.primary_audience_id) : null, name: `${p.name} (rascunho)` };
  const ctx = compose({ ...brand, essence: d.brand.essence }, prof, fix({ first_person: e.kind !== 'institutional', facts_status: 'to_confirm', ...e }), fix({ territories: [], ...f }),
    auds.map((a) => ({ situations: [], needs: [], ...a, id: draftAudienceId(a.id) })), offers, {}, false);
  if (options && editorial) {
    if (editorial.audience?.scope === 'exclusive') focusEditorialAudience(ctx, { ...editorial.audience, audience_id: draftAudienceId(editorial.audience.audience_id) });
    ctx.calibration = { editorial, revision: setupRevision(s) };
  }
  ctx.summary = `Calibração · ${ctx.summary}`;
  return ctx;
}
