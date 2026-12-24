// CV-02 · decisão para o ciclo seguinte. Não altera estratégia, posts, agenda ou lições.
import type { Campaign, CampaignCycle } from '../../types/campaign';
import type { createCv02Store } from './cv02-store';
export type ReadyObjective=Extract<Awaited<ReturnType<ReturnType<typeof createCv02Store>['load']>>,{status:'ready'}>;
export const DECISION_LABELS={
  collect:'Corrigir ou completar a medição',
  maintain:'Manter a direção e observar',
  test_adjustment:'Testar um ajuste de estratégia',
} as const;
export type ReviewDecision=keyof typeof DECISION_LABELS;
export function immediateSuccessor(campaign:Campaign,source:CampaignCycle,cycles:CampaignCycle[]){
  if(campaign.metadata?.cv!==1||campaign.status!=='active'||!campaign.profile_id||campaign.profile_needs_review
    ||source.campaign_id!==campaign.id||source.user_id!==campaign.user_id)return undefined;
  return cycles.find(c=>c.campaign_id===campaign.id&&c.user_id===campaign.user_id&&c.idx===source.idx+1&&c.start_date>source.end_date&&c.status==='not_started');
}
export function suggestedDecision(result:ReadyObjective):ReviewDecision{
  const a=result.assessment;
  if(!a.current.complete||a.interpretation==='inconclusive')return 'collect';
  if(a.count.targetStatus==='not_met'||a.revenue?.targetStatus==='not_met')return 'test_adjustment';
  return 'maintain';
}
export function buildReviewDecision(campaign:Campaign,source:CampaignCycle,target:CampaignCycle,reading:ReadyObjective,
  decision:ReviewDecision,rationale:string){
  if(!immediateSuccessor(campaign,source,[target]))throw Error('Próximo ciclo indisponível para esta decisão.');
  const {goal,assessment:a,inputIds}=reading;
  const until=new Date(Date.parse(source.end_date)+86400000).toISOString().slice(0,10);
  if(goal.user_id!==campaign.user_id||goal.campaign_id!==campaign.id||goal.profile_id!==campaign.profile_id
    ||!campaign.account_ids.includes(goal.account_id)||a.window.from!==source.start_date||a.window.to!==until)
    throw Error('Avaliação não pertence a este ciclo.');
  if(!Object.prototype.hasOwnProperty.call(DECISION_LABELS,decision)||(!a.current.complete&&decision==='test_adjustment'))
    throw Error('Complete a medição antes de fundamentar um ajuste no resultado.');
  const note=rationale.trim();
  if(!note||note.length>1000)throw Error('Descreva a decisão em até 1000 caracteres.');
  const ids=[...inputIds.followers,...inputIds.records,...inputIds.reconciliations];
  if(ids.length>1000)throw Error('Evidência volumosa demais para este registro. Revise a janela.');
  return {campaign_id:campaign.id,source_cycle_id:source.id,target_cycle_id:target.id,account_id:goal.account_id,
    objective_version_id:goal.id,decision,rationale:note,method:'cv02-v1',window_from:a.window.from,window_to:a.window.to,
    as_of:a.window.asOf,follower_ids:inputIds.followers,record_ids:inputIds.records,reconciliation_ids:inputIds.reconciliations,
    snapshot:{interpretation:a.interpretation,complete:a.current.complete,ambiguous:a.current.ambiguous,
      count:a.count,revenue:a.revenue,current:a.current,referenceWindow:a.referenceWindow,objective:goal.objective,source:goal.source}};
}
export type ReviewDecisionRow=ReturnType<typeof buildReviewDecision>&{id:string;user_id:string;created_at:string};
