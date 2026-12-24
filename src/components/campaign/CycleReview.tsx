import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/db';
import { reading, type Counts } from '@/lib/campaign/living';
import type { Campaign, CampaignCycle } from '@/types';

type Props = { campaign: Campaign; last?: CampaignCycle; reload: () => Promise<void>; today: string };
export function CycleReview({campaign: c, last, reload, today}: Props) {
  const [stats, setStats] = useState<Counts>();
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(7);
  const [review, setReview] = useState(false);
  const closed = c.metadata?.cv_close as { mode: string; snapshot?: Counts } | undefined;
  const live = c.metadata?.cv === 1 && c.status === 'active';
  async function act(action: 'next'|'simple'|'review'|'preview'|'summary') {
    if (busy) return;
    setBusy(true);
    try {
      const result = await db.rpc<Counts & { mode?: string }>('cv01_action', {
        p_id: c.id, p_action: action, p_revision: c.updated_at, p_last: last?.idx ?? null, p_days: days,
      });
      if (action === 'preview' || action === 'summary') { setStats(result); if (action === 'summary') setReview(true); return; }
      setStats(undefined);
      setReview(false);
      await reload();
      toast.success(action === 'next' ? 'Próximo ciclo disponível.' :
        result.mode === 'review' ? 'Revisão registrada. A agenda foi preservada.' : 'Encerramento registrado. A agenda foi preservada.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível concluir. Atualize a campanha.');
    } finally { setBusy(false); }
  }
  if (closed) return <section className="rounded-xl border p-4 space-y-2">
    <p>{closed.mode === 'simple' ? 'Encerrada sem análise final.' : 'Revisão de encerramento'}</p>
    {closed.mode === 'review' && closed.snapshot && <>
      <p>{reading(closed.snapshot)}</p>
      {stats && <p>Leitura atual · {reading(stats)}</p>}
      <Button variant="outline" disabled={busy} onClick={() => act('summary')}>Atualizar leitura</Button>
    </>}
  </section>;
  return <section className="rounded-xl border p-4 space-y-3" aria-label="Continuidade da campanha">
    {live && last && !stats && <>
      <p>Planejamento até {last.end_date.split('-').reverse().join('/')} · a campanha continua aberta.</p>
      {today >= last.start_date && <div className="flex flex-wrap gap-2 items-center">
        <label>Próximo ciclo (dias) <input className="bg-background border rounded p-1 w-16" type="number" min={1} max={28}
          value={days || ''} onChange={e => setDays(Number(e.target.value))}/></label>
        <Button variant="outline" disabled={busy || !Number.isInteger(days) || days<1 || days>28}
          onClick={() => act('next')}>Planejar próximo ciclo</Button>
      </div>}
    </>}
    {!stats ? <Button variant="outline" disabled={busy} onClick={() => act('preview')}>
      {c.status === 'ended' ? 'Finalizar revisão' : 'Encerrar'}
    </Button> : <>
      <h2 className="font-semibold">{c.status === 'ended' ? 'Como deseja finalizar a revisão?' : 'Como deseja encerrar esta campanha?'}</h2>
      <p>{stats.scheduled} publicações agendadas. Os horários, destinos e materiais serão mantidos.</p>
      {review && <div className="space-y-2">
        <p>{c.intent}</p>
        <p>{stats.originals} peças · {stats.published} publicações. {reading(stats)}</p>
        {!!stats.scheduled && <p>Leitura provisória. Atualize depois das entregas.</p>}
        <p>Nenhuma conclusão será aplicada automaticamente a outras campanhas.</p>
      </div>}
      <div className="flex flex-wrap gap-2">
        {!review && <Button disabled={busy} variant="outline" onClick={() => act('simple')}>Apenas encerrar</Button>}
        <Button disabled={busy} onClick={async () => {
          if (review) return act('review');
          await act('summary');
        }}>{review ? 'Confirmar encerramento com leitura' : 'Encerrar com aprendizado'}</Button>
        <Button disabled={busy} variant="ghost" onClick={() => {setStats(undefined); setReview(false);}}>Cancelar</Button>
      </div>
    </>}
  </section>;
}
