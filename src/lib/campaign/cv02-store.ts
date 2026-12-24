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
export interface ManualObjectiveDraft {
  id:string; objective:ObjectiveKind; criterion:string; associationRule:string; timezone:string; effectiveFrom:string;
  targetCount:number|null; targetRevenueMinor:number|null; currency?:string|null;
}
export interface ManualFollowerDraft {id:string; sampleDay:string; followers:number; evidenceRef:string}
export interface ManualEventDraft {id:string; eventKey:string; entityKey:string; eventDay:string; traceRef:string;
  state:ObjectiveRecord['state']; confirmed:boolean; revenueMinor?:number|null}
export interface ManualReconciliationDraft {id:string; from:string; to:string; complete:boolean; receiptRef:string}
const objectiveKinds:readonly ObjectiveKind[]=['instagram_growth','linkedin_authority','relationship','b2b_opportunity','formation_sale'];
const textValue=(v:string,max:number)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw new Error('Preencha a referência ou o critério.');return v.trim();};
const integer=(v:unknown,negative=false):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&(negative||v>=0);
const nullableInteger=(v:unknown,negative=false)=>v===null||integer(v,negative);
function localDay(date:Date,timezone:string){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const get=(key:string)=>parts.find(p=>p.type===key)?.value;
  const value=`${get('year')}-${get('month')}-${get('day')}`;
  if(!day(value))throw new Error('Fuso ou data inválidos.');
  return value;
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
    const result=evaluatePersistedObjective({...s,versionId:goal.id},w,data,ref);
    if(result.status!=='ready')return result;
    return {...result,inputIds:{followers:data.followers.map(r=>r.id).sort(),records:data.records.map(r=>r.id).sort(),reconciliations:data.reconciliations.map(r=>r.id).sort()}};
  }
  const currentDay=(timezone:string)=>localDay(options.now?.()??new Date(),timezone);
  async function insertOne<T extends {id:string;user_id:string}>(s:VersionSelection,table:string,row:{id:string},signal?:AbortSignal):Promise<T>{
    guard(s);id(row.id);if(signal?.aborted)throw new Error('Registro cancelado.');
    const rows=await transport.insert<T>(table,row,{signal,returning:true});
    guard(s);
    if(rows.length!==1||rows[0].id!==row.id||rows[0].user_id!==s.userId)
      throw new Error('Não foi possível confirmar o registro. Consulte antes de tentar novamente.');
    return rows[0];
  }
  async function createVersion(s:VersionSelection,draft:ManualObjectiveDraft,signal?:AbortSignal){
    guard(s);id(draft.id);
    if(!objectiveKinds.includes(draft.objective)||(draft.objective==='instagram_growth'&&s.platform!=='instagram')
      ||(draft.objective==='linkedin_authority'&&s.platform!=='linkedin'))throw new Error('Objetivo incompatível com o canal.');
    const today=currentDay(draft.timezone);
    if(!day(draft.effectiveFrom)||draft.effectiveFrom<today)throw new Error('A versão não pode reinterpretar um período anterior.');
    const sale=draft.objective==='formation_sale';
    if(!nullableInteger(draft.targetCount,draft.objective==='instagram_growth')
      ||!nullableInteger(draft.targetRevenueMinor)||(!sale&&(draft.targetRevenueMinor!==null||draft.currency))
      ||(sale&&!/^[A-Z]{3}$/.test(draft.currency??'')))throw new Error('Meta ou moeda inválida.');
    const criterion=textValue(draft.criterion,2000),association_rule=textValue(draft.associationRule,2000);
    const latest=await transport.select<Pick<ObjectiveVersionRow,'version'>>('cv02_objective_versions',{
      user_id:eq(s.userId),campaign_id:eq(s.campaignId),account_id:eq(s.accountId),select:'version',order:'version.desc',limit:'1'},{signal});
    const next=(latest[0]?.version??0)+1;
    if(!Number.isSafeInteger(next)||next<1||next>2147483647)throw new Error('Versão inválida.');
    // Sem retry: o índice único resolve concorrência entre dois produtores.
    const row={id:draft.id,campaign_id:s.campaignId,profile_id:s.profileId,account_id:s.accountId,
      platform:s.platform,version:next,objective:draft.objective,source:'manual',criterion,association_rule,
      timezone:draft.timezone,effective_from:draft.effectiveFrom,target_count:draft.targetCount,
      target_revenue_minor:draft.targetRevenueMinor,currency:sale?draft.currency:null};
    return insertOne<ObjectiveVersionRow>(s,'cv02_objective_versions',row,signal);
  }
  async function selectedManualGoal(s:VersionSelection,signal?:AbortSignal){
    guard(s);
    if(!s.versionId)throw new Error('Selecione a versão do objetivo.');
    const versions=await listVersions(s,signal);
    // O fuso vem da versão consultada, não da configuração atual do navegador.
    if(versions.length!==1||versions[0].id!==s.versionId)throw new Error('Versão não encontrada.');
    const today=currentDay(versions[0].timezone);
    const goal=selectObjectiveVersion(versions,s,today);
    if(!goal||goal.source!=='manual')throw new Error('A origem deste objetivo não aceita registro manual.');
    return {goal,today};
  }
  async function recordFollower(s:VersionSelection,draft:ManualFollowerDraft,signal?:AbortSignal){
    guard(s);id(draft.id);
    if(s.platform!=='instagram'||!day(draft.sampleDay)||!integer(draft.followers))throw new Error('Contagem inválida.');
    const evidence_ref=textValue(draft.evidenceRef,300);
    const {goal,today}=await selectedManualGoal(s,signal);
    if(goal.objective!=='instagram_growth'||draft.sampleDay>today||draft.sampleDay<goal.effective_from)
      throw new Error('O ponto está fora do objetivo vigente ou no futuro.');
    const row={id:draft.id,account_id:s.accountId,source:'manual',sample_day:draft.sampleDay,timezone:goal.timezone,
      followers:draft.followers,evidence_ref};
    return insertOne<FollowerPointRow>(s,'cv02_follower_samples',row,signal);
  }
  async function recordEvent(s:VersionSelection,draft:ManualEventDraft,signal?:AbortSignal){
    guard(s);id(draft.id);
    const event_key=textValue(draft.eventKey,150),entity_key=textValue(draft.entityKey,150),trace_ref=textValue(draft.traceRef,300);
    if(!day(draft.eventDay)||typeof draft.confirmed!=='boolean')throw new Error('Data ou confirmação inválida.');
    const {goal,today}=await selectedManualGoal(s,signal);
    if(draft.eventDay>today||draft.eventDay<goal.effective_from||goal.objective==='instagram_growth')throw new Error('Evento fora do objetivo.');
    const sale=goal.objective==='formation_sale';
    const states=sale?['paid','refunded','rejected','pending']:goal.objective==='b2b_opportunity'
      ?['accepted','rejected','pending']:['qualified','rejected','pending'];
    const revenue=draft.revenueMinor??null;
    if(!states.includes(draft.state)||!nullableInteger(revenue)||(!sale&&revenue!==null)
      ||(sale&&draft.state==='refunded'&&revenue!==0))throw new Error('Estado ou valor incompatível com o objetivo.');
    const row={id:draft.id,objective_version_id:goal.id,event_key,entity_key,event_day:draft.eventDay,recorded_day:today,
      trace_ref,state:draft.state,confirmed:draft.confirmed,revenue_minor:revenue};
    return insertOne<ObjectiveEventRow>(s,'cv02_objective_records',row,signal);
  }
  async function reconcile(s:VersionSelection,draft:ManualReconciliationDraft,signal?:AbortSignal){
    guard(s);id(draft.id);
    if(!day(draft.from)||!day(draft.to)||draft.from>=draft.to||typeof draft.complete!=='boolean')throw new Error('Janela ou cobertura inválida.');
    const receipt_ref=textValue(draft.receiptRef,300);
    const {goal,today}=await selectedManualGoal(s,signal);
    if(goal.objective==='instagram_growth'||draft.from<goal.effective_from||draft.to>today)throw new Error('A janela ainda não foi concluída ou não pertence ao objetivo.');
    const row={id:draft.id,objective_version_id:goal.id,period_from:draft.from,period_to:draft.to,checked_day:today,
      complete:draft.complete,receipt_ref};
    return insertOne<ReconciliationRow>(s,'cv02_reconciliations',row,signal);
  }
  return {listVersions,load,createVersion,recordFollower,recordEvent,reconcile};
}
