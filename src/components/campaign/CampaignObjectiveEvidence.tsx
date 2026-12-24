import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Cv02NextCycleDecision } from './Cv02NextCycleDecision';
import { Button } from '@/components/ui/button';
import { db, getCurrentUserId } from '@/lib/db';
import { createCv02Store } from '@/lib/campaign/cv02-store';
import { previousEquivalent, type ObjectiveKind, type ObjectiveRecord } from '@/lib/campaign/cv02-objectives';
import { canObjectivePanel, cycleObjectiveWindow, deploymentEvidenceFlag, objectiveOptions, OBJECTIVE_LABELS, OBJECTIVE_INDICATORS,
  parseOptionalCount,parseOptionalMoney } from '@/lib/campaign/cv02-ui';
import { scheduleTimeZone } from '@/lib/schedule';
import type { ObjectiveVersionRow, VersionSelection } from '@/lib/campaign/cv02-persistence';
import type { Campaign,CampaignCycle,SocialAccount } from '@/types';

// CV-02 aprovado para o site de teste GitHub Pages; flag explícita permite desligar.
export const cv02EvidenceEnabled=deploymentEvidenceFlag(import.meta.env.VITE_CV02_EVIDENCE_ENABLED,import.meta.env.VITE_APP_ENV);
const store=createCv02Store({transport:db,enabled:()=>cv02EvidenceEnabled,userId:getCurrentUserId});
const inputClass='block w-full rounded-md border border-input bg-background p-2 text-sm';
const dateLabel=(d:string)=>d.split('-').reverse().join('/');
const numberLabel=(n:number|null)=>n===null?'Não comprovado':n.toLocaleString('pt-BR');
const stateLabels:Record<ObjectiveRecord['state'],string>={qualified:'Qualificado',accepted:'Aceita',paid:'Pago',refunded:'Estorno total',rejected:'Rejeitado',pending:'Pendente'};
type Props={campaign:Campaign;accounts:SocialAccount[];today:string;cycle?:CampaignCycle;successor?:CampaignCycle};
type Assessment=Awaited<ReturnType<typeof store.load>>;
const errorText=(e:unknown)=>e instanceof Error&&!/^HTTP |network|fetch/i.test(e.message)?e.message:'Não foi possível confirmar a operação. Consulte novamente antes de repetir.';

