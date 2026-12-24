// CV-02: adaptação pura das tabelas propostas em docs/plano/CV02-PERSISTENCIA.sql.
// Nenhuma consulta a tabelas ainda inexistentes. Entradas vêm de uma leitura RLS autorizada.
import { evaluateObjective, type ObjectiveKind, type ObjectiveScope, type ObjectiveWindow,
  type ObjectiveRecord, type ObjectiveReconciliation, type ObjectiveInputs } from './cv02-objectives';

export interface ObjectiveVersionRow {
  id:string; user_id:string; campaign_id:string; profile_id:string; account_id:string;
  platform:'instagram'|'linkedin'; version:number; objective:ObjectiveKind; source:string;
  criterion:string; association_rule:string; timezone:string; effective_from:string;
  target_count:number|null; target_revenue_minor:number|null; currency:string|null;
}
export interface FollowerPointRow {
  id:string; user_id:string; account_id:string; source:string; sample_day:string;
  timezone:string; followers:number; evidence_ref:string;
}
export interface ObjectiveEventRow {
  id:string; user_id:string; objective_version_id:string; event_key:string; entity_key:string;
  event_day:string; recorded_day:string; trace_ref:string; state:ObjectiveRecord['state'];
  confirmed:boolean; revenue_minor:number|null;
}
export interface ReconciliationRow {
  id:string; user_id:string; objective_version_id:string; period_from:string; period_to:string;
  checked_day:string; complete:boolean; receipt_ref:string;
}
export interface PersistentObjectiveData {
  versions:readonly ObjectiveVersionRow[];
  followers:readonly FollowerPointRow[];
  records:readonly ObjectiveEventRow[];
  reconciliations:readonly ReconciliationRow[];
}
export interface VersionSelection {
  userId:string; campaignId:string; profileId:string; accountId:string; platform:'instagram'|'linkedin';
  versionId?:string; // ao revisar, preferir a versão explicitamente vinculada ao plano
}
const present=(v:string|null|undefined):v is string=>typeof v==='string'&&!!v.trim();
const validDay=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const validZone=(tz:string)=>{try{new Intl.DateTimeFormat('en-US',{timeZone:tz});return true;}catch{return false;}};

function matchingVersion(v:ObjectiveVersionRow,s:VersionSelection,day:string) {
  return v.user_id===s.userId && v.campaign_id===s.campaignId && v.profile_id===s.profileId
    && v.account_id===s.accountId && v.platform===s.platform && validDay(v.effective_from)
    && v.effective_from<=day && Number.isSafeInteger(v.version) && v.version>0
    && [v.id,v.criterion,v.association_rule,v.source,v.timezone].every(present) && validZone(v.timezone);
}
export function selectObjectiveVersion(versions:readonly ObjectiveVersionRow[],selection:VersionSelection,day:string):ObjectiveVersionRow|null{
  if(!validDay(day))throw new Error('Data de objetivo inválida.');
  const candidates=versions.filter(v=>matchingVersion(v,selection,day)
    && (!selection.versionId||v.id===selection.versionId));
  if(!candidates.length)return null;
  const latest=Math.max(...candidates.map(v=>v.version));
  const versionsAt= candidates.filter(v=>v.version===latest);
  // Duas respostas conflitantes não escolhem uma versão arbitrária.
  return versionsAt.length===1?versionsAt[0]:null;
}

export function evaluatePersistedObjective(selection:VersionSelection,window:ObjectiveWindow,data:PersistentObjectiveData,
  reference?:Pick<ObjectiveWindow,'from'|'to'>){
  const goal=selectObjectiveVersion(data.versions,selection,window.from);
  if(!goal)return {status:'objective_missing' as const};
  const scope:ObjectiveScope={campaignId:goal.campaign_id,profileId:goal.profile_id,accountId:goal.account_id,
    platform:goal.platform,objective:goal.objective,source:goal.source,criterionId:goal.id,
    ...(goal.currency?{currency:goal.currency}:{})};
  const inputs:ObjectiveInputs={
    followers:data.followers.filter(f=>f.user_id===goal.user_id&&f.account_id===goal.account_id
      &&f.source===goal.source&&f.timezone===goal.timezone&&present(f.evidence_ref)&&validDay(f.sample_day)
      &&Number.isSafeInteger(f.followers)&&f.followers>=0)
      .map(f=>({account_id:f.account_id,source:f.source,date:f.sample_day,followers:f.followers})),
    records:data.records.filter(r=>r.user_id===goal.user_id&&r.objective_version_id===goal.id)
      .map(r=>({...scope,eventId:r.event_key,entityId:r.entity_key,eventDay:r.event_day,
        recordedDay:r.recorded_day,traceId:r.trace_ref,state:r.state,confirmed:r.confirmed,revenueMinor:r.revenue_minor})),
    reconciliations:data.reconciliations.filter(r=>r.user_id===goal.user_id&&r.objective_version_id===goal.id)
      .map(r=>({...scope,from:r.period_from,to:r.period_to,checkedDay:r.checked_day,complete:r.complete,receiptId:r.receipt_ref})),
  };
  // Não reconstruir uma referência anterior à vigência da versão, mesmo se houver
  // dados legados disponíveis. Uma referência explicitamente revisada terá outro fluxo.
  const eligibleReference=reference&&reference.from>=goal.effective_from?reference:undefined;
  const assessment=evaluateObjective(scope,window,inputs,{count:goal.target_count,revenueMinor:goal.target_revenue_minor},eligibleReference);
  return {status:'ready' as const,goal,assessment};
}
