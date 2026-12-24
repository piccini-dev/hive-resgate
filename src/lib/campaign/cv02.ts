// CV-02: leitura observacional de campanha. Sem persistência, rede ou IA.
// Uma peça pode ter várias entregas; a cobertura se refere a publicações, não a originais.
const fields = ['reach', 'impressions', 'likes', 'comments', 'shares', 'saves'] as const;
export type MetricField = typeof fields[number];
export interface CoveragePost {
  id: string; campaign_id: string | null; attributed_profile_id: string | null;
  account_id: string | null; platform: string; format: string; status: string;
  published_at: string | null; metadata?: Record<string, unknown> | null;
}
export type CoverageCapture = {
  post_id: string; account_id: string | null; source: string | null; captured_at: string;
} & Partial<Record<MetricField, number | null>>;
export interface CoverageScope {
  campaignId: string; profileId: string; platform: string; accountIds: readonly string[];
  from: string; to: string; asOf: string;
  source?: string; metric?: MetricField;
}
export interface Coverage {
  originals: number; published: number; measured: number; matureMeasured: number;
  immature: number; matureUnmeasured: number; scheduled: number; coverage: number | null;
}
const timestamp = (date: string | null) => date == null ? NaN : Date.parse(date);
const valid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const maturityMs = (format: string) => (format === 'story' ? 1 : 3) * 86400000;
const uniquePosts = (posts: readonly CoveragePost[]) => [...new Map(posts.map(p => [p.id, p])).values()];
const originalOf = (p: CoveragePost) =>
  typeof p.metadata?.delivery_of === 'string' && p.metadata.delivery_of ? p.metadata.delivery_of : p.id;

export function coverageFor(posts: readonly CoveragePost[], captures: readonly CoverageCapture[], scope: CoverageScope):
  { total: Coverage; byAccount: Record<string, Coverage> } {
  const from = timestamp(scope.from), to = timestamp(scope.to), asOf = timestamp(scope.asOf);
  if (![from, to, asOf].every(Number.isFinite) || from >= to) throw new Error('Janela de medição inválida.');
  const ids = new Set(scope.accountIds);
  const scoped = uniquePosts(posts.filter(p => p.campaign_id === scope.campaignId
    && p.attributed_profile_id === scope.profileId && p.platform === scope.platform
    && p.account_id != null && ids.has(p.account_id)));
  const published = scoped.filter(p => {
    const date = timestamp(p.published_at);
    return p.status === 'published' && date >= from && date < to && date <= asOf;
  });
  const byId = new Map(published.map(p => [p.id, p]));
  const measured = new Set<string>(), mature = new Set<string>();
  const selected = scope.metric ? [scope.metric] : fields;
  for (const c of captures) {
    const p = byId.get(c.post_id);
    if (!p || !c.source?.trim() || c.account_id !== p.account_id || (scope.source && scope.source !== c.source)) continue;
    const date = timestamp(c.captured_at), age = date - timestamp(p.published_at);
    if (!Number.isFinite(date) || date > asOf || age < 0 || !selected.some(field => valid(c[field]))) continue;
    measured.add(p.id);
    if (age >= maturityMs(p.format)) mature.add(p.id);
  }
  const summarize = (list: CoveragePost[], pending: number): Coverage => {
    const n = list.length;
    const m = list.filter(p => measured.has(p.id)).length;
    const mm = list.filter(p => mature.has(p.id)).length;
    const immature = list.filter(p => asOf - timestamp(p.published_at) < maturityMs(p.format)).length;
    return {
      originals: new Set(list.map(originalOf)).size, published: n, measured: m, matureMeasured: mm,
      immature, matureUnmeasured: n - immature - mm, scheduled: pending, coverage: n ? m / n : null,
    };
  };
  // Agendamentos são o total pendente da campanha, não publicações dentro da janela.
  const scheduled = scoped.filter(p => p.status === 'scheduled');
  return {
    total: summarize(published, scheduled.length),
    byAccount: Object.fromEntries([...ids].map(id => [id,
      summarize(published.filter(p => p.account_id === id), scheduled.filter(p => p.account_id === id).length)])),
  };
}

const finite = (n: number | null | undefined): number | null =>
  typeof n === 'number' && Number.isFinite(n) ? n : null;
export function compareIndicator(reference: number | null, current: number | null, target: number | null,
  direction: 'higher' | 'lower' = 'higher') {
  const r = finite(reference), c = finite(current), t = finite(target);
  const delta = r != null && c != null ? c - r : null;
  return {
    reference: r, current: c, target: t, delta,
    relativePct: delta != null && r != null && r > 0 ? delta / r * 100 : null,
    targetStatus: c == null || t == null ? 'unknown' as const :
      (direction === 'higher' ? c >= t : c <= t) ? 'met' as const : 'not_met' as const,
  };
}

export interface FollowerSample {
  account_id: string; source: string; date: string; followers: number | null;
}
export interface FollowerScope {
  accountId: string; source: string; from: string; to: string;
}
export function followerBalance(samples: readonly FollowerSample[], scope: FollowerScope) {
  // A data de referência já deve vir do calendário/fuso da conta. Não interpolar
  // períodos nem atribuir a evolução compartilhada da conta a uma campanha.
  const dateKey = /^\d{4}-\d{2}-\d{2}$/;
  const validDay = (day: string) => dateKey.test(day) && Number.isFinite(Date.parse(day))
    && new Date(day).toISOString().slice(0, 10) === day;
  if (!validDay(scope.from) || !validDay(scope.to) || scope.from >= scope.to || !scope.source.trim())
    throw new Error('Referência de seguidores inválida.');
  const at = (date: string): number | null => {
    const values = new Set(samples.filter(s => s.account_id === scope.accountId && s.source === scope.source
      && s.date === date && valid(s.followers) && Number.isInteger(s.followers)).map(s => s.followers!));
    return values.size === 1 ? [...values][0] : null;
  };
  const initial = at(scope.from), final = at(scope.to);
  return {
    accountId: scope.accountId, source: scope.source, from: scope.from, to: scope.to, initial, final,
    balance: initial == null || final == null ? null : final - initial,
    attribution: 'account_only' as const,
  };
}
