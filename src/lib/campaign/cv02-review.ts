import { eligibleCampaign, readCampaignEvidence, type ReadingCampaign, type ReadingWindow } from './cv02-reading';

export type EvidenceReading = ReturnType<typeof readCampaignEvidence>;
export type ReadyReading = Extract<EvidenceReading, {status:'ready'}>;
export type ReviewCampaign = ReadingCampaign & {status:string};
export function canReviewPerformance(c: ReviewCampaign): boolean {
  const close = c.metadata?.cv_close as {mode?:string}|undefined;
  return eligibleCampaign(c) && close?.mode !== 'simple'
    && (c.status === 'active' || c.status === 'paused' || (c.status === 'ended' && close?.mode === 'review'));
}
const validDay = (s:string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s))
  && new Date(s).toISOString().slice(0,10) === s;

// O dia final do ciclo é inclusivo; a janela de leitura acaba à meia-noite seguinte
// no fuso configurado da operação, usando o mesmo conversor da Agenda.
export function cycleReadingWindow(start:string,end:string,asOf:string,localToIso:(value:string)=>string|undefined):ReadingWindow {
  if (!validDay(start) || !validDay(end) || start > end || !Number.isFinite(Date.parse(asOf)))
    throw new Error('Período de revisão inválido.');
  const next = new Date(Date.parse(end) + 86400000).toISOString().slice(0,10);
  const from = localToIso(start+'T00:00'), to = localToIso(next+'T00:00');
  if (!from || !to || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || Date.parse(from)>=Date.parse(to))
    throw new Error('Fuso de revisão inválido.');
  return {from,to,asOf};
}

export type ReviewAdvice = 'verify_attribution'|'no_publication'|'check_collection'|'wait_maturity'|'define_objective'|'check_objective_evidence';
export function reviewAdvice(result:ReadyReading, objectiveConfirmed=false):ReviewAdvice[] {
  const advice:ReviewAdvice[]=[];
  if (Object.values(result.gaps).some(n=>n>0)) advice.push('verify_attribution');
  if (!result.accounts.some(a=>a.published>0)) {
    // Se existem publicações excluídas por lacunas, não declarar ausência de publicação.
    if (!advice.includes('verify_attribution')) advice.push('no_publication');
    return advice;
  }
  if (result.accounts.some(a=>a.published>0 && (
    (!a.sources.length && a.published>a.immature) || (a.sources.length>0 && a.sources.every(s=>s.coverage.matureUnmeasured>0))
  ))) advice.push('check_collection');
  if (result.accounts.some(a=>a.immature>0)) advice.push('wait_maturity');
  advice.push(objectiveConfirmed?'check_objective_evidence':'define_objective');
  return advice;
}

export const REVIEW_ADVICE:Record<ReviewAdvice,string>={
  verify_attribution:'Conferir os vínculos e as datas das entregas excluídas antes de interpretar resultados.',
  no_publication:'Ainda não há publicação elegível neste ciclo. Aguardar a execução.',
  check_collection:'Conferir a coleta das publicações maduras sem evidência antes de alterar a estratégia.',
  wait_maturity:'Aguardar a maturação das publicações recentes e atualizar a leitura.',
  define_objective:'Definir o indicador e a meta do objetivo estratégico. Métricas de post, isoladamente, não comprovam avanço.',
  check_objective_evidence:'Conferir a evidência do objetivo pactuado antes de decidir mudanças no plano.',
};
