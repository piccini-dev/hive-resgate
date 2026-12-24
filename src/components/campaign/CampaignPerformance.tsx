import { useEffect, useRef, useState } from 'react';
import { immediateSuccessor } from '@/lib/campaign/cv02-handoff';
import { Button } from '@/components/ui/button';
import { CampaignObjectiveEvidence, cv02EvidenceEnabled } from './CampaignObjectiveEvidence';
import { loadCampaignEvidence } from '@/lib/campaign/cv02-api';
import { cycleReadingWindow, reviewAdvice, REVIEW_ADVICE, type ReadyReading } from '@/lib/campaign/cv02-review';
import { followerSampleFromSnapshot } from '@/lib/campaign/cv02-objectives';
import { localInputToIso, scheduleTimeZone, formatInZone } from '@/lib/schedule';
import type { Campaign, CampaignCycle, SocialAccount } from '@/types';

const sourceLabels:Record<string,string>={instagram_api:'Instagram · integração',linkedin_apify:'LinkedIn · coleta',
  linkedin_export:'LinkedIn · exportação',manual:'Registro manual'};
const dateLabel=(d:string)=>d.split('-').reverse().join('/');
const percent=(value:number|null)=>value===null?'—':(value*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%';
type Props={campaign:Campaign;cycles:CampaignCycle[];accounts:SocialAccount[];today:string};

export function CampaignPerformance({campaign,cycles,accounts,today}:Props){
  const eligible=cycles.filter(c=>c.campaign_id===campaign.id && c.start_date<=today);
  const [cycleId,setCycleId]=useState(()=>eligible[eligible.length-1]?.id??'');
  const [reading,setReading]=useState<ReadyReading>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>{request.current?.abort();},[]);
  const selected=eligible.find(c=>c.id===cycleId)??eligible[eligible.length-1];
  async function evaluate(){
    if(!selected||busy)return;
    request.current?.abort();
    const controller=new AbortController();request.current=controller;
    setReading(undefined);setError('');setBusy(true);
    try{
      const window=cycleReadingWindow(selected.start_date,selected.end_date,new Date().toISOString(),localInputToIso);
      const result=await loadCampaignEvidence(campaign,accounts,window,controller.signal);
      if(controller.signal.aborted)return;
      if(result.status==='ready')setReading(result);
      else setError('O perfil da campanha precisa de revisão antes da avaliação.');
    }catch{
      if(!controller.signal.aborted)setError('Não foi possível consultar as evidências. Tente novamente.');
    }finally{
      if(!controller.signal.aborted)setBusy(false);
    }
  }
  function changeCycle(id:string){
    request.current?.abort();request.current=null;
    setCycleId(id);setReading(undefined);setBusy(false);setError('');
  }
  if(!selected)return null;
  return <section className="rounded-xl border p-4 space-y-4" aria-label="Desempenho da campanha" data-testid="cv02-performance">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-lg font-semibold">Desempenho</h2>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">Ciclo de execução
          <select className="block max-w-full rounded-md border border-input bg-background p-2 text-sm"
            value={selected.id} onChange={e=>changeCycle(e.target.value)} data-testid="cv02-cycle">
            {eligible.map(c=><option key={c.id} value={c.id}>Ciclo {c.idx} · {dateLabel(c.start_date)} a {dateLabel(c.end_date)}</option>)}
          </select>
        </label>
        <Button variant="outline" onClick={evaluate} disabled={busy} data-testid="cv02-evaluate">
          {busy?'Consultando…':reading?'Atualizar avaliação':'Avaliar desempenho'}
        </Button>
      </div>
    </div>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {reading&&<div className="space-y-4" aria-live="polite">
      <div className="text-sm text-muted-foreground">
        <p>Leitura em {formatInZone(reading.window.asOf)} · {scheduleTimeZone()}</p>
        {campaign.intent&&<p className="mt-1 text-foreground"><strong>Intenção:</strong> {campaign.intent}</p>}
        <p>{selected.end_date>today?<>Próxima revisão sugerida: {dateLabel(selected.end_date)}.</>:<>Revisão disponível desde {dateLabel(selected.end_date)}.</>} Atualize após a maturação das últimas entregas.</p>
      </div>
      {reading.accounts.length===0&&<p className="text-sm">Não há conta elegível para avaliação.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {reading.accounts.map(a=>{
          const account=accounts.find(x=>x.id===a.accountId);
          const snapshot=followerSampleFromSnapshot(a.accountId,a.platform,account?.metadata?.ig,scheduleTimeZone());
          return <article key={a.accountId} className="rounded-lg border p-3 space-y-3">
            <div>
              <h3 className="font-semibold">{account?.label??a.platform}</h3>
              <p className="text-sm text-muted-foreground">{account?.handle?account.handle+' · ':''}{a.platform==='instagram'?'Instagram':a.platform==='linkedin'?'LinkedIn':a.platform}</p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div><span className="text-muted-foreground">Publicadas no ciclo</span><p className="text-xl font-semibold tabular-nums">{a.published}</p></div>
              <div><span className="text-muted-foreground">Ainda imaturas</span><p className="text-xl font-semibold tabular-nums">{a.immature}</p></div>
              <div><span className="text-muted-foreground">Originais publicados</span><p className="font-semibold tabular-nums">{a.originals}</p></div>
              <div><span className="text-muted-foreground">Agendadas na campanha</span><p className="font-semibold tabular-nums">{a.scheduled}</p></div>
            </div>
            {snapshot&&snapshot.date<=today&&<div className="border-t pt-3 text-sm">
              <p><strong>{snapshot.followers?.toLocaleString('pt-BR')}</strong> seguidores · retrato de {dateLabel(snapshot.date)}</p>
              <p className="text-muted-foreground">Ponto isolado da conta; o saldo do período ainda não está comprovado.</p>
            </div>}
            <div className="border-t pt-3 space-y-2">
              <h4 className="text-sm font-semibold">Cobertura por fonte</h4>
              {!a.sources.length?<p className="text-sm text-muted-foreground">{a.published?'Nenhuma captura válida disponível.':'Sem publicações elegíveis no período.'}</p>:a.sources.map(s=><div key={s.source} className="space-y-1 text-sm">
                <div className="flex justify-between gap-2"><span>{sourceLabels[s.source]??s.source}</span><strong className="tabular-nums">{percent(s.coverage.coverage)}</strong></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full bg-primary" style={{width:(100*(s.coverage.coverage??0))+'%'}}/></div>
                <p className="text-muted-foreground">{s.coverage.measured}/{s.coverage.published} publicações medidas · {s.coverage.matureMeasured} com captura madura · {s.coverage.matureUnmeasured} maduras sem captura válida</p>
              </div>)}
            </div>
          </article>;
        })}
      </div>
      {Object.values(reading.gaps).some(n=>n>0)&&<div className="text-sm rounded-md border p-3">
        <h3 className="font-semibold">Lacunas de atribuição</h3>
        <p>{reading.gaps.attribution} vínculos de perfil · {reading.gaps.account} vínculos de conta · {reading.gaps.publicationDate} datas de publicação · {reading.gaps.missingAccounts} contas indisponíveis. Registros excluídos dos denominadores elegíveis.</p>
      </div>}
      <div className="space-y-2">
        <h3 className="font-semibold text-sm">Próximos passos</h3>
        <ul className="list-disc pl-5 text-sm space-y-1">{reviewAdvice(reading).filter(code=>!cv02EvidenceEnabled||code!=='define_objective').map(code=><li key={code}>{REVIEW_ADVICE[code]}</li>)}</ul>
        <p className="text-sm text-muted-foreground">A avaliação não altera a pauta, a agenda nem incorpora aprendizados automaticamente.</p>
      </div>
    </div>}
    <CampaignObjectiveEvidence campaign={campaign} accounts={accounts} today={today} cycle={selected} successor={immediateSuccessor(campaign,selected,cycles)}/>
  </section>;
}
