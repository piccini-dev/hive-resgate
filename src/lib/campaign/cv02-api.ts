import { db } from '../db';
import { eligibleCampaign, readCampaignEvidence, type ReadingCampaign,
  type ReadingAccount, type ReadingPost, type ReadingSnapshot, type ReadingWindow } from './cv02-reading';
import type { CoverageCapture } from './cv02';

const pageSize = 500;
async function pages<T>(table: string, params: Record<string, string>, signal?: AbortSignal): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await db.select<T>(table, { ...params, order: 'id.asc',
      limit: String(pageSize), offset: String(offset) }, { signal });
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}
async function batches<T>(table: string, field: string, ids: readonly string[],
  select: string, signal?: AbortSignal): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < ids.length; i += 75) {
    rows.push(...await pages<T>(table, { [field]: `in.(${ids.slice(i, i + 75).join(',')})`, select }, signal));
  }
  return rows;
}

// Read only. RLS is still enforced by db. Legacy campaigns make no request.
export async function loadCampaignEvidence(campaign: ReadingCampaign, accounts: readonly ReadingAccount[],
  window: ReadingWindow, signal?: AbortSignal) {
  if (!eligibleCampaign(campaign)) return readCampaignEvidence(campaign, accounts, [], [], [], window);
  const from = Date.parse(window.from), to = Date.parse(window.to), asOf = Date.parse(window.asOf);
  if (![from, to, asOf].every(Number.isFinite) || from >= to)
    throw new Error('Janela de medição inválida.');
  const posts = await pages<ReadingPost>('user_posts', {
    campaign_id: `eq.${campaign.id}`, status: 'in.(published,scheduled)',
    select: 'id,campaign_id,profile_id,context_snapshot_id,account_id,platform,format,status,published_at,metadata',
  }, signal);
  const relevant = posts.filter(p => {
    const date = Date.parse(p.published_at ?? '');
    return p.status === 'scheduled' || !Number.isFinite(date)
      || (date >= from && date < to && date <= asOf);
  });
  const snapshotIds = [...new Set(relevant.flatMap(p => p.context_snapshot_id ? [p.context_snapshot_id] : []))];
  const snapshots = await batches<ReadingSnapshot>('context_snapshots', 'id', snapshotIds, 'id,profile_id', signal);
  const overview = readCampaignEvidence(campaign, accounts, relevant, snapshots, [], window);
  if (overview.status !== 'ready' || !overview.accounts.some(a => a.published > 0)) return overview;
  const eligibleAccountIds = new Set(overview.accounts.map(a => a.accountId));
  const ids = [...new Set(relevant.filter(p => p.status === 'published' && p.account_id
    && eligibleAccountIds.has(p.account_id)).map(p => p.id))];
  const captures = await batches<CoverageCapture>('post_metrics', 'post_id', ids,
    'post_id,account_id,source,captured_at,reach,impressions,likes,comments,shares,saves', signal);
  return readCampaignEvidence(campaign, accounts, relevant, snapshots, captures, window);
}
