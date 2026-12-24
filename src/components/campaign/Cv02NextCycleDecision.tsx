import { useEffect,useState } from 'react';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/db';
import { buildReviewDecision, DECISION_LABELS, suggestedDecision, type ReadyObjective, type ReviewDecision, type ReviewDecisionRow } from '@/lib/campaign/cv02-handoff';
import type { Campaign, CampaignCycle, SocialAccount } from '@/types';

export function Cv02NextCycleDecision({campaign,source,target,reading}:{campaign:Campaign;source:CampaignCycle;target?:CampaignCycle;reading:ReadyObjective}){
  const [row,setRow]=useState<ReviewDecisionRow>();
  const [loaded,setLoaded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [decision,setDecision]=useState<ReviewDecision>(suggestedDecision(reading));
  const [rationale,setRationale]=useState('');
  useEffect(()=>{
    if(!target)return;
    let alive=true;setLoaded(false);setRow(undefined);setError('');
    db.select<ReviewDecisionRow>('cv02_plan_decisions',{target_cycle_id:'eq.'+target.id,account_id:'eq.'+reading.goal.account_id,limit:'1'})
      .then(rows=>{if(alive){setRow(rows[0]);setLoaded(true);}}).catch(()=>{if(alive)setError('Não foi possível consultar a decisão. Atualize a avaliação.');});
    return()=>{alive=false;};
  },[target?.id,reading.goal.account_id]);
  if(campaign.status!=='active')return null;
  if(!target)return <p className="text-sm text-muted-foreground">Para usar esta avaliação, crie o ciclo seguinte e volte aqui antes de iniciar seu planejamento.</p>;
  async function save(){
    if(!target||busy||!loaded||row)return;
    setBusy(true);setError('');
    try{
      const draft=buildReviewDecision(campaign,source,target,reading,decision,rationale);
      const [saved]=await db.insert<ReviewDecisionRow>('cv02_plan_decisions',draft);
      if(!saved||saved.target_cycle_id!==target.id||saved.user_id!==campaign.user_id)throw Error('Registro não confirmado.');
      setRow(saved);
    }catch{setError('Não foi possível confirmar a decisão. Atualize a avaliação antes de tentar novamente.');}
    finally{setBusy(false);}
  }
  return <section className="rounded-md border p-3 space-y-2" data-testid="cv02-next-cycle-decision">
    <h4 className="font-semibold">Decisão para o ciclo {target.idx}</h4>
    {error&&<p role="alert">{error}</p>}
    {row?<><p>Decisão registrada: {DECISION_LABELS[row.decision]}</p><p>{row.rationale}</p><p className="text-muted-foreground">Referência: ciclo {source.idx}, objetivo V{reading.goal.version}. Nenhuma alteração automática na agenda.</p></>:loaded&&<>
      <label>Orientação<select className="block w-full border rounded p-2" value={decision} onChange={e=>setDecision(e.target.value as ReviewDecision)}>
        {Object.entries(DECISION_LABELS).filter(([key])=>key!=='test_adjustment'||reading.assessment.current.complete).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>O que levar ao próximo ciclo e por quê?<textarea className="block w-full border rounded p-2" value={rationale} maxLength={1000} onChange={e=>setRationale(e.target.value)}/></label>
      <p className="text-muted-foreground">A decisão fica vinculada às evidências desta avaliação. Não muda cadência, estratégia ou publicações; não é uma lição permanente.</p>
      <Button variant="outline" disabled={busy||!rationale.trim()} onClick={save}>Confirmar decisão para o próximo ciclo</Button>
    </>}
  </section>;
}
// Leitura no próprio planejamento, tanto no percurso do acervo quanto na pauta clássica.
export function Cv02PlanContext({cycle,accounts,enabled}:{cycle:CampaignCycle;accounts:SocialAccount[];enabled:boolean}){
  const [rows,setRows]=useState<ReviewDecisionRow[]>([]);
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(!enabled)return;
    let alive=true;setRows([]);setError(false);
    db.select<ReviewDecisionRow>('cv02_plan_decisions',{target_cycle_id:'eq.'+cycle.id,order:'created_at.asc'})
      .then(r=>{if(alive)setRows(r);}).catch(()=>{if(alive)setError(true);});
    return()=>{alive=false;};
  },[cycle.id,enabled]);
  if(!enabled)return null;
  if(error)return <p role="alert" className="text-sm">Não foi possível consultar as decisões do ciclo anterior.</p>;
  if(!rows.length)return null;
  return <section className="rounded-xl border p-4 space-y-2 text-sm" data-testid="cv02-plan-context">
    <h3 className="font-semibold">Orientações do ciclo anterior</h3>
    {rows.map(r=><div key={r.id}><strong>{accounts.find(a=>a.id===r.account_id)?.label??'Conta registrada'} · {DECISION_LABELS[r.decision]}</strong>
      <p>{r.rationale}</p><p className="text-muted-foreground">Avaliação de {r.window_from} a {new Date(Date.parse(r.window_to)-86400000).toISOString().slice(0,10)} · {r.snapshot.interpretation==='inconclusive'?'Inconclusiva':'Observacional, sem causalidade'}</p></div>)}
    <p className="text-muted-foreground">Referências confirmadas pelo produtor, não mudanças automáticas da pauta ou frequência.</p>
  </section>;
}
