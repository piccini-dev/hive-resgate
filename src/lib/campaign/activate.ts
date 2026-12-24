// Ativação da campanha (Tela 07 → 08): grava a campanha e cria os ciclos semanais.
import { campaignApi, cycleApi } from '@/lib/campaignApi';
import { mondayOf, toISODate } from './dates';
import { finalizeStrategy, CAMPAIGN_PALETTE } from './strategy';
import { cadenceFor, mergePrefs, PLATFORM_GUIDE } from '@/lib/schedule';
import type {
  Campaign, CampaignCycle, CampaignMoment, CampaignType, DistributionPrefs, IntensityLevel,
  SocialAccount, StrategicFunction, StrategyMix,
} from '@/types';


export interface DraftStrategy {
  mix: StrategyMix;
  rationale: string;
  phases: Array<Record<StrategicFunction, IntensityLevel>>;
  recommended_weeks: number;
  duration_rationale: string;
  weekly_focus?: Record<string, string[]>;
}

// Peças por semana de cada conta: a cadência configurada na Agenda ou o guia da plataforma.
export function defaultCadence(accounts: SocialAccount[], prefs?: DistributionPrefs | null): Record<string, number> {
  const merged = mergePrefs(prefs);
  return Object.fromEntries(accounts.map((a) => [
    a.id,
    cadenceFor(merged, a.platform).per_week || PLATFORM_GUIDE[a.platform]?.defaultPerWeek || 3,
  ]));
}

export function defaultCampaignName(type: CampaignType, ownerName: string | undefined, productName?: string): string {
  const first = (ownerName ?? '').split(' ')[0] || 'Principal';
  return type === 'vendas' ? (productName ? `Lançamento · ${productName}` : 'Campanha de Vendas') : `Presença ${first}`;
}

export async function activateCampaign(p: {
  type: CampaignType; name: string; intent: string; moment: CampaignMoment; strategy: DraftStrategy;
  weeks: number; productId?: string | null; accounts: SocialAccount[]; cadence: Record<string, number>;
  existingCount: number; today?: Date; profileId?: string | null; focus?: string[]; networks?: Array<'instagram' | 'linkedin'>;
}): Promise<{ campaign: Campaign; cycles: CampaignCycle[] }> {
  const today = p.today ?? new Date();
  const start = mondayOf(today);
  const campaign = await campaignApi.create({
    name: p.name.trim(),
    type: p.type,
    status: 'active',
    intent: p.intent.trim() || null,
    moment: p.moment,
    strategy: finalizeStrategy(p.strategy, p.weeks, p.focus),
    duration_weeks: p.weeks,
    start_date: toISODate(start),
    end_date: null,
    product_id: p.productId ?? null,
    color: CAMPAIGN_PALETTE[p.existingCount % CAMPAIGN_PALETTE.length],
    account_ids: p.accounts.map((a) => a.id),
    cadence: p.cadence,
    activated_at: new Date().toISOString(),
    profile_id: p.profileId ?? null,
    metadata: { cv: 1, content_source: 'archive', networks: p.networks ?? [], primary_account: (p.accounts.find(a => a.is_default) ?? p.accounts[0])?.id },
  });
  // A transação do banco já criou o horizonte inicial.
  const cycles = await cycleApi.listByCampaign(campaign.id);
  return { campaign, cycles };
}
