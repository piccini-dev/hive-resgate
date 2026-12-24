// CV-02: transporte injetado. Não importar db nem fazer consulta ao carregar o módulo.
// As tabelas permanecem desabilitadas até a migração ser validada.
import { evaluatePersistedObjective, selectObjectiveVersion, type VersionSelection,
  type ObjectiveVersionRow, type FollowerPointRow, type ObjectiveEventRow, type ReconciliationRow,
  type PersistentObjectiveData } from './cv02-persistence';
import { previousEquivalent, type ObjectiveWindow, type ObjectiveKind, type ObjectiveRecord } from './cv02-objectives';

export interface Cv02Transport {
  select<T>(table:string,params?:Record<string,string>,opts?:{signal?:AbortSignal}):Promise<T[]>;
  insert<T>(table:string,row:object,opts?:{signal?:AbortSignal;returning?:boolean}):Promise<T[]>;
}
export interface Cv02StoreOptions {
  transport:Cv02Transport;
  enabled:()=>boolean;
  userId:()=>string|null|undefined;
  now?:()=>Date;
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(value:string){if(!UUID.test(value))throw new Error('Identificador inválido.');return value;}
const day=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const eq=(v:string)=>'eq.'+v;
const SELECTS={
  versions:'id,user_id,campaign_id,profile_id,account_id,platform,version,objective,source,criterion,association_rule,timezone,effective_from,target_count,target_revenue_minor,currency',
  followers:'id,user_id,account_id,source,sample_day,timezone,followers,evidence_ref',
  records:'id,user_id,objective_version_id,event_key,entity_key,event_day,recorded_day,trace_ref,state,confirmed,revenue_minor',
  reconciliations:'id,user_id,objective_version_id,period_from,period_to,checked_day,complete,receipt_ref',
};
const PAGE=500;
function validWindow(w:ObjectiveWindow){
  if(![w.from,w.to,w.asOf].every(day)||w.from>=w.to||w.asOf<w.from)throw new Error('Janela inválida.');
}
function filterRange(field:string,from:string,to:string,inclusiveEnd=false){
  return `(${field}.gte.${from},${field}.${inclusiveEnd?'lte':'lt'}.${to})`;
}

export function createCv02Store(options:Cv02StoreOptions){
  const {transport}=options;
  function guard(s:VersionSelection){
    if(!options.enabled())throw new Error('Registro estratégico ainda não habilitado.');
    if(!options.userId()||options.userId()!==s.userId)throw new Error('Sessão inválida para esta avaliação.');
    [s.userId,s.campaignId,s.profileId,s.accountId].forEach(id);
    if(s.versionId)id(s.versionId);
    if(s.platform!=='instagram'&&s.platform!=='linkedin')throw new Error('Canal inválido.');
  }
  const scopeFilters=(s:VersionSelection)=>({user_id:eq(s.userId),campaign_id:eq(s.campaignId),
    profile_id:eq(s.profileId),account_id:eq(s.accountId),platform:eq(s.platform),
    ...(s.versionId?{id:eq(s.versionId)}:{})});
  async function pages<T>(s:VersionSelection,table:string,params:Record<string,string>,signal?:AbortSignal):Promise<T[]>{
    const result:T[]=[];
    for(let i=0;i<100;i++){
      guard(s);if(signal?.aborted)throw new Error('Consulta cancelada.');
      const rows=await transport.select<T>(table,{...params,order:'id.asc',limit:String(PAGE),offset:String(i*PAGE)},{signal});
      result.push(...rows);
      if(rows.length<PAGE)return result;
    }
    throw new Error('Volume de evidências acima do limite. Selecione um período menor.');
  }
  async function listVersions(s:VersionSelection,signal?:AbortSignal){
    guard(s);
    return pages<ObjectiveVersionRow>(s,'cv02_objective_versions',{...scopeFilters(s),select:SELECTS.versions},signal);
  }
  async function load(s:VersionSelection,w:ObjectiveWindow,reference?:Pick<ObjectiveWindow,'from'|'to'>,signal?:AbortSignal){
    guard(s);validWindow(w);
    const versions=await listVersions(s,signal);
    const goal=selectObjectiveVersion(versions,s,w.from);
    if(!goal)return {status:'objective_missing' as const};
    const previous=previousEquivalent(w);
    const ref=reference?.from===previous.from&&reference.to===previous.to&&reference.from>=goal.effective_from?reference:undefined;
    const from=ref?.from??w.from;
    const data:PersistentObjectiveData={versions:[goal],followers:[],records:[],reconciliations:[]};
    if(goal.objective==='instagram_growth'){
      data.followers=await pages<FollowerPointRow>(s,'cv02_follower_samples',{
        user_id:eq(s.userId),account_id:eq(s.accountId),source:eq(goal.source),timezone:eq(goal.timezone),
        and:filterRange('sample_day',from,w.to,true),select:SELECTS.followers},signal);
    }else{
      const filters={user_id:eq(s.userId),objective_version_id:eq(goal.id)};
      data.records=await pages<ObjectiveEventRow>(s,'cv02_objective_records',{
        ...filters,and:filterRange('event_day',from,w.to),recorded_day:'lte.'+w.asOf,select:SELECTS.records},signal);
      data.reconciliations=await pages<ReconciliationRow>(s,'cv02_reconciliations',{
        ...filters,and:filterRange('period_from',from,w.to),checked_day:'lte.'+w.asOf,select:SELECTS.reconciliations},signal);
    }
    guard(s);
    return evaluatePersistedObjective({...s,versionId:goal.id},w,data,ref);
  }
  return {listVersions,load};
}
