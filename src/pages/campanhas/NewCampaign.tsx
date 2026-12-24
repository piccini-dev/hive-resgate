// Nova campanha: a pessoa conta o que quer → a Hive devolve UMA proposta (leitura que
// responde ao pedido + objetivo de cada semana) → ela ajusta e ativa.
// Equilíbrio entre funções, jornada ACJ e contas são trabalho interno da Hive: seguem
// sendo calculados e salvos, mas não são decisão desta tela (pedido do Marcos, 02/12).
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2, Megaphone, Rocket, Check, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { WizardShell, ChoiceCard } from '@/components/campaign/WizardShell';
import { HiveNote } from '@/components/campaign/HiveNote';
import { WeeklyLine } from '@/components/campaign/WeeklyLine';
import { ProfilePicker } from '@/components/identity/ProfilePicker';
import { identityApi } from '@/lib/identityApi';
import { acjPlanApi } from '@/lib/acj/api';
import { edge } from '@/lib/edge';
import { accountApi, campaignApi } from '@/lib/campaignApi';
import { productApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { normalizeMix, phasesToMatrix, weeklyFocus } from '@/lib/campaign/strategy';
import { activateCampaign, defaultCadence, defaultCampaignName, type DraftStrategy } from '@/lib/campaign/activate';
import { buildCycleRanges, formatDay, mondayOf } from '@/lib/campaign/dates';
import { chooseChannel } from '@/lib/campaign/living';
import { NETWORK_CHOICES, type NetworkChoice } from '@/lib/campaign/labels';
import type { BeeProduct, Campaign, CampaignCycle, CampaignMoment, CampaignType, SocialAccount } from '@/types';
import { useBack } from '@/lib/navigation';

type Step = 'tipo' | 'proposta' | 'ativa';
const STEPS: Step[] = ['tipo', 'proposta', 'ativa'];
const DURATIONS = [1, 2, 4];
const weeksLabel = (n: number) => (n === 1 ? '1 semana' : `${n} semanas`);

export function NewCampaign() {
  const exitBack = useBack('/campanhas');       // 1º passo sem origem: Campanhas
  const navigate = useNavigate();
  const { currentUser, settings } = useAuthStore();
  const [step, setStep] = useState<Step>('tipo');
  const [busy, setBusy] = useState<string | null>(null);

  const [type, setType] = useState<CampaignType>('organica');
  const [intent, setIntent] = useState('');
  const [network, setNetwork] = useState<NetworkChoice>('auto');
  const [products, setProducts] = useState<BeeProduct[]>([]);
  const [productId, setProductId] = useState<string>('');
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [existingCount, setExistingCount] = useState(0);

  const [moment, setMoment] = useState<CampaignMoment | null>(null);
  const [strategy, setStrategy] = useState<DraftStrategy | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [note, setNote] = useState('');

  const [weeks, setWeeks] = useState<number>(2);              // -1 = outro período
  const [customWeeks, setCustomWeeks] = useState('');
  const [focus, setFocus] = useState<string[] | null>(null);  // objetivos editados à mão para a duração atual
  const [name, setName] = useState('');
  const [result, setResult] = useState<{ campaign: Campaign; cycles: CampaignCycle[] } | null>(null);
  // Perfil de comunicação da campanha (default = padrão da marca, visível e alterável).
  const [profileId, setProfileId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('profile'));

  useEffect(() => {
    accountApi.list().then((a) => setAccounts(a.filter((x) => x.status === 'connected'))).catch(() => setAccounts([]));
    campaignApi.list().then((c) => setExistingCount(c.length)).catch(() => {});
    void identityApi.profiles().then(rows => {
      const active = rows.filter(p => p.status === 'active');
      const preferred = active.find(p => p.is_default) ?? (active.length === 1 ? active[0] : null);
      if (preferred) setProfileId(id => id ?? preferred.id);
    }).catch(() => undefined);
    productApi.list().then(setProducts).catch(() => setProducts([]));
  }, []);

  const product = products.find((p) => p.id === productId);
  // Rede sem conta conectada: avisa já no primeiro passo, não depois de a proposta ficar pronta.
  const channel = chooseChannel(network, intent, accounts);
  const noAccount = channel && !accounts.some(a => a.platform === channel) ? channel : undefined;
  const stepNo = STEPS.indexOf(step) + 1;
  const w = weeks === -1 ? Number(customWeeks) : weeks;
  const validWeeks = Number.isInteger(w) && w >= 1 && w <= 52;
  const pickWeeks = (n: number) => { setWeeks(n); setFocus(null); };

  // Leitura + estratégia numa só proposta. `change` é o que a pessoa pediu para mudar.
  async function propose(change?: string) {
    setBusy('proposta');
    try {
      const base = { type, channel, intent: intent.trim() || undefined, user_note: change || undefined, profile_id: profileId ?? undefined };
      const m = await edge.campaignMoment(base);
      const s = await edge.campaignStrategy({ ...base, mode: 'recommend', moment: { label: m.moment.label, summary: m.moment.summary }, product_id: productId || undefined });
      setMoment({ ...m.moment, confirmed: true, adjust_note: change || null });
      setStrategy(s.strategy as DraftStrategy);
      pickWeeks(DURATIONS.includes(s.strategy.recommended_weeks) ? s.strategy.recommended_weeks : 2);
      if (!name) setName(defaultCampaignName(type, currentUser?.name, product?.name));
      setAdjusting(false); setNote('');
      setStep('proposta');
    } catch (e) {
      toast.error(`A Hive não conseguiu montar a proposta: ${(e as Error).message.slice(0, 140)}`);
    } finally { setBusy(null); }
  }

  async function activate() {
    if (!strategy || !moment) return;
    if (!validWeeks) { toast.error('Informe um período entre 1 e 52 semanas.'); return; }
    if (accounts.length === 0) { toast.error('Conecte ao menos uma conta antes de ativar (Configurações › Contas).'); return; }
    if (!channel) { toast.error('Escolha uma rede conectada.'); return; }
    const networks = [channel];
    const missing = networks.find((n) => !accounts.some((a) => a.platform === n));
    if (missing) { toast.error(`Conecte uma conta do ${missing === 'linkedin' ? 'LinkedIn' : 'Instagram'} em Configurações › Contas, ou volte e escolha outra rede.`); return; }
    // Rede escolhida: só as contas dela entram na campanha (volume e agenda seguem a escolha).
    const chosen = networks.length ? accounts.filter((a) => networks.some((n) => n === a.platform)) : accounts;
    setBusy('ativar');
    try {
      const mix = normalizeMix(strategy.mix);
      const r = await activateCampaign({
        type, name: name || defaultCampaignName(type, currentUser?.name, product?.name), intent, moment, strategy: { ...strategy, mix }, weeks: w,
        productId: productId || null, accounts: chosen, cadence: defaultCadence(chosen, settings?.distribution_prefs), existingCount, profileId, networks,
        focus: focus ?? undefined,
      });
      // Jornada ACJ: salva como recomendação antes de liberar o 1º ciclo (o planejamento já a encontra).
      // A aprovação continua sendo uma decisão separada, no detalhe da campanha; se falhar aqui, é gerada lá.
      await edge.acjCampaignPlan({
        adoption: 'native',
        draft: { profile_id: r.campaign.profile_id, name: r.campaign.name, type, intent: intent.trim() || undefined, moment: { label: moment.label, summary: moment.summary },
          strategy: { mix, rationale: strategy.rationale, phases: strategy.phases }, weeks: w, product_id: productId || null },
      }).then((p) => acjPlanApi.create(r.campaign.id, p.plan)).catch(() => {});
      setResult(r);
      setStep('ativa');
    } catch (e) {
      toast.error(`Falha ao ativar: ${(e as Error).message.slice(0, 160)}`);
    } finally { setBusy(null); }
  }

  const range = useMemo(() => {
    const r = buildCycleRanges(mondayOf(new Date()), validWeeks ? w : 1);
    return r.length ? `${formatDay(r[0].start_date)} a ${formatDay(r[r.length - 1].end_date)}` : '';
  }, [w, validWeeks]);

  // ============================== TELAS ==============================
  if (step === 'tipo') {
    return (
      <WizardShell step={stepNo} total={STEPS.length} eyebrow="Nova campanha" title="Que tipo de campanha você quer criar?"
        onBack={exitBack.go}
        footer={(
          <Button variant="accent" size="lg" onClick={() => propose()} disabled={busy === 'proposta' || !!noAccount || (type === 'vendas' && !productId && products.length > 0)}>
            {busy === 'proposta' ? <><Loader2 className="h-4 w-4 animate-spin" /> A Hive está montando a proposta…</> : 'Continuar →'}
          </Button>
        )}>
        <div className="grid gap-3 sm:grid-cols-2">
          <ChoiceCard testId="type-organica" selected={type === 'organica'} onClick={() => setType('organica')} icon={<Megaphone className="h-5 w-5" />}
            title="Campanha Orgânica" description="Construir presença, posicionamento e autoridade ao longo do tempo." />
          <ChoiceCard testId="type-vendas" selected={type === 'vendas'} onClick={() => setType('vendas')} icon={<Rocket className="h-5 w-5" />}
            title="Campanha de Vendas / Lançamento" description="Preparar e converter a chegada de um produto ou oferta." />
        </div>
        {type === 'vendas' && (
          <div className="space-y-2">
            <Label htmlFor="product">Qual produto?</Label>
            <select id="product" value={productId} onChange={(e) => setProductId(e.target.value)}
              className="w-full rounded-md border border-input bg-background p-2 text-sm">
              <option value="">{products.length ? 'Escolha o produto…' : 'Nenhum produto cadastrado'}</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}
        <ProfilePicker value={profileId} onChange={setProfileId} label="Por qual perfil esta campanha fala?" />
        <div className="space-y-2">
          <Label htmlFor="intent">Conte para a Hive o que você pretende fazer.</Label>
          <Textarea id="intent" rows={4} value={intent} onChange={(e) => setIntent(e.target.value)}
            placeholder="Ex.: quero ser mais reconhecido como referência em liderança sistêmica e chegar a novos líderes." />
        </div>
        <div className="space-y-2" role="group" aria-labelledby="networks-label">
          <p id="networks-label" className="text-sm font-medium leading-none">Em qual rede você quer publicar?</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {NETWORK_CHOICES.filter(c => c.key !== 'both').map((c) => <ChoiceCard key={c.key} testId={`network-${c.key}`} selected={network === c.key} onClick={() => setNetwork(c.key)} title={c.title}
              description={c.key === 'auto' ? 'A Hive sugere uma única rede para a campanha.' : undefined} />)}
          </div>
          {noAccount && (
            <p className="text-sm text-amber-700" role="status" data-testid="network-missing">
              Você ainda não conectou uma conta do {noAccount === 'linkedin' ? 'LinkedIn' : 'Instagram'}. <Link to="/configuracoes" className="underline">Conecte em Configurações › Contas</Link> ou escolha outra opção.
            </p>
          )}
        </div>
      </WizardShell>
    );
  }

  if (step === 'proposta' && moment && strategy) {
    const labels = phasesToMatrix(strategy.phases, validWeeks ? w : 1).map((b) => b.weeks);
    const line = focus ?? weeklyFocus(strategy, validWeeks ? w : 1);
    const rec = strategy.recommended_weeks;
    return (
      <WizardShell step={stepNo} total={STEPS.length} eyebrow="Proposta da Hive" onBack={() => setStep('tipo')}
        title="Esta é a proposta para a sua campanha."
        subtitle="Ajuste o que quiser. O objetivo de cada semana pode ser mudado depois, na página da campanha."
        footer={(
          <>
            <Button variant="accent" size="lg" onClick={activate} disabled={!!busy || accounts.length === 0 || !validWeeks}>
              {busy === 'ativar' ? <><Loader2 className="h-4 w-4 animate-spin" /> Ativando…</> : 'Ativar campanha →'}
            </Button>
            {!adjusting && <Button variant="ghost" onClick={() => setAdjusting(true)}>Pedir outra proposta</Button>}
          </>
        )}>
        <section className="rounded-2xl border bg-card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Leitura da Hive · <span data-testid="moment-label">{moment.label}</span></p>
          <p className="mt-2 leading-relaxed" data-testid="moment-summary">{moment.summary}</p>
          {moment.signals && moment.signals.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              {moment.signals.map((s) => <li key={s} className="flex gap-2"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />{s}</li>)}
            </ul>
          )}
        </section>

        {adjusting && (
          <div className="space-y-3 rounded-xl border p-4" data-testid="adjust-panel">
            <Label htmlFor="note">O que a Hive deve mudar?</Label>
            <Textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="Ex.: o foco é só o Instagram; quero começar por narrativas visuais e deixar autoridade para depois." />
            <div className="flex gap-2">
              <Button variant="accent" onClick={() => propose(note.trim())} disabled={!note.trim() || busy === 'proposta'}>
                {busy === 'proposta' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Refazer proposta
              </Button>
              <Button variant="ghost" onClick={() => setAdjusting(false)}>Cancelar</Button>
            </div>
          </div>
        )}

        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold">Planejamento inicial</h2>
          <p>Canal da campanha · {channel === 'linkedin' ? 'LinkedIn' : channel === 'instagram' ? 'Instagram' : 'Selecione uma rede'}</p>
          <p className="text-sm text-muted-foreground">Escolha quantas semanas planejar agora. A campanha continuará aberta até você encerrá-la.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {DURATIONS.map((n) => (
              <ChoiceCard key={n} testId={`weeks-${n}`} selected={weeks === n} onClick={() => pickWeeks(n)}
                title={weeksLabel(n)} badge={n === rec ? 'Recomendado' : undefined} />
            ))}
            <ChoiceCard testId="weeks-custom" selected={weeks === -1} onClick={() => pickWeeks(-1)} title="Outro período" />
          </div>
          {weeks === -1 && (
            <div className="flex items-center gap-2">
              <Input aria-label="Semanas" type="number" min={1} max={52} className="w-24" value={customWeeks} onChange={(e) => { setCustomWeeks(e.target.value); setFocus(null); }} />
              <span className="text-sm text-muted-foreground">semanas</span>
            </div>
          )}
          {validWeeks && <p className="text-sm text-muted-foreground" data-testid="campaign-range">{range} · {weeksLabel(w)}</p>}
        </section>

        {validWeeks && (
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold">O objetivo de cada semana</h2>
            <WeeklyLine blocks={labels.map((weeks, i) => ({ weeks, focus: line[i] ?? '' }))}
              onChange={(i, text) => setFocus(line.map((f, j) => (j === i ? text : f)))} />
          </section>
        )}

        <div className="space-y-1">
          <Label htmlFor="cname">Nome da campanha</Label>
          <Input id="cname" value={name} onChange={(e) => setName(e.target.value)} className="max-w-sm" />
        </div>
        {accounts.length === 0 && (
          <p className="text-sm text-amber-600">Nenhuma conta conectada. <Link to="/configuracoes" className="underline">Conecte em Configurações › Contas</Link> para ativar.</p>
        )}
      </WizardShell>
    );
  }

  if (step === 'ativa' && result) {
    const first = result.cycles[0];
    return (
      <WizardShell eyebrow={result.campaign.name} title="Sua campanha começou."
        subtitle="A campanha vai utilizar conteúdos mãe validados do acervo e propor recortes para seus objetivos."
        footer={(
          <>
            <Button variant="accent" size="lg" onClick={() => navigate(`/producao?campaign=${result.campaign.id}&cycle=${first?.id ?? ''}`)}>
              Revisar primeiro ciclo →
            </Button>
            <Button variant="ghost" onClick={() => navigate('/')}>Fazer depois</Button>
          </>
        )}>
        <HiveNote title="Próximo passo">
          O primeiro ciclo de conteúdos já pode ser planejado. Leva cerca de 3 minutos.
        </HiveNote>
        <p className="text-sm text-muted-foreground">
          Mudou de ideia? <Link to={`/campanhas/${result.campaign.id}`} className="underline">Editar, pausar ou encerrar esta campanha</Link>.
        </p>
      </WizardShell>
    );
  }

  return null;
}