export function CampaignObjectiveEvidence(props:Props){
  if(!cv02EvidenceEnabled||!canObjectivePanel(props.campaign))return null;
  return <ObjectiveAccounts {...props}/>;
}
function ObjectiveAccounts({campaign,accounts,today,cycle,successor}:Props){
  const eligible=accounts.filter(a=>campaign.account_ids.includes(a.id)&&objectiveOptions(a.platform).length);
  const [accountId,setAccountId]=useState(eligible[0]?.id??'');
  const selected=eligible.find(a=>a.id===accountId)??eligible[0];
  if(!selected||!campaign.profile_id)return null;
  return <section className="border rounded-lg p-4 space-y-3" aria-label="Objetivo estratégico" data-testid="cv02-objective">
    <div className="flex flex-wrap justify-between gap-2 items-center">
      <h3 className="font-semibold">Objetivo estratégico</h3>
      <label className="text-sm">Conta<select value={selected.id} onChange={e=>setAccountId(e.target.value)} className={inputClass}>
        {eligible.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}
      </select></label>
    </div>
    <ObjectiveAccount key={selected.id+':'+(cycle?.id??'setup')} campaign={campaign} account={selected} today={today} cycle={cycle} successor={successor}/>
  </section>;
}
function ObjectiveAccount({campaign,account,today,cycle,successor}:{campaign:Campaign;account:SocialAccount;today:string;cycle?:CampaignCycle;successor?:CampaignCycle}){
  const scope:VersionSelection={userId:campaign.user_id,campaignId:campaign.id,profileId:campaign.profile_id!,
    accountId:account.id,platform:account.platform as 'instagram'|'linkedin'};
  const options=objectiveOptions(account.platform);
  const [versions,setVersions]=useState<ObjectiveVersionRow[]>([]);
  const [opened,setOpened]=useState(false);
  const [versionId,setVersionId]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [assessment,setAssessment]=useState<Assessment>();
  const [compare,setCompare]=useState(false);
  const [newGoal,setNewGoal]=useState(false);
  const [kind,setKind]=useState<ObjectiveKind>(options[0]);
  const [criterion,setCriterion]=useState('');
  const [rule,setRule]=useState('');
  const [effective,setEffective]=useState(today);
  const [target,setTarget]=useState('');
  const [targetRevenue,setTargetRevenue]=useState('');
  const [mode,setMode]=useState<'none'|'record'|'reconcile'>('none');
  const [recordDate,setRecordDate]=useState(today);
  const [quantity,setQuantity]=useState('');
  const [proof,setProof]=useState('');
  const [eventKey,setEventKey]=useState('');
  const [entityKey,setEntityKey]=useState('');
  const [state,setState]=useState<ObjectiveRecord['state']>('pending');
  const [confirmed,setConfirmed]=useState(false);
  const [revenue,setRevenue]=useState('');
  const [complete,setComplete]=useState(false);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>{request.current?.abort();},[]);
  const goal=versions.find(v=>v.id===versionId);
  const canChange=['draft','active','paused'].includes(campaign.status);
  const canRecord=goal?.source==='manual'&&goal.effective_from<=today&&(campaign.status!=='draft'||goal.objective==='instagram_growth');
  const clearRecord=()=>{setMode('none');setProof('');setEventKey('');setEntityKey('');setQuantity('');setRevenue('');setConfirmed(false);setComplete(false);setState('pending');};
  async function run(action:(signal:AbortSignal)=>Promise<void>){
    if(busy)return;
    const c=new AbortController();request.current=c;setBusy(true);setError('');setNotice('');
    try{await action(c.signal);}catch(e){if(!c.signal.aborted)setError(errorText(e));}
    finally{if(!c.signal.aborted)setBusy(false);}
  }
  async function readVersions(){
    await run(async signal=>{
      const rows=(await store.listVersions(scope,signal)).sort((a,b)=>b.version-a.version);
      if(signal.aborted)return;
      setVersions(rows);setOpened(true);setAssessment(undefined);
      setVersionId(rows.find(v=>v.effective_from<=today)?.id??rows[0]?.id??'');
      clearRecord();setNewGoal(false);
    });
  }
  async function saveGoal(e:FormEvent){
    e.preventDefault();if(!canChange)return;
    await run(async signal=>{
      const row=await store.createVersion(scope,{id:crypto.randomUUID(),objective:kind,criterion,associationRule:rule,
        timezone:scheduleTimeZone(),effectiveFrom:effective,targetCount:parseOptionalCount(target,kind==='instagram_growth'),
        targetRevenueMinor:kind==='formation_sale'?parseOptionalMoney(targetRevenue):null,currency:kind==='formation_sale'?'BRL':null},signal);
      if(signal.aborted)return;
      setVersions(prev=>[row,...prev]);setVersionId(row.id);setNewGoal(false);setAssessment(undefined);clearRecord();setNotice('Nova versão do objetivo registrada.');
    });
  }
  async function evaluate(){
    if(!cycle)return;
    await run(async signal=>{
      const w=cycleObjectiveWindow(cycle.start_date,cycle.end_date,today);
      const result=await store.load(scope,w,compare?previousEquivalent(w):undefined,signal);
      if(!signal.aborted)setAssessment(result);
    });
  }
  async function saveRecord(e:FormEvent){
    e.preventDefault();if(!goal||!canRecord)return;
    const s={...scope,versionId:goal.id};
    await run(async signal=>{
      if(goal.objective==='instagram_growth'){
        const followers=parseOptionalCount(quantity);
        if(followers===null)throw Error('Informe a quantidade de seguidores.');
        await store.recordFollower(s,{id:crypto.randomUUID(),sampleDay:recordDate,followers,evidenceRef:proof},signal);
      }else{
        await store.recordEvent(s,{id:crypto.randomUUID(),eventKey,entityKey,eventDay:recordDate,traceRef:proof,state,confirmed,
          revenueMinor:goal.objective==='formation_sale'?parseOptionalMoney(revenue):null},signal);
      }
      if(!signal.aborted){clearRecord();setAssessment(undefined);setNotice('Evidência registrada. Atualize a avaliação do ciclo.');}
    });
  }
  async function saveReconciliation(e:FormEvent){
    e.preventDefault();if(!goal||!cycle||!canRecord)return;
    await run(async signal=>{
      const w=cycleObjectiveWindow(cycle.start_date,cycle.end_date,today);
      await store.reconcile({...scope,versionId:goal.id},{id:crypto.randomUUID(),from:w.from,to:w.to,complete,receiptRef:proof},signal);
      if(!signal.aborted){clearRecord();setAssessment(undefined);setNotice('Revisão de cobertura registrada.');}
    });
  }
  const stateOptions:ObjectiveRecord['state'][]=goal?.objective==='formation_sale'?['pending','paid','refunded','rejected']:
    goal?.objective==='b2b_opportunity'?['pending','accepted','rejected']:['pending','qualified','rejected'];
  const closedCycle=cycle&&cycle.end_date<today;
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={busy} onClick={readVersions}>{opened?'Atualizar objetivos':'Consultar e configurar objetivo'}</Button>
      {opened&&canChange&&<Button variant="outline" disabled={busy} onClick={()=>{setNewGoal(!newGoal);clearRecord();}}>Novo objetivo / versão</Button>}
    </div>
    {error&&<p role="alert" className="text-destructive text-sm">{error}</p>}
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {opened&&!versions.length&&<p className="text-sm text-muted-foreground">Nenhum objetivo registrado para esta conta.</p>}
    {newGoal&&<form onSubmit={saveGoal} className="space-y-3 border rounded-md p-3">
      <label className="text-sm">Objetivo<select className={inputClass} value={kind} onChange={e=>setKind(e.target.value as ObjectiveKind)}>
        {options.map(k=><option key={k} value={k}>{OBJECTIVE_LABELS[k]}</option>)}</select></label>
      <label className="text-sm">Critério verificável<textarea className={inputClass} value={criterion} onChange={e=>setCriterion(e.target.value)} required maxLength={2000}/></label>
      <label className="text-sm">Regra de associação à campanha<textarea className={inputClass} value={rule} onChange={e=>setRule(e.target.value)} required maxLength={2000}/></label>
      <div className="grid md:grid-cols-2 gap-2">
        <label className="text-sm">Vigente a partir de<input type="date" className={inputClass} min={today} value={effective} onChange={e=>setEffective(e.target.value)} required/></label>
        <label className="text-sm">Meta: {OBJECTIVE_INDICATORS[kind]} (opcional)<input className={inputClass} inputMode="numeric" value={target} onChange={e=>setTarget(e.target.value)}/></label>
        {kind==='formation_sale'&&<label className="text-sm">Meta de receita líquida (R$, opcional)<input className={inputClass} inputMode="decimal" value={targetRevenue} onChange={e=>setTargetRevenue(e.target.value)}/></label>}
      </div>
      <p className="text-xs text-muted-foreground">Fonte inicial: registro manual. Versões anteriores permanecem no histórico.</p>
      <Button type="submit" disabled={busy}>Registrar objetivo</Button>
    </form>}
    {opened&&versions.length>0&&<div className="space-y-2">
      <label className="text-sm">Versão para registrar evidências<select className={inputClass} value={versionId} disabled={busy}
        onChange={e=>{setVersionId(e.target.value);clearRecord();}}>
        {versions.map(v=><option key={v.id} value={v.id}>V{v.version} · {OBJECTIVE_LABELS[v.objective]} · {dateLabel(v.effective_from)}</option>)}</select></label>
      {goal&&<div className="text-sm text-muted-foreground"><p>{goal.criterion}</p><p>{goal.association_rule}</p>
        <p>Fonte: {goal.source==='manual'?'Registro manual':goal.source} · Fuso: {goal.timezone}</p></div>}
      {canRecord&&<div className="flex gap-2 flex-wrap">
        <Button variant="outline" disabled={busy} onClick={()=>{clearRecord();setMode('record');setNewGoal(false);}}>{goal?.objective==='instagram_growth'?'Registrar contagem de seguidores':'Registrar evidência'}</Button>
        {goal?.objective!=='instagram_growth'&&closedCycle&&<Button variant="outline" disabled={busy} onClick={()=>{clearRecord();setMode('reconcile');setNewGoal(false);}}>Revisar cobertura do ciclo</Button>}
      </div>}
    </div>}
    {mode==='record'&&goal&&canRecord&&<form className="space-y-2 border rounded-md p-3" onSubmit={saveRecord}>
      <label className="text-sm">Data da evidência<input type="date" min={goal.effective_from} max={today} required className={inputClass} value={recordDate} onChange={e=>setRecordDate(e.target.value)}/></label>
      {goal.objective==='instagram_growth'?<label className="text-sm">Seguidores da conta<input className={inputClass} inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value)} required/></label>:<>
        <p className="text-xs text-muted-foreground">Use identificadores opacos, sem nomes, e-mails, conversas ou dados pessoais.</p>
        <label className="text-sm">Chave do evento<input className={inputClass} value={eventKey} onChange={e=>setEventKey(e.target.value)} required maxLength={150}/></label>
        <label className="text-sm">Chave do interlocutor, oportunidade ou pedido<input className={inputClass} value={entityKey} onChange={e=>setEntityKey(e.target.value)} required maxLength={150}/></label>
        <label className="text-sm">Estado<select className={inputClass} value={state} onChange={e=>setState(e.target.value as ObjectiveRecord['state'])}>{stateOptions.map(st=><option key={st} value={st}>{stateLabels[st]}</option>)}</select></label>
        {goal.objective==='formation_sale'&&<label className="text-sm">Receita líquida (R$; zero em estorno total)<input className={inputClass} value={revenue} onChange={e=>setRevenue(e.target.value)} inputMode="decimal"/></label>}
        <label className="flex gap-2 text-sm items-center"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Estado confirmado por evidência verificável</label>
      </>}
      <label className="text-sm">Referência da evidência (identificador opaco)<input className={inputClass} value={proof} onChange={e=>setProof(e.target.value)} required maxLength={300}/></label>
      <div className="flex gap-2"><Button type="submit" disabled={busy}>Registrar</Button><Button type="button" variant="ghost" disabled={busy} onClick={clearRecord}>Cancelar</Button></div>
    </form>}
    {mode==='reconcile'&&goal&&cycle&&canRecord&&<form onSubmit={saveReconciliation} className="space-y-2 border rounded-md p-3">
      <p className="text-sm">Ciclo {cycle.idx} · {dateLabel(cycle.start_date)} a {dateLabel(cycle.end_date)}</p>
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={complete} onChange={e=>setComplete(e.target.checked)}/> Confirmei a cobertura completa da fonte neste ciclo</label>
      <label className="text-sm">Referência da revisão<input className={inputClass} required maxLength={300} value={proof} onChange={e=>setProof(e.target.value)}/></label>
      <div className="flex gap-2"><Button type="submit" disabled={busy}>Registrar revisão</Button><Button type="button" variant="ghost" disabled={busy} onClick={clearRecord}>Cancelar</Button></div>
    </form>}
    {cycle&&<div className="space-y-2 border-t pt-3">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={compare} onChange={e=>{setCompare(e.target.checked);setAssessment(undefined);}}/> Comparar com período anterior equivalente</label>
      <Button variant="outline" disabled={busy} onClick={evaluate}>Avaliar objetivo do ciclo {cycle.idx}</Button>
      {assessment?.status==='objective_missing'&&<p className="text-sm">Nenhuma versão vigente no início do ciclo. Não é possível reconstruir a meta anterior.</p>}
      {assessment?.status==='ready'&&<div aria-live="polite" className="space-y-2 text-sm">
        <p className="font-semibold">{OBJECTIVE_INDICATORS[assessment.goal.objective]} · V{assessment.goal.version}</p>
        <div className="grid grid-cols-3 gap-2">
          <div><span className="text-muted-foreground">Referência</span><p className="font-semibold">{numberLabel(assessment.assessment.count.reference)}</p></div>
          <div><span className="text-muted-foreground">Atual</span><p className="font-semibold">{numberLabel(assessment.assessment.count.current)}</p></div>
          <div><span className="text-muted-foreground">Meta</span><p className="font-semibold">{assessment.assessment.count.target===null?'Não definida':numberLabel(assessment.assessment.count.target)}</p></div>
        </div>
        {assessment.assessment.current.count===null&&assessment.assessment.current.observedCount!==null&&<p>Observado parcialmente: {numberLabel(assessment.assessment.current.observedCount)}. Não é o resultado final.</p>}
        {assessment.assessment.revenue&&<p>Receita líquida: {assessment.assessment.revenue.current===null?'Não comprovada':(assessment.assessment.revenue.current/100).toLocaleString('pt-BR',{style:'currency',currency:assessment.goal.currency??'BRL'})}</p>}
        <p>{assessment.assessment.current.attribution==='account_only'?'Evolução da conta; não atribuída exclusivamente à campanha.':
          'Associação verificável, não demonstra causalidade.'}</p>
        <Cv02NextCycleDecision key={assessment.goal.id+':'+(successor?.id??'none')} campaign={campaign} source={cycle} target={successor} reading={assessment}/>
        <p>{assessment.assessment.count.targetStatus==='met'?'Meta atingida':assessment.assessment.count.targetStatus==='not_met'?'Meta não atingida':'Meta ou resultado inconclusivo.'}</p>
      </div>}
    </div>}
  </div>;
}
