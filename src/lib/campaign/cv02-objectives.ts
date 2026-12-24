// CV-02: indicadores estratégicos, sem rede, IA ou persistência.
// Datas são dias do calendário da conta (não inferir fuso pelo servidor).
import { compareIndicator, followerBalance, type FollowerSample } from './cv02';

export type ObjectiveKind = 'instagram_growth' | 'linkedin_authority' | 'relationship' | 'b2b_opportunity' | 'formation_sale';
export interface ObjectiveScope {
  campaignId: string; profileId: string; accountId: string; platform: 'instagram' | 'linkedin';
  objective: ObjectiveKind; source: string;
  // Identifica a versão do critério de qualificação e da regra de vínculo/janela.
  criterionId: string;
  currency?: string; // ISO 4217 explícito para vendas.
}
export interface ObjectiveWindow { from: string; to: string; asOf: string } // [from, to), saldo nos dois limites
export interface ObjectiveTargets { count?: number | null; revenueMinor?: number | null }
export interface ObjectiveRecord extends ObjectiveScope {
  eventId: string; entityId: string;
  eventDay: string; recordedDay: string;
  traceId: string | null;
  // Estado verificado na fonte, não inferido de comentários, curtidas ou datas.
  state: 'qualified' | 'accepted' | 'paid' | 'refunded' | 'rejected' | 'pending';
  confirmed: boolean;
  revenueMinor?: number | null; // líquido confirmado (já descontados estornos/taxas), não valor bruto
}
export interface ObjectiveReconciliation extends ObjectiveScope {
  from: string; to: string; checkedDay: string;
  complete: boolean; receiptId: string;
}
export interface ObjectiveInputs {
  followers?: readonly FollowerSample[];
  records?: readonly ObjectiveRecord[];
  reconciliations?: readonly ObjectiveReconciliation[];
}
const DAY = 86400000;
const dayNumber = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))
  && new Date(day).toISOString().slice(0, 10) === day ? Date.parse(day) / DAY : NaN;
const present = (s: string | null | undefined): s is string => typeof s === 'string' && !!s.trim();
const money = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const same = (a: ObjectiveScope, b: ObjectiveScope) => a.campaignId === b.campaignId
  && a.profileId === b.profileId && a.accountId === b.accountId && a.platform === b.platform
  && a.objective === b.objective && a.source === b.source && a.criterionId === b.criterionId && a.currency === b.currency;
function validate(s: ObjectiveScope, w: ObjectiveWindow) {
  if (![w.from, w.to, w.asOf].every(d => Number.isFinite(dayNumber(d))) || w.from >= w.to || w.asOf < w.from)
    throw new Error('Janela de objetivo inválida.');
  if (![s.campaignId, s.profileId, s.accountId, s.source, s.criterionId].every(present)
    || (s.objective === 'instagram_growth' && s.platform !== 'instagram')
    || (s.objective === 'linkedin_authority' && s.platform !== 'linkedin')
    || (s.objective === 'formation_sale' && !/^[A-Z]{3}$/.test(s.currency ?? '')))
    throw new Error('Escopo de objetivo inválido.');
}

export function previousEquivalent(w: ObjectiveWindow): ObjectiveWindow {
  const start = dayNumber(w.from), end = dayNumber(w.to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('Janela inválida.');
  const initial = new Date((start - (end - start)) * DAY).toISOString().slice(0, 10);
  return { from: initial, to: w.from, asOf: w.asOf };
}

// Um retrato autorizado disponível é só um ponto, nunca uma série reconstruída.
export function followerSampleFromSnapshot(accountId: string, platform: string, snapshot: unknown, timeZone: string): FollowerSample | null {
  if (platform !== 'instagram' || !snapshot || typeof snapshot !== 'object') return null;
  const s = snapshot as { captured_at?: unknown; profile?: { followers_count?: unknown } };
  if (typeof s.captured_at !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(s.captured_at)
    || !Number.isFinite(Date.parse(s.captured_at)) || !money(s.profile?.followers_count)) return null;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(s.captured_at));
  const get = (key: string) => parts.find(p => p.type === key)?.value;
  return { account_id: accountId, source: 'instagram_api', date: `${get('year')}-${get('month')}-${get('day')}`, followers: s.profile!.followers_count as number };
}

