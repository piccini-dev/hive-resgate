import { coverageFor, type CoverageCapture, type CoveragePost, type CoverageScope } from './cv02';

export interface ReadingCampaign {
  id: string;
  profile_id?: string | null;
  profile_needs_review?: boolean;
  account_ids: readonly string[];
  metadata?: Record<string, unknown> | null;
}
export interface ReadingAccount { id: string; platform: string }
export interface ReadingPost extends Omit<CoveragePost, 'attributed_profile_id'> {
  profile_id?: string | null;
  context_snapshot_id?: string | null;
}
export interface ReadingSnapshot { id: string; profile_id: string | null }
export type ReadingWindow = Pick<CoverageScope, 'from' | 'to' | 'asOf'>;

export function eligibleCampaign(c: ReadingCampaign): c is ReadingCampaign & { profile_id: string } {
  return c.metadata?.cv === 1 && !!c.profile_id && !c.profile_needs_review;
}

const fields = ['reach', 'impressions', 'likes', 'comments', 'shares', 'saves'] as const;
const validMetric = (c: CoverageCapture) => fields.some(f =>
  typeof c[f] === 'number' && Number.isFinite(c[f]) && c[f]! >= 0);

export function readCampaignEvidence(campaign: ReadingCampaign, accounts: readonly ReadingAccount[],
  posts: readonly ReadingPost[], snapshots: readonly ReadingSnapshot[], captures: readonly CoverageCapture[],
  window: ReadingWindow) {
  if (!eligibleCampaign(campaign)) return { status: 'review_required' as const };
  const from = Date.parse(window.from), to = Date.parse(window.to), asOf = Date.parse(window.asOf);
  if (![from, to, asOf].every(Number.isFinite) || from >= to)
    throw new Error('Janela de medição inválida.');
  const accountMap = new Map(accounts.filter(a => campaign.account_ids.includes(a.id)).map(a => [a.id, a]));
  const snapshotMap = new Map(snapshots.map(s => [s.id, s.profile_id]));
  const gaps = { attribution: 0, account: 0, publicationDate: 0, missingAccounts: new Set(campaign.account_ids.filter(id => !accountMap.has(id))).size };
  const scoped: CoveragePost[] = [];
  for (const p of new Map(posts.map(p => [p.id, p])).values()) {
    if (p.campaign_id !== campaign.id || !['published', 'scheduled'].includes(p.status)) continue;
    const day = Date.parse(p.published_at ?? '');
    if (p.status === 'published') {
      if (!Number.isFinite(day)) { gaps.publicationDate++; continue; }
      if (day < from || day >= to || day > asOf) continue;
    }
    const snapshot = p.context_snapshot_id ? snapshotMap.get(p.context_snapshot_id) : null;
    // Uma campanha CV-01 tem perfil explícito. Não presumir perfil de uma peça
    // sem evidência própria, nem ignorar divergência entre peça e snapshot.
    const profile = p.profile_id ?? snapshot ?? null;
    if (!profile || profile !== campaign.profile_id || (snapshot && snapshot !== profile)
      || (p.context_snapshot_id && !snapshotMap.has(p.context_snapshot_id))) {
      gaps.attribution++; continue;
    }
    const account = p.account_id ? accountMap.get(p.account_id) : undefined;
    if (!account || account.platform !== p.platform) { gaps.account++; continue; }
    scoped.push({ ...p, attributed_profile_id: profile });
  }
  const published = new Map(scoped.filter(p => p.status === 'published').map(p => [p.id, p]));
  const validCaptures = captures.filter(c => {
    const p = published.get(c.post_id), date = Date.parse(c.captured_at);
    return p && c.account_id === p.account_id && !!c.source?.trim()
      && Number.isFinite(date) && date <= asOf && date >= Date.parse(p.published_at!) && validMetric(c);
  });
  const results = [...accountMap.values()].map(account => {
    const scope: CoverageScope = { ...window, campaignId: campaign.id, profileId: campaign.profile_id,
      accountIds: [account.id], platform: account.platform };
    const accountCaptures = validCaptures.filter(c => c.account_id === account.id);
    const sources = [...new Set(accountCaptures.map(c => c.source!))].sort();
    const denominator = coverageFor(scoped, [], scope).total;
    return {
      accountId: account.id, platform: account.platform,
      // A população é independente de fonte. Nunca tratar ausência de uma fonte
      // como valor zero, nem combinar as medições em um indicador.
      published: denominator.published, originals: denominator.originals,
      scheduled: denominator.scheduled, immature: denominator.immature,
      sources: sources.map(source => ({
        source, coverage: coverageFor(scoped, accountCaptures, { ...scope, source }).total,
        captures: accountCaptures.filter(c => c.source === source).sort((a, b) =>
          Date.parse(a.captured_at) - Date.parse(b.captured_at) || a.post_id.localeCompare(b.post_id)),
      })),
    };
  });
  return { status: 'ready' as const, window, gaps, accounts: results };
}
