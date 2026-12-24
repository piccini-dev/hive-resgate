import { isoToLocalInput } from '@/lib/schedule';
import { executionCycle } from '@/lib/campaign/living';
// Detalhe da campanha: primeiro o trabalho (posts para aprovar, aprovados, programados e
// publicados, e por onde continuar). Estratégia, jornada, perfil e contas ficam recolhidos
// em "Estratégia e configurações" (pedido do Marcos na call de 06/12).
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, ImageIcon, Instagram, Linkedin, Loader2, Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { CycleReview } from '@/components/campaign/CycleReview';
import { CampaignPerformance } from '@/components/campaign/CampaignPerformance';
import { CampaignObjectiveEvidence } from '@/components/campaign/CampaignObjectiveEvidence';
import { canReviewPerformance } from '@/lib/campaign/cv02-review';
import { MixBars } from '@/components/campaign/MixBars';
import { StrategyMatrix } from '@/components/campaign/StrategyMatrix';
import { WeeklyLine } from '@/components/campaign/WeeklyLine';
import { AcjCampaignPanel } from '@/components/acj/AcjCampaignPanel';
import { ProfilePicker } from '@/components/identity/ProfilePicker';
import { accountApi, campaignApi, cycleApi } from '@/lib/campaignApi';
import { db } from '@/lib/db';
import { campaignWeek, formatDay, formatRange } from '@/lib/campaign/dates';
import { CAMPAIGN_STATUS_LABELS, NETWORK_CHOICES, networkChoice } from '@/lib/campaign/labels';
import { isEmptyProductionShell } from '@/lib/campaign/production-plan';
import { FORMAT_LABELS } from '@/lib/sequence/service';
import { CAMPAIGN_TYPE_LABELS, type Campaign, type CampaignCycle, type PostUnit, type SocialAccount, type UserPost } from '@/types';
import { todayISO } from '@/lib/schedule';

type Post = Pick<UserPost, 'id' | 'title' | 'platform' | 'format' | 'status' | 'cycle_id' | 'scheduled_date' | 'published_at' | 'published_date' | 'caption' | 'carousel_text' | 'rendered_slides' | 'metadata'>;
type Stage = 'review' | 'approved' | 'scheduled' | 'published';
const STAGES: Array<{ key: Stage; title: string; count: (n: number) => string }> = [
  { key: 'review', title: 'Para aprovar', count: (n) => `${n} para aprovar` },
  { key: 'approved', title: 'Aprovados, falta programar', count: (n) => (n === 1 ? '1 aprovado' : `${n} aprovados`) },
  { key: 'scheduled', title: 'Programados', count: (n) => (n === 1 ? '1 programado' : `${n} programados`) },
  { key: 'published', title: 'Publicados', count: (n) => (n === 1 ? '1 publicado' : `${n} publicados`) },
];
const stageOf = (p: Post): Stage | null =>
  p.status === 'published' || p.status === 'scheduled' || p.status === 'approved' ? p.status
    : p.status !== 'archived' && !isEmptyProductionShell(p) ? 'review' : null;
const summary = (posts: Post[]) => STAGES.map((s) => [s, posts.filter((p) => stageOf(p) === s.key).length] as const)
  .filter(([, n]) => n > 0).map(([s, n]) => s.count(n)).join(' · ');
const SHOWN = 8;
const selectClass = 'w-full rounded-md border border-input bg-background p-2 text-sm';

