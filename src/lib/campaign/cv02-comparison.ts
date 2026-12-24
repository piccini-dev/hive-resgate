// CV-02: referência observacional, sem extrapolação causal ou recuperação de legado.
import { compareIndicator, type MetricField } from './cv02';

export interface ComparableObservation {
  postId: string; originalId: string; campaignId: string; profileId: string; accountId: string;
  platform: string; format: string; intent: string | null; source: string | null;
  distribution: 'organic' | 'paid' | null; metric: MetricField;
  publishedAt: string; capturedAt: string; value: number | null;
  variant?: string | null; // classificação explícita da dimensão em análise
}
export interface ComparisonWindow { from: string; to: string }
export interface ComparisonScope {
  campaignId: string; profileId: string; accountId: string; platform: string;
  current: ComparisonWindow; reference?: ComparisonWindow;
  asOf: string;
  // Somente campanhas que o produtor explicitamente selecionou e revisou para a referência.
  reviewedReferenceCampaignIds?: readonly string[];
}
export interface ComparisonKey {
  platform: string; accountId: string; format: string; intent: string; source: string;
  distribution: 'organic' | 'paid'; age: string; metric: MetricField;
}
const day = 86400000;
const nonempty = (x: unknown): x is string => typeof x === 'string' && !!x.trim();
const valid = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const time = (x: string) => Date.parse(x);

export function comparisonAge(days: number, format: string): string | null {
  if (!Number.isFinite(days) || days < (format === 'story' ? 1 : 3)) return null;
  if (days < 3) return '1–3d';
  if (days < 7) return '3–7d';
  if (days < 14) return '7–14d';
  if (days < 30) return '14–30d';
  if (days < 90) return '30–90d';
  return '90d+';
}

type Observation = { key: ComparisonKey; originalId: string; captured: number; value: number; variant: string | null };
const median = (rows: readonly Observation[]): number | null => {
  if (!rows.length) return null;
  const sorted = rows.map(r => r.value).sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
};
const serialize = (k: ComparisonKey) => JSON.stringify([k.platform, k.accountId, k.format, k.intent, k.source, k.distribution, k.age, k.metric]);

function windows(s: ComparisonScope) {
  const from = time(s.current.from), to = time(s.current.to), asOf = time(s.asOf);
  if (![from, to, asOf].every(Number.isFinite) || from >= to || asOf < from
    || ![s.campaignId, s.profileId, s.accountId, s.platform].every(nonempty)) throw new Error('Escopo de comparação inválido.');
  if (!s.reference) return { from, to, asOf, reference: null };
  const rf = time(s.reference.from), rt = time(s.reference.to);
  if (!Number.isFinite(rf) || !Number.isFinite(rt) || rt !== from || rt - rf !== to - from)
    return { from, to, asOf, reference: null };
  return { from, to, asOf, reference: { from: rf, to: rt } };
}
function grouped(rows: readonly ComparableObservation[], s: ComparisonScope, from: number, to: number, asOf: number,
  allowedCampaigns: ReadonlySet<string>) {
  const groups = new Map<string, Map<string, Observation[]>>();
  let excluded = 0, conflicts = 0;
  for (const r of rows) {
    const pub = time(r.publishedAt), cap = time(r.capturedAt);
    if (!allowedCampaigns.has(r.campaignId) || r.profileId !== s.profileId || r.accountId !== s.accountId
      || r.platform !== s.platform || !Number.isFinite(pub) || pub < from || pub >= to || pub > asOf) continue;
    const age = comparisonAge((cap - pub) / day, r.format);
    if (!age || cap > asOf || !valid(r.value) || !nonempty(r.originalId) || !nonempty(r.postId)
      || !nonempty(r.format) || !nonempty(r.intent) || !nonempty(r.source)
      || (r.distribution !== 'organic' && r.distribution !== 'paid')) { excluded++; continue; }
    const key: ComparisonKey = { platform: r.platform, accountId: r.accountId, format: r.format,
      intent: r.intent, source: r.source, distribution: r.distribution, age, metric: r.metric };
    const k = serialize(key), originals = groups.get(k) ?? new Map<string, Observation[]>();
    const group = originals.get(r.originalId) ?? [];
    group.push({key, originalId:r.originalId, captured:cap, value:r.value, variant:nonempty(r.variant) ? r.variant : null});
    originals.set(r.originalId, group); groups.set(k, originals);
  }
  const result = new Map<string, Observation[]>();
  for (const [k, group] of groups) {
    const unique: Observation[] = [];
    for (const rows of group.values()) {
      const latest = Math.max(...rows.map(r => r.captured));
      const candidates = rows.filter(r => r.captured === latest);
      if (new Set(candidates.map(r => JSON.stringify([r.value,r.variant]))).size !== 1) { conflicts++; continue; }
      unique.push(candidates[0]);
    }
    if (unique.length) result.set(k, unique);
  }
  return { groups:result, excluded, conflicts };
}

export function compareObservations(rows: readonly ComparableObservation[], scope: ComparisonScope) {
  const w = windows(scope);
  const current = grouped(rows,scope,w.from,w.to,w.asOf,new Set([scope.campaignId]));
  const reference = w.reference ? grouped(rows,scope,w.reference.from,w.reference.to,w.asOf,
    new Set([scope.campaignId,...(scope.reviewedReferenceCampaignIds ?? [])])) : null;
  const groups = [...current.groups].sort(([a],[b]) => a.localeCompare(b)).map(([id,now]) => {
    const before = reference?.groups.get(id) ?? [];
    // Mínimo conservador de cinco por período para comparação da mediana.
    const currentMedian = now.length >= 5 ? median(now) : null;
    const referenceMedian = before.length >= 5 ? median(before) : null;
    const contrasts = [...new Set(now.map(r => r.variant).filter(nonempty))].sort().flatMap(variant => {
      const subset = now.filter(r => r.variant === variant);
      const peers = now.filter(r => r.variant && r.variant !== variant);
      if (now.length < 5 || subset.length < 3 || peers.length < 3) return [];
      const a = median(subset)!, b = median(peers)!;
      // Mesmo limiar conservador do motor existente.
      if (Math.abs(a-b) < Math.max(1,.25*b)) return [];
      return [{variant, sample:subset.length, peerSample:peers.length, median:a, peerMedian:b,
        delta:a-b, interpretation:'observational' as const}];
    });
    return {key:now[0].key, currentSample:now.length, referenceSample:before.length,
      comparison:compareIndicator(referenceMedian,currentMedian,null), contrasts};
  });
  return { groups, referenceEligible:!!w.reference,
    excluded:{current:current.excluded,reference:reference?.excluded ?? 0},
    conflicts:{current:current.conflicts,reference:reference?.conflicts ?? 0},
    interpretation:'observational' as const };
}