function measure(s: ObjectiveScope, w: ObjectiveWindow, input: ObjectiveInputs) {
  validate(s, w);
  if (s.objective === 'instagram_growth') {
    const balance = followerBalance((input.followers ?? []).filter(p => p.date <= w.asOf), {
      accountId: s.accountId, source: s.source, from: w.from, to: w.to,
    });
    return { observedCount: balance.balance, count: balance.balance, revenueObserved: null, revenue: null,
      initial: balance.initial, final: balance.final, complete: balance.balance != null,
      ambiguous: 0, attribution: 'account_only' as const };
  }
  const sales = s.objective === 'formation_sale';
  const commercial = sales || s.objective === 'b2b_opportunity';
  const scoped = (input.records ?? []).filter(r => same(s, r) && (!Number.isFinite(dayNumber(r.eventDay)) || (r.eventDay >= w.from && r.eventDay < w.to))
    && (!Number.isFinite(dayNumber(r.recordedDay)) || r.recordedDay <= w.asOf));
  const groups = new Map<string, ObjectiveRecord[]>();
  let ambiguous = 0;
  for (const r of scoped) {
    if (!present(r.eventId) || !present(r.entityId) || !Number.isFinite(dayNumber(r.eventDay))
      || !Number.isFinite(dayNumber(r.recordedDay)) || r.recordedDay < r.eventDay || r.eventDay > w.asOf) {
      ambiguous++; continue;
    }
    // Comercial: entidade é a chave estável do pedido/oportunidade.
    // Conversas/interações: atualizar evento e depois deduplicar pessoa.
    const key = commercial ? r.entityId : r.eventId;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const entities = new Set<string>();
  let revenueObserved = 0, revenueUnknown = false;
  const positive = sales ? 'paid' : commercial ? 'accepted' : 'qualified';
  for (const rows of groups.values()) {
    const last = rows.reduce((a, b) => a.recordedDay >= b.recordedDay ? a : b);
    const states = new Set(rows.filter(r => r.recordedDay === last.recordedDay).map(r =>
      JSON.stringify([r.entityId, r.eventDay, r.state, r.confirmed, r.revenueMinor ?? null, r.traceId])));
    if (states.size !== 1 || new Set(rows.map(r => r.eventDay)).size !== 1
      || !last.confirmed || !present(last.traceId) || last.state === 'pending'
      || ![positive, 'rejected', ...(sales ? ['refunded'] : [])].includes(last.state)) {
      ambiguous++; continue;
    }
    if (last.state !== positive) {
      // Um estorno total confirmado exclui a venda do total líquido.
      if (sales && last.state === 'refunded' && last.revenueMinor !== 0) { ambiguous++; }
      continue;
    }
    entities.add(last.entityId);
    if (sales) {
      if (!money(last.revenueMinor)) revenueUnknown = true;
      else revenueObserved += last.revenueMinor;
    }
  }
  const checks = (input.reconciliations ?? []).filter(r =>
    same(s, r) && r.from === w.from && r.to === w.to
    && Number.isFinite(dayNumber(r.checkedDay)) && r.checkedDay >= w.to && r.checkedDay <= w.asOf);
  const lastCheck = checks.map(r => r.checkedDay).sort().slice(-1)[0];
  const latestChecks = checks.filter(r => r.checkedDay === lastCheck);
  const checked = w.asOf >= w.to && latestChecks.length > 0
    && latestChecks.every(r => r.complete && present(r.receiptId));
  const complete = checked && ambiguous === 0;
  const observedCount = entities.size || (complete ? 0 : null);
  const observedRevenue = sales && !revenueUnknown && Number.isSafeInteger(revenueObserved)
    && (entities.size > 0 || complete) ? revenueObserved : null;
  return { observedCount, count: complete ? entities.size : null, revenueObserved: observedRevenue,
    revenue: complete ? observedRevenue : null, initial: null, final: null, complete, ambiguous,
    attribution: 'traceable_association' as const };
}

export function evaluateObjective(scope: ObjectiveScope, window: ObjectiveWindow, input: ObjectiveInputs,
  targets: ObjectiveTargets = {}, referenceWindow?: Pick<ObjectiveWindow, 'from' | 'to'>) {
  const current = measure(scope, window, input);
  const previous = previousEquivalent(window);
  const compatible = referenceWindow?.from === previous.from && referenceWindow.to === previous.to;
  const reference = compatible ? measure(scope, previous, input) : null;
  const countTarget = typeof targets.count === 'number' && Number.isSafeInteger(targets.count)
    && (scope.objective === 'instagram_growth' || targets.count >= 0) ? targets.count : null;
  return {
    scope, window, current,
    referenceWindow: compatible ? previous : null,
    count: compareIndicator(reference?.count ?? null, current.count, countTarget),
    revenue: scope.objective === 'formation_sale'
      ? compareIndicator(reference?.revenue ?? null, current.revenue, money(targets.revenueMinor) ? targets.revenueMinor : null) : null,
    interpretation: current.complete ? (current.attribution === 'account_only' ? 'measured' : 'associated') : 'inconclusive',
  };
}