export function CampaignDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [campaign, setCampaign] = useState<Campaign | null | undefined>(undefined);
  const [deliveries, setDeliveries] = useState<Post[]>([]);
  const [cycles, setCycles] = useState<CampaignCycle[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  // Rascunhos de edição SEPARADOS do dado do servidor: um recarregamento
  // (StrictMode, refetch) nunca apaga o que a pessoa está digitando.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [showMatrix, setShowMatrix] = useState(false);
  const [cadenceDraft, setCadenceDraft] = useState<Record<string, number> | null>(null);
  const [focusDraft, setFocusDraft] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    const [c, cy, acc] = await Promise.all([campaignApi.get(id), cycleApi.listByCampaign(id), accountApi.list()]);
    setCampaign(c); setCycles(cy); setAccounts(acc);
    if (!cy.length) return;
    // A campanha pode ter mais ciclos do que cabem na URL.
    const rows = await db.select<Post>('user_posts', { campaign_id: `eq.${id}`, status: 'neq.archived',
      select: 'id,title,platform,format,status,cycle_id,scheduled_date,published_at,published_date,caption,carousel_text,rendered_slides,metadata', order: 'created_at.desc' });
    setDeliveries(rows.filter(p => p.status === 'published' || p.status === 'scheduled'));
    const list = rows.filter((p) => !p.metadata?.delivery_of);
    setPosts(list);
    // Carrossel e stories guardam a capa na primeira página.
    const pages = list.length ? await db.select<Pick<PostUnit, 'post_id' | 'rendered_url'>>('post_units',
      { post_id: `in.(${list.map((p) => p.id).join(',')})`, position: 'eq.1', select: 'post_id,rendered_url' }) : [];
    setCovers(Object.fromEntries(pages.flatMap((u) => (u.rendered_url ? [[u.post_id, u.rendered_url]] : []))));
  }, [id]);

  useEffect(() => { void load().catch(() => setCampaign((c) => c ?? null)); }, [load]);

  if (campaign === undefined) return <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-accent" /></div>;
  if (campaign === null) {
    return (
      <div className="mx-auto max-w-3xl p-8 text-center">
        <p className="text-muted-foreground">Campanha não encontrada.</p>
        <Button asChild variant="outline" className="mt-4"><Link to="/campanhas">Voltar</Link></Button>
      </div>
    );
  }

  const wk = campaignWeek(campaign.start_date, campaign.duration_weeks);
  const today = todayISO();
  const campaignAccounts = accounts.filter((a) => campaign.account_ids.includes(a.id));
  const execution = new Map<string, number>();
  if (campaign.metadata?.cv === 1) for (const p of deliveries) {
    const date = p.status === 'published' ? p.published_at ?? p.published_date : p.scheduled_date;
    if (!date) continue;
    const day = date.length === 10 ? date : isoToLocalInput(date).slice(0,10);
    const key = executionCycle(cycles, campaign.id, day)?.id ?? 'outside';
    execution.set(key, (execution.get(key) ?? 0) + 1);
  }
  const inStage = (stage: Stage, cycleId?: string) => posts.filter((p) => stageOf(p) === stage && (!cycleId || p.cycle_id === cycleId));
  // Continuar de onde parou: a semana com post para aprovar; depois a com aprovado sem data; depois a atual.
  const resume = cycles.find((cy) => inStage('review', cy.id).length) ?? cycles.find((cy) => inStage('approved', cy.id).length)
    ?? cycles.find((cy) => cy.start_date <= today && today <= cy.end_date) ?? cycles.find((cy) => cy.start_date > today);
  const production = (cycleId?: string | null) => `/producao?campaign=${campaign.id}${cycleId ? `&cycle=${cycleId}` : ''}`;
  const hrefOf = (p: Post) => (p.status === 'scheduled' || p.status === 'published' ? `/agenda?campaign=${campaign.id}` : production(p.cycle_id));

  // Falha ao salvar aparece na tela e preserva o que a pessoa estava editando.
  async function patch(p: Partial<Campaign>, msg: string): Promise<boolean> {
    try { setCampaign(await campaignApi.update(campaign!.id, p)); toast.success(msg); return true; }
    catch (e) { toast.error(`Não foi possível salvar: ${(e as Error).message.slice(0, 140)}`); return false; }
  }

  const cadence = cadenceDraft ?? campaign.cadence ?? {};

  async function saveName() {
    if (!nameDraft?.trim()) return;
    if (await patch({ name: nameDraft.trim() }, 'Nome atualizado.')) setNameDraft(null);
  }

  const matrix = campaign.strategy?.matrix ?? [];
  const focusLine = focusDraft ?? matrix.map((b) => b.focus ?? '');
  async function saveFocus() {
    if (await patch({ strategy: { ...campaign!.strategy!, matrix: matrix.map((b, i) => ({ ...b, focus: focusLine[i].trim() || undefined })) } }, 'Objetivos atualizados. Valem para as próximas propostas da Hive.')) setFocusDraft(null);
  }

  async function saveCadence() {
    if (await patch({ cadence }, 'Cadência atualizada — vale para os próximos planejamentos.')) setCadenceDraft(null);
  }

  async function remove() {
    if (!confirm(`Excluir a campanha "${campaign!.name}"? Ciclos e pauta são apagados. Conteúdos e peças já produzidos ficam em "Sem campanha".`)) return;
    try { await campaignApi.remove(campaign!.id); } catch (e) { toast.error(`Não foi possível excluir: ${(e as Error).message.slice(0, 140)}`); return; }
    toast.success('Campanha excluída.');
    navigate('/campanhas');
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-4 lg:p-8">
      <Link to="/campanhas" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Campanhas</Link>

      <div className="space-y-4">
        <div className="min-w-0">
          {nameDraft !== null ? (
            <div className="flex items-center gap-2">
              <Input aria-label="Nome da campanha" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} className="w-72 max-w-full" onKeyDown={(e) => e.key === 'Enter' && saveName()} autoFocus />
              <Button size="sm" variant="accent" onClick={saveName}>Salvar</Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: campaign.color ?? '#94A3B8' }} />
              <h1 className="font-display text-3xl font-bold" data-testid="campaign-name">{campaign.name}</h1>
              <Button size="icon" variant="ghost" aria-label="Renomear" onClick={() => setNameDraft(campaign.name)}><Pencil className="h-4 w-4" /></Button>
            </div>
          )}
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <Badge variant={campaign.status === 'active' ? 'accent' : 'secondary'} data-testid="campaign-status">{CAMPAIGN_STATUS_LABELS[campaign.status]}</Badge>
            <span>
              {CAMPAIGN_TYPE_LABELS[campaign.type]}
              {campaign.start_date && campaign.end_date ? ` · ${formatDay(campaign.start_date)} – ${formatDay(campaign.end_date)}` : ''}
              {wk?.state === 'running' ? ` · Semana ${wk.current} de ${wk.total}` : ''}
            </span>
          </p>
          <p className="mt-2 font-medium" data-testid="campaign-summary">{summary(posts) || 'Esta campanha ainda não tem posts.'}</p>
        </div>
        {campaign.status === 'active' && (
          <Button variant="accent" size="lg" onClick={() => navigate(production(resume?.id))} data-testid="campaign-resume">
            {posts.length ? 'Continuar de onde parei' : 'Criar os posts desta semana'} <ArrowRight className="h-4 w-4" />
          </Button>
        )}
        {campaign.status === 'paused' && (
          <Button variant="accent" size="lg" onClick={() => patch({ status: 'active' }, 'Campanha retomada.')}><Play className="h-4 w-4" /> Retomar</Button>
        )}
      </div>

      <CycleReview key={campaign.id} campaign={campaign} today={today} last={cycles[cycles.length - 1]} reload={load}/>
      {canReviewPerformance(campaign) && <CampaignPerformance key={campaign.id+':'+campaign.updated_at} campaign={campaign} cycles={cycles} accounts={campaignAccounts} today={today}/>}
      {(!canReviewPerformance(campaign)||!cycles.some(c=>c.campaign_id===campaign.id&&c.start_date<=today))&&<CampaignObjectiveEvidence key={campaign.id+':objective:'+campaign.updated_at} campaign={campaign} accounts={campaignAccounts} today={today}/>}  
      {STAGES.map((stage) => {
        const list = inStage(stage.key);
        if (!list.length) return null;
        const more = stage.key === 'scheduled' || stage.key === 'published' ? `/agenda?campaign=${campaign.id}` : production(resume?.id);
        return (
          <section key={stage.key} className="space-y-3" data-testid={`campaign-posts-${stage.key}`}>
            <h2 className="font-display text-lg font-semibold">{stage.title} <span className="font-normal text-muted-foreground">· {list.length}</span></h2>
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {list.slice(0, SHOWN).map((p) => {
                const cover = covers[p.id] ?? p.rendered_slides?.slide1;
                return (
                  <li key={p.id}>
                    <Link to={hrefOf(p)} className="group block space-y-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" data-testid="campaign-post">
                      <div className="aspect-[4/5] overflow-hidden rounded-xl border bg-secondary/40">
                        {cover ? <img src={cover} alt="" loading="lazy" className="h-full w-full object-cover transition-opacity group-hover:opacity-90" />
                          : <div className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center text-xs text-muted-foreground"><ImageIcon className="h-6 w-6" aria-hidden />Imagem ainda não pronta</div>}
                      </div>
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {p.platform === 'linkedin' ? <Linkedin className="h-3.5 w-3.5 text-[#0A66C2]" aria-hidden /> : <Instagram className="h-3.5 w-3.5 text-[#E1306C]" aria-hidden />}
                        {p.platform === 'linkedin' ? 'LinkedIn' : 'Instagram'} · {FORMAT_LABELS[p.format ?? 'image']}
                      </p>
                      <p className="line-clamp-2 text-sm font-medium group-hover:underline">{(p.carousel_text?.quote as string | undefined) || p.title || 'Post sem título'}</p>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {list.length > SHOWN && <Link to={more} className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-2">Ver os {list.length} <ArrowRight className="h-3.5 w-3.5" /></Link>}
          </section>
        );
      })}

      <section className="space-y-3 rounded-2xl border bg-card p-5">
        <h2 className="font-display text-lg font-semibold">{campaign.metadata?.cv === 1 ? 'Ciclos' : 'Semanas'}</h2>
        {!!execution.get('outside') && <p>Entregas fora dos ciclos planejados · {execution.get('outside')}</p>}
        <ul className="divide-y" data-testid="cycles-list">
          {cycles.map((cy) => {
            const current = cy.start_date <= today && today <= cy.end_date;
            const mine = posts.filter((p) => p.cycle_id === cy.id);
            return (
              <li key={cy.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5" data-testid="cycle-row">
                <div>
                  <p className="text-sm font-medium">
                    {campaign.metadata?.cv === 1 ? 'Ciclo' : 'Semana'} {String(cy.idx).padStart(2, '0')} · {formatRange(cy.start_date, cy.end_date)}
                    {current && <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-accent">atual</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">{campaign.metadata?.cv === 1 ? 'Origem · ' : ''}{summary(mine) || 'Sem posts ainda'}</p>
                  {campaign.metadata?.cv === 1 && <p className="text-xs">Entregas por conta, agendadas ou publicadas neste período · {execution.get(cy.id) ?? 0}</p>}
                </div>
                {/* Semana passada só abre se ficou post para aprovar ou programar. */}
                {campaign.status === 'active' && cy.status !== 'done' && (cy.end_date >= today || mine.some((p) => ['review', 'approved'].includes(stageOf(p) ?? ''))) && (
                  <Button size="sm" variant="ghost" onClick={() => navigate(production(cy.id))}>Abrir <ArrowRight className="h-3.5 w-3.5" /></Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {matrix.length > 0 && (
        <section className="space-y-3 rounded-2xl border bg-card p-5" data-testid="campaign-weekly-line">
          <h2 className="font-display text-lg font-semibold">O objetivo de cada semana</h2>
          <WeeklyLine blocks={matrix.map((b, i) => ({ weeks: b.weeks, focus: focusLine[i] }))}
            onChange={(i, text) => setFocusDraft(focusLine.map((f, j) => (j === i ? text : f)))} />
          {focusDraft && <Button size="sm" variant="accent" onClick={saveFocus}>Salvar objetivos</Button>}
        </section>
      )}

      <details className="border-t pt-4" data-testid="campaign-settings">
        <summary className="cursor-pointer rounded-md py-2 font-display text-lg font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Estratégia e configurações</summary>
        <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-6">
            {campaign.strategy && (
              <section className="space-y-4 rounded-2xl border bg-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold">Estratégia</h2>
                  <Button variant="ghost" size="sm" onClick={() => setShowMatrix((v) => !v)}>{showMatrix ? 'Ocultar' : 'Ver estratégia'}</Button>
                </div>
                <MixBars mix={campaign.strategy.mix} compact />
                <p className="text-sm leading-relaxed text-muted-foreground">{campaign.strategy.rationale}</p>
                {showMatrix && campaign.strategy.matrix?.length > 0 && <StrategyMatrix matrix={campaign.strategy.matrix} />}
              </section>
            )}
            <AcjCampaignPanel campaign={campaign} />
          </div>

          <div className="space-y-6">
            <section className="space-y-2 rounded-2xl border bg-card p-5" data-testid="campaign-profile">
              <ProfilePicker disabled={campaign.metadata?.cv === 1} value={campaign.profile_id} needsReview={campaign.profile_needs_review}
                onChange={(id) => void patch({ profile_id: id, profile_needs_review: false }, 'Perfil de comunicação atualizado — vale para as próximas criações.')} />
            </section>
            {campaign.moment && (
              <section className="space-y-2 rounded-2xl border bg-card p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Momento</p>
                <p className="font-display text-lg font-semibold text-accent">{campaign.moment.label}</p>
                <p className="text-sm leading-relaxed text-muted-foreground">{campaign.moment.summary}</p>
              </section>
            )}
            <section className="space-y-2 rounded-2xl border bg-card p-5">
              <label htmlFor="campaign-networks" className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">Redes dos próximos posts</label>
              <select disabled={campaign.metadata?.cv === 1} id="campaign-networks" className={selectClass} value={networkChoice(campaign.metadata?.networks)}
                onChange={(e) => void patch({ metadata: { ...campaign.metadata, networks: NETWORK_CHOICES.find((c) => c.key === e.target.value)?.networks ?? [] } }, 'Redes atualizadas. Valem para as próximas propostas da Hive.')}>
                {NETWORK_CHOICES.map((c) => <option key={c.key} value={c.key}>{c.title}</option>)}
              </select>
            </section>
            <section className="space-y-3 rounded-2xl border bg-card p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Contas e cadência</p>
              {campaignAccounts.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma conta nesta campanha.</p>}
              {campaignAccounts.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-sm">
                    {a.platform === 'linkedin' ? <Linkedin className="h-4 w-4 text-[#0A66C2]" /> : <Instagram className="h-4 w-4 text-[#E1306C]" />}
                    {a.label}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <input type="number" min={0} max={21} aria-label={`Peças por semana ${a.label}`} value={cadence[a.id] ?? 0}
                      onChange={(e) => setCadenceDraft({ ...cadence, [a.id]: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-12 rounded-md border border-input bg-background px-1.5 py-0.5 text-right text-sm text-foreground" />
                    /semana
                  </span>
                </div>
              ))}
              {campaignAccounts.length > 0 && <Button size="sm" variant="outline" onClick={saveCadence}>Salvar cadência</Button>}
            </section>
            <section className="space-y-3 rounded-2xl border bg-card p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Situação da campanha</p>
              <div className="flex flex-wrap gap-2">
                {campaign.status === 'active' && <Button variant="outline" onClick={() => patch({ status: 'paused' }, 'Campanha pausada.')}><Pause className="h-4 w-4" /> Pausar</Button>}

                <Button variant="ghost" onClick={remove}><Trash2 className="h-4 w-4" /> Excluir campanha</Button>
              </div>
            </section>
          </div>
        </div>
      </details>
    </div>
  );
}
