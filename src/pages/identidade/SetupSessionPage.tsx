// Sessão de "Minha identidade" (Guia §4, telas 2–10): O que mudou → Conversa guiada →
// Materiais → O que a Hive entendeu → Perfis → Editorias → Calibração → Ativar → Pronto.
// Tudo fica salvo na sessão (retomável). A configuração ativa só muda ao ATIVAR.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { calibrationBrief, dimensions, progress } from '@/lib/identity/calibration';
import { acjName } from '@/lib/acj/library';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, HelpCircle, Link2, Loader2, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { BLOCK_LABELS, BlockCard } from '@/components/identity/BlockCard';
import { blocksFor, identityApi, type IdentityState } from '@/lib/identityApi';
import { affectedProfiles, draftOf } from '@/lib/identity/draft';
import { setupSteps, resumedStep, calibrationProfiles, existingEditorialProposal, consolidateProfile, setupRevision, currentCalibration, selectedEditorials } from '@/lib/identity/setup-flow';
import { editorialProposal } from '../../../supabase/functions/_shared/setup-contract';
import { campaignApi } from '@/lib/campaignApi';
import { edge } from '@/lib/edge';
import { MODE_LABELS, STEP_LABELS } from './IdentityHome';
import type { BlockProposal, Calibration, Campaign, SetupBlock, SetupQuestion, SetupSession, SetupSource, SetupStep, SetupTarget, ProposalItem } from '@/types';

const TARGETS: Array<{ id: SetupTarget; label: string; hint: string }> = [
  { id: 'publico', label: 'Público', hint: 'Quem você quer alcançar e em que situação.' },
  { id: 'frente', label: 'Frente de atuação', hint: 'Linhas de trabalho e o que muda entre elas.' },
  { id: 'posicionamento', label: 'Posicionamento', hint: 'Como quer ser percebido e o que te diferencia.' },
  { id: 'oferta', label: 'Oferta', hint: 'Produtos e quando aparecem no conteúdo.' },
  { id: 'voz_visual', label: 'Voz e expressão', hint: 'Jeito de escrever, lugar de fala, expressão.' },
  { id: 'identidade', label: 'Identidade da marca', hint: 'O núcleo: natureza da contribuição e quem fala. Afeta todos os perfis.' },
];
const RECAL_TARGETS: SetupTarget[] = ['publico', 'posicionamento', 'voz_visual', 'oferta'];

export function SetupSessionPage() {
  const { id } = useParams<{ id: string }>();
  const [s, setS] = useState<SetupSession | null | undefined>(undefined);
  const [st, setSt] = useState<IdentityState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Gravações em FILA, sempre sobre o estado mais recente (aceitar um bloco e pedir o próximo
  // em seguida não pode sobrescrever o aceite com um estado antigo).
  const sRef = useRef<SetupSession | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const reload = useCallback(async () => {
    if (!id) return;
    const sess = await identityApi.session(id);
    sRef.current = sess; setS(sess);
    if (sess) setSt(await identityApi.state(sess.brand_id));
  }, [id]);
  useEffect(() => { reload().catch(() => setS(null)); }, [reload]);

  const update = useCallback((fn: (cur: SetupSession) => Partial<SetupSession>): Promise<SetupSession | null> => {
    const run = queue.current.catch(() => {}).then(async () => {
      const cur = sRef.current;
      if (!cur) return null;
      const n = await identityApi.saveSession(cur.id, fn(cur));
      sRef.current = n; setS(n);
      return n;
    });
    queue.current = run;
    return run;
  }, []);
  const save = useCallback((patch: Partial<SetupSession>) => update(() => patch), [update]);
  const draft = useMemo(() => (s && st ? draftOf(st, s) : null), [s, st]);

  if (s === undefined || (s && !st)) return <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-accent" /></div>;
  if (!s || !st || !draft) return <div className="p-8"><Link to="/identidade" className="text-sm text-accent">← Minha identidade</Link><p className="mt-4">Sessão não encontrada.</p></div>;

  const steps = setupSteps(s);
  const step: SetupStep = resumedStep(s);
  const idx = steps.indexOf(step);
  const go = (to: SetupStep) => save({ step: to, ...(to === 'calibration' ? { status: 'calibrating' as const } : {}) }).catch((e) => toast.error((e as Error).message));
  const next = () => go(steps[Math.min(idx + 1, steps.length - 1)]);
  const targetNames = s.target_profile_ids.map((pid) => st.profiles.find((p) => p.id === pid)?.name).filter(Boolean).join(', ');

  // ---------- operações de bloco (mesmo estado para conversa e edição direta) ----------
  const log = (cur: SetupSession, block: SetupBlock, action: string, note?: string) => [...(cur.reviews ?? []), { block, action, at: new Date().toISOString(), ...(note ? { note } : {}) }];
  const setBlock = (block: SetupBlock, fn: (p: BlockProposal | undefined) => BlockProposal, action: string, note?: string, extra: Partial<SetupSession> = {}) =>
    update((cur) => ({ proposals: { ...cur.proposals, [block]: fn(cur.proposals[block]) }, reviews: log(cur, block, action, note), ...extra }));
  const normalize = (block: SetupBlock, p: BlockProposal): BlockProposal => {
    if (block !== 'editorials') return p;
    const fronts = new Set(calibrationProfiles(s, draft).map((p) => p.front_id));
    return { ...p, contract_version: 2, items: editorialProposal(p.items ?? [], st.editorials, fronts.size === 1 ? String([...fronts][0]) : undefined) as ProposalItem[] };
  };
  const blockOps = (block: SetupBlock) => ({
    onGenerate: async () => {
      setBusy(block);
      try { const p = await identityApi.propose(s.id, block); await setBlock(block, () => normalize(block, p), 'propose', undefined, { status: 'ready_for_review' }); } catch (e) { toast.error((e as Error).message.slice(0, 200)); } finally { setBusy(null); }
    },
    onChange: (p: BlockProposal, note: string) => setBlock(block, () => normalize(block, p), 'edit', note).catch((e) => toast.error((e as Error).message)),
    onAccept: () => {
      if (block === 'editorials') {
        const chosen = (s.proposals.editorials?.items ?? []).filter((e) => e.selected !== false && e.action !== 'archive');
        if (!chosen.length || chosen.some((e) => !String(e.name ?? '').trim() || (!e.objetivo && !e.description))) {
          toast.error('Selecione ao menos uma editoria e confira seu nome e propósito.'); return;
        }
      }
      return setBlock(block, (p) => ({ ...p!, status: 'accepted' }), 'accept');
    },
    onAdjust: async (text: string) => {
      setBusy(block);
      try {
        await setBlock(block, (p) => ({ ...p!, adjust_request: text }), 'adjust', text);
        const p = await identityApi.propose(s.id, block);
        await setBlock(block, () => normalize(block, p), 'propose');
      } catch (e) { toast.error((e as Error).message.slice(0, 200)); } finally { setBusy(null); }
    },
    onSkip: () => setBlock(block, () => ({ status: 'skipped' }), 'skip'),
  });
  const settled = (b: SetupBlock) => ['accepted', 'skipped'].includes(s.proposals[b]?.status ?? '');

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 lg:p-8" data-testid="setup-session" data-step={step}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to={`/identidade?marca=${s.brand_id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="save-exit"><ArrowLeft className="h-4 w-4" /> Salvar e sair</Link>
        <p className="text-xs text-muted-foreground">Tudo fica salvo — você pode sair e continuar depois.</p>
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{MODE_LABELS[s.mode]}{targetNames ? ' · Perfil original · ' + targetNames : ''}</p>
        <h1 className="font-display text-2xl font-bold">{STEP_LABELS[step]}</h1>
        {s.mode === 'recalibrate' && <p className="text-sm">Em revisão · {calibrationProfiles(s, draft).map(p => p.name).join(', ')}</p>}
      </div>
      <ol className="flex flex-wrap gap-1.5 text-xs" data-testid="setup-stepper">
        {steps.map((x, i) => (
          <li key={x}>
            <button type="button" disabled={i > idx || s.status === 'done'} onClick={() => go(x)}
              className={`rounded-full border px-2.5 py-1 ${x === step ? 'border-accent bg-accent/15 font-semibold' : i < idx ? 'bg-secondary' : 'opacity-50'}`}>
              {i + 1}. {STEP_LABELS[x]}
            </button>
          </li>
        ))}
      </ol>

      {step === 'targets' && <TargetsStep s={s} onSave={async (targets) => { await save({ targets, step: steps[idx + 1] }); }} />}
      {step === 'conversation' && <ConversationStep s={s} save={save} onNext={next} />}
      {step === 'materials' && <MaterialsStep s={s} save={save} onNext={next} />}
      {step === 'understanding' && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">A Hive propõe por bloco a partir do que já existe e do que você contou. Edite, aceite ou peça ajuste — nada é ativado ainda.</p>
          {blocksFor(s.mode, s.targets).filter((b) => b !== 'profiles').map((b) => (
            <BlockCard key={b} block={b} proposal={s.proposals[b]} draft={draft} busy={busy === b} {...blockOps(b)} />
          ))}
          <NextBar disabled={!blocksFor(s.mode, s.targets).filter((b) => b !== 'profiles').every(settled)} label="Continuar para os perfis" onNext={next}
            hint="Aceite (ou mantenha como está) cada bloco para continuar." />
        </div>
      )}
      {step === 'profiles' && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Cada perfil combina quem fala, a frente e os públicos prioritários e secundários. {s.mode === 'recalibrate' ? 'Só o perfil recalibrado muda; os outros continuam como estão.' : 'Canal não define frente: a mesma conta pode publicar peças de perfis diferentes.'}</p>
          <BlockCard block="profiles" proposal={s.proposals.profiles} draft={draft} busy={busy === 'profiles'} {...blockOps('profiles')} />
          {s.proposals.profiles && <InstitutionalProfile s={s} draft={draft} onConsolidate={(profile, emitter) => {
            try { void setBlock('profiles', () => consolidateProfile(s, draft, profile, emitter), 'consolidate').catch((e) => toast.error((e as Error).message)); }
            catch (e) { toast.error((e as Error).message); }
          }} />}
          <NextBar disabled={!settled('profiles')} label={steps.includes('editorials') ? 'Continuar para as editorias' : 'Continuar para a calibração'} onNext={next} hint="Aceite o bloco de perfis para continuar." />
        </div>
      )}
      {step === 'editorials' && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">Escolha os olhares que fazem sentido para este perfil. A Hive pode recomendar poucas editorias para começar, aproveitando as existentes ou criando adaptações. As editorias de outras frentes permanecem preservadas.</p>
          <ExistingPicker key={JSON.stringify(s.proposals.editorials)} proposal={s.proposals.editorials}
            options={existingEditorialProposal({ ...draft, editorials: st.editorials.map(e => ({ ...e })) }, s)}
            apply={p => setBlock('editorials', () => p, 'select-existing')} />
          <BlockCard block="editorials" proposal={s.proposals.editorials} draft={draft} busy={busy === 'editorials'} {...blockOps('editorials')} onSkip={undefined} />
          <NextBar disabled={s.proposals.editorials?.status !== 'accepted' || !(s.proposals.editorials.items ?? []).some((e) => e.selected !== false && e.action !== 'archive')} label="Continuar para a calibração" onNext={next} hint="Selecione e aceite ao menos uma editoria para este perfil." />
        </div>
      )}
      {step === 'calibration' && <CalibrationStep s={s} st={st} draft={draft} save={save} onNext={next} onBackToProfiles={() => go('profiles')} onBackToEditorials={() => go('editorials')} />}
      {step === 'activate' && <ActivateStep s={s} st={st} onDone={reload} />}
      {step === 'done' && <DoneStep s={s} />}
    </div>
  );
}

function ExistingPicker({ proposal, options, apply }: {
  proposal?: BlockProposal; options: BlockProposal; apply: (p: BlockProposal) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const available = (options.items ?? []).filter(e => e.is_active !== false && e.curation_status !== 'archived'
    && !proposal?.items?.some(i => i.ref === e.ref || i.source_ref === e.ref || i.slug && i.slug === e.slug));
  if (!proposal) return <Button variant="outline" onClick={() => void apply({ ...options, items: available })}>Selecionar entre as existentes</Button>;
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>Adicionar editorias existentes</Button>;
  return <section className="space-y-2 rounded-xl border p-3 text-sm">
    {!available.length && <p>Todas as editorias compatíveis já estão na proposta.</p>}
    {available.map(e => <label key={e.ref} className="block"><input type="checkbox" checked={ids.includes(e.ref)}
      onChange={ev => setIds(ev.target.checked ? [...ids, e.ref] : ids.filter(id => id !== e.ref))} /> {String(e.name)}</label>)}
    <Button disabled={!ids.length} onClick={() => void apply({ ...proposal, status: 'proposed',
      items: [...(proposal.items ?? []), ...available.filter(e => ids.includes(e.ref))] })}>Adicionar selecionadas</Button>
    <Button variant="ghost" onClick={() => { setIds([]); setOpen(false); }}>Cancelar</Button>
  </section>;
}

function InstitutionalProfile({ s, draft, onConsolidate }: { s: SetupSession; draft: ReturnType<typeof draftOf>; onConsolidate: (profile: string, emitter: string) => void }) {
  const profiles = calibrationProfiles(s, draft);
  const emitters = draft.emitters.filter((e) => e.kind === 'institutional');
  const [profile, setProfile] = useState(profiles[0]?.id ?? '');
  const [emitter, setEmitter] = useState(emitters[0]?.id ?? '');
  if (!profiles.length || !emitters.length) return null;
  const consolidated = s.proposals.profiles?.items?.some(i => i.consolidate_into || (i.narration_policy && i.why?.startsWith('Um perfil operacional')));
  if (consolidated) return <p role="status" className="rounded-xl border p-3 text-sm">
    {s.proposals.profiles?.status === 'accepted' ? 'Proposta aceita · aguardando ativação.' : 'Perfil único proposto. Confira a voz e aceite o bloco acima.'}
    {' '}Histórico preservado. {s.proposals.profiles?.items?.filter(i => i.consolidate_into).map(i => 'Arquivar se não houver vínculos · ' + i.name).join(' ')}
  </p>;
  return <section className="space-y-3 rounded-xl border p-4" data-testid="institutional-profile">
    <p className="text-sm font-semibold">Uma comunicação institucional, com exceções autorais por editoria</p>
    <p className="text-xs text-muted-foreground">O perfil escolhido mantém seu identificador. Rascunhos redundantes da mesma frente são propostos para arquivamento, preservando histórico e versões. A ativação confere seus vínculos.</p>
    <label className="block text-xs">Perfil a manter<select aria-label="Perfil a manter" value={profile} onChange={(e) => setProfile(e.target.value)} className="ml-2 rounded border bg-background p-2">{profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <label className="block text-xs">Voz principal<select aria-label="Voz institucional principal" value={emitter} onChange={(e) => setEmitter(e.target.value)} className="ml-2 rounded border bg-background p-2">{emitters.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
    <Button variant="outline" onClick={() => onConsolidate(profile, emitter)} data-testid="consolidate-profile">Propor perfil único desta frente</Button>
  </section>;
}

function NextBar({ disabled, label, onNext, hint }: { disabled: boolean; label: string; onNext: () => void; hint?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      {disabled && hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <Button variant="accent" disabled={disabled} onClick={onNext} data-testid="step-next">{label} <ArrowRight className="h-4 w-4" /></Button>
    </div>
  );
}

// ---------------- 2. O que mudou? ----------------
function TargetsStep({ s, onSave }: { s: SetupSession; onSave: (t: SetupTarget[]) => Promise<void> }) {
  const [sel, setSel] = useState<SetupTarget[]>(s.targets ?? []);
  const options = s.mode === 'recalibrate' ? TARGETS.filter((t) => RECAL_TARGETS.includes(t.id)) : TARGETS;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Escolha o que mudou (pode ser mais de um). O resto da configuração fica preservado.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((t) => {
          const on = sel.includes(t.id);
          return (
            <button key={t.id} type="button" aria-pressed={on} onClick={() => setSel(on ? sel.filter((x) => x !== t.id) : [...sel, t.id])} data-testid={`target-${t.id}`}
              className={`rounded-xl border p-3 text-left ${on ? 'border-accent bg-accent/10' : 'bg-card'}`}>
              <p className="flex items-center gap-2 font-semibold">{on && <Check className="h-4 w-4 text-accent" />}{t.label}</p>
              <p className="text-xs text-muted-foreground">{t.hint}</p>
            </button>
          );
        })}
      </div>
      <NextBar disabled={!sel.length} label="Continuar" onNext={() => void onSave(sel)} hint="Escolha ao menos um alvo." />
    </div>
  );
}

// ---------------- 3. Conversa guiada ----------------
function ConversationStep({ s, save, onNext }: { s: SetupSession; save: (p: Partial<SetupSession>) => Promise<SetupSession | null>; onNext: () => void }) {
  const [q, setQ] = useState<SetupQuestion | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(true);
  const [answer, setAnswer] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [editText, setEditText] = useState('');

  const ask = useCallback(async () => {
    setLoading(true);
    try { const r = await identityApi.nextQuestion(s.id); setQ(r.question); setDone(r.done || !r.question); } catch (e) { toast.error((e as Error).message.slice(0, 160)); setDone(true); } finally { setLoading(false); }
  }, [s.id]);
  useEffect(() => { void ask(); }, [ask]);

  async function reply(text: string) {
    if (!q) return;
    await save({ answers: [...(s.answers ?? []), { question_id: q.id, question: q.text, answer: text, at: new Date().toISOString(), classification: 'declared' }] });
    setAnswer(''); setQ(null);
    await ask();
  }

  return (
    <div className="space-y-4">
      {(s.answers ?? []).length > 0 && (
        <div className="space-y-2" data-testid="answers">
          {s.answers.map((a, i) => (
            <div key={a.question_id + i} className="rounded-xl border bg-card p-3 text-sm" data-testid="answer">
              <p className="text-xs text-muted-foreground">{a.question}</p>
              {editing === i ? (
                <div className="mt-1 space-y-2">
                  <Textarea aria-label="Editar resposta" rows={3} value={editText} onChange={(e) => setEditText(e.target.value)} />
                  <div className="flex gap-2">
                    <Button size="sm" variant="accent" onClick={async () => { const answers = [...s.answers]; answers[i] = { ...a, answer: editText.trim(), at: new Date().toISOString() }; await save({ answers }); setEditing(null); }}>Salvar</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
                  </div>
                </div>
              ) : (
                <p className="mt-1 whitespace-pre-line">{a.answer} <button type="button" className="ml-1 text-xs text-accent" onClick={() => { setEditing(i); setEditText(a.answer); }} aria-label="Editar resposta"><Pencil className="inline h-3 w-3" /> editar</button></p>
              )}
            </div>
          ))}
        </div>
      )}

      {loading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> A Hive está pensando na próxima pergunta…</p>
        : q ? (
          <div className="space-y-3 rounded-2xl border border-accent/40 bg-accent/5 p-4" data-testid="question">
            <p className="font-display text-lg font-semibold" data-testid="question-text">{q.text}</p>
            {q.why && <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {q.why}</p>}
            <Textarea aria-label="Sua resposta" rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Responda do seu jeito — pode ser curto." />
            <div className="flex flex-wrap gap-2">
              <Button variant="accent" disabled={!answer.trim()} onClick={() => void reply(answer.trim())} data-testid="answer-send">Responder</Button>
              <Button variant="ghost" onClick={() => void reply('(preferiu não responder agora)')} data-testid="answer-skip">Pular</Button>
            </div>
          </div>
        ) : done && (
          <p className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm" data-testid="conversation-done">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> A Hive já tem o suficiente para propor. O que faltar fica marcado como hipótese.
          </p>
        )}
      <NextBar disabled={!(s.answers ?? []).length && !done} label={done ? 'Continuar' : 'Já dá para propor'} onNext={onNext} hint="Responda ao menos uma pergunta." />
    </div>
  );
}

// ---------------- 4. Materiais ----------------
function MaterialsStep({ s, save, onNext }: { s: SetupSession; save: (p: Partial<SetupSession>) => Promise<SetupSession | null>; onNext: () => void }) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [content, setContent] = useState('');
  const [role, setRole] = useState<SetupSource['role']>('current_reference');
  async function add() {
    const src: SetupSource = { id: crypto.randomUUID(), kind: content.trim() ? 'text' : 'link', title: title.trim() || url.trim() || 'Material', url: url.trim() || undefined, content: content.trim() || undefined, role, at: new Date().toISOString() };
    await save({ sources: [...(s.sources ?? []), src] });
    setTitle(''); setUrl(''); setContent('');
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Opcional. Textos, links ou casos que representam bem o que você quer — e o que é só histórico. Sem material, a Hive não inventa: marca como hipótese.</p>
      {(s.sources ?? []).length > 0 && (
        <div className="space-y-2" data-testid="sources">
          {s.sources.map((m) => (
            <div key={m.id} className="flex items-start justify-between gap-2 rounded-xl border bg-card p-3 text-sm" data-testid="source">
              <div className="min-w-0">
                <p className="font-medium">{m.title} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] ${m.role === 'historical' ? 'bg-secondary' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'}`}>{m.role === 'historical' ? 'histórico' : 'referência atual'}</span></p>
                {m.url && <p className="truncate text-xs text-muted-foreground"><Link2 className="mr-1 inline h-3 w-3" />{m.url}</p>}
                {m.content && <p className="line-clamp-2 text-xs text-muted-foreground">{m.content}</p>}
              </div>
              <button type="button" aria-label="Remover material" className="text-muted-foreground hover:text-rose-600" onClick={() => save({ sources: s.sources.filter((x) => x.id !== m.id) })}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}
      <div className="space-y-2 rounded-2xl border bg-card p-4">
        <Input aria-label="Título do material" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título (ex.: post sobre liderança e sistemas)" />
        <Input aria-label="Link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Link (opcional)" />
        <Textarea aria-label="Texto do material" rows={4} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Cole o texto (opcional)" />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(['current_reference', 'historical'] as const).map((r) => (
            <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)} className={`rounded-full border px-3 py-1 ${role === r ? 'border-accent bg-accent/15' : ''}`}>{r === 'historical' ? 'É histórico' : 'Referência atual desejada'}</button>
          ))}
          <Button size="sm" variant="outline" className="ml-auto" disabled={!url.trim() && !content.trim()} onClick={() => void add()} data-testid="source-add"><Plus className="h-3.5 w-3.5" /> Acrescentar</Button>
        </div>
      </div>
      <NextBar disabled={false} label="Continuar para as propostas" onNext={onNext} />
    </div>
  );
}

// ---------------- 8. Calibração ----------------
function CalibrationStep({ s, st, draft, save, onNext, onBackToProfiles, onBackToEditorials }: {
  s: SetupSession; st: IdentityState; draft: ReturnType<typeof draftOf>; save: (p: Partial<SetupSession>) => Promise<SetupSession | null>; onNext: () => void; onBackToProfiles: () => void; onBackToEditorials: () => void;
}) {
  const profiles = calibrationProfiles(s, draft);
  const [profileRef, setProfileRef] = useState(profiles.find((p) => selectedEditorials(draft.editorials, p, s.proposals.editorials).length)?.id ?? profiles[0]?.id ?? '');
  const profile = profiles.find((p) => p.id === profileRef) ?? profiles[0];
  const editorials = profile ? selectedEditorials(draft.editorials, profile, s.proposals.editorials) : [];
  const [editorial, setEditorial] = useState(editorials[0]?.id ?? '');
  const selectedEditorial = editorials.find((e) => e.id === editorial) ?? editorials[0];
  const [narrator, setNarrator] = useState<'default' | 'authorial'>('default');
  const allowAuthorial = !!profile?.narration_policy && ((profile.narration_policy as { authorial_editorial_refs?: string[] }).authorial_editorial_refs ?? []).includes(selectedEditorial?.id);
  const [theme, setTheme] = useState('');
  const [busy, setBusy] = useState(false);
  const skipped = (s.reviews ?? []).some((r) => r.action === 'calibration_skipped' && r.note === JSON.stringify(setupRevision(s)));
  const withFeedback = (s.calibrations ?? []).filter((c) => c.feedback && currentCalibration(s, c));

  const [manual, setManual] = useState(false);
  const voice = allowAuthorial ? narrator : 'default';
  const history = (s.calibrations ?? []).filter(c => currentCalibration(s, c) && c.profile_ref === profile?.id);
  const memory = history.filter(c => (c.narrator ?? 'default') === voice);
  const rounds = memory.filter(c => c.editorial_ref === selectedEditorial?.id);
  const tracks = editorials.flatMap(e => {
    const voices = (profile?.narration_policy as { authorial_editorial_refs?: string[] } | undefined)?.authorial_editorial_refs?.includes(e.id)
      ? ['default', 'authorial'] as const : ['default'] as const;
    return voices.map(v => ({ id: e.id, name: e.name, voice: v,
      ...progress(history.filter(c => c.editorial_ref === e.id && (c.narrator ?? 'default') === v)) }));
  });
  const ready = tracks.length > 0 && tracks.every(t => t.ready);
  const last = rounds.at(-1);
  const current = progress(rounds);
  const nextTrack = tracks.find(t => !t.ready);
  const suggestChange = current.ready && !ready && nextTrack;
  const jump = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  async function sample(source?: Calibration) {
    setBusy(true);
    try {
      if (!selectedEditorial || !profile) throw new Error('Selecione um perfil e uma editoria aprovados.');
      if (await identityApi.setupCapabilities() !== 2) throw new Error('A atualização da calibração ainda precisa ser publicada no servidor. Sua sessão continua salva.');
      const revision = setupRevision(s);
      const explored = (s.calibrations ?? []).filter(c => c.profile_ref === profile.id);
      const r = await edge.generateContent({ editorial_slug: selectedEditorial.slug, target_platform: 'linkedin', variations: 1, briefing: calibrationBrief(memory, manual ? theme.trim() : "", source, explored),
        calibration: { session_id: s.id, profile_ref: profile.id, editorial_ref: selectedEditorial.id, narrator: allowAuthorial ? narrator : 'default', context_revision: revision,
          ...(source ? { refine_of: source.id } : manual && theme.trim() ? { theme: theme.trim() } : {}) } });
      if (!r.calibration_context || !currentCalibration(s, { context_revision: r.calibration_context.revision } as Calibration)) throw new Error('A configuração mudou durante a geração. Revise o perfil e as editorias antes de tentar novamente.');
      const v = r.variations?.[0] ?? r;
      if (!v.quote?.trim() && !v.caption?.trim()) throw new Error('A Hive não retornou um texto. Tente novamente.');
      if (!source && memory.some(c => c.sample.quote.trim() === v.quote?.trim() && c.sample.caption.trim() === v.caption?.trim())) {
        throw new Error('A Hive repetiu uma amostra anterior. Escolha uma situação diferente para continuar.');
      }
      const cal: Calibration = { id: crypto.randomUUID(), profile_ref: profile.id, profile_name: profile.name, editorial_slug: selectedEditorial.slug, editorial_ref: selectedEditorial.id, narrator: allowAuthorial ? narrator : 'default', context_revision: revision, theme: source?.theme ?? (manual ? theme.trim() : ""), refined_from: source ? source.refined_from ?? source.id : undefined,
        sample: { quote: String(v.quote ?? ''), caption: String(v.caption ?? '') }, at: new Date().toISOString(),
        ...(r.calibration_context.source ? { source: r.calibration_context.source } : {}),
        ...(r.calibration_context.library?.length ? { library: r.calibration_context.library } : {}),
        ...(v.repeat ? { repeat: { reason: v.repeat.reason, of_text: v.repeat.of_text, of_date: v.repeat.of_date } } : {}) };
      const latest = await identityApi.session(s.id);
      if (!latest || !currentCalibration(latest, cal)) throw new Error('O perfil ou as editorias mudaram durante a geração. Gere outra amostra com a configuração atual.');
      await save({ calibrations: [...(latest.calibrations ?? []), cal], status: 'calibrating' });
      setTheme(''); setManual(false); jump('round-' + cal.id);
    } catch (e) { toast.error((e as Error).message.slice(0, 200)); } finally { setBusy(false); }
  }
  const saveFeedback = async (c: Calibration, fb: NonNullable<Calibration['feedback']>) => {
    await save({ calibrations: s.calibrations.map(x => x.id === c.id ? { ...x, feedback: fb } : x) });
    toast.success('Feedback registrado');
    jump('calibration-actions');
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Teste como a Hive escreve antes de ativar o perfil. Avalie a leitura da situação, a linguagem, o público e quem fala. Nada é publicado ou ativado aqui.</p>
          <label className="space-y-1 text-xs"><span className="text-muted-foreground">Perfil</span>
            <select aria-label="Perfil da amostra" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={profile?.id ?? ''} onChange={(e) => { setProfileRef(e.target.value); setNarrator('default'); }}>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}{p.draft ? ' (novo)' : p.changed ? ' (revisado)' : ''}</option>)}
            </select></label>
      {editorials.length === 0 ? (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Selecione e aceite as editorias desta frente antes de gerar amostras. Elas podem ser testadas em rascunho.</p>
      ) : (
        <div id="test-options" className="grid scroll-mt-20 grid-cols-1 gap-2 rounded-2xl border bg-card p-4 sm:grid-cols-2">
          <label className="space-y-1 text-xs"><span className="text-muted-foreground">Editoria</span>
            <select aria-label="Editoria da amostra" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={selectedEditorial?.id ?? ''} onChange={(e) => { setEditorial(e.target.value); setNarrator('default'); }}>
              {editorials.map((e) => <option key={e.id} value={e.id}>{e.name}{e.draft ? " (rascunho)" : ""}</option>)}
            </select></label>
          {allowAuthorial && <label className="space-y-1 text-xs"><span>Quem fala nesta amostra</span><select aria-label="Narrativa da amostra" className="h-9 w-full rounded-md border bg-background px-2" value={narrator} onChange={(e) => setNarrator(e.target.value as 'default' | 'authorial')}><option value="default">Voz principal do perfil</option><option value="authorial">Exceção autoral desta editoria</option></select></label>}
          {!allowAuthorial && <p className="self-end text-sm">Voz principal do perfil</p>}
          <fieldset className="space-y-2 text-sm sm:col-span-2">
            <legend className="font-semibold">Sobre o que vamos escrever?</legend>
            <label className="block"><input type="radio" checked={!manual} onChange={() => setManual(false)} /> Deixar a Hive escolher outro tema</label>
            <label className="block"><input type="radio" checked={manual} onChange={() => setManual(true)} /> Quero propor um tema ou situação</label>
            {manual && <label className="block">Tema da amostra<Textarea aria-label="Tema da amostra" rows={3} maxLength={1500}
              value={theme} onChange={e => setTheme(e.target.value)} placeholder="Ex. Por que a mudança perde força na execução?" /></label>}
          </fieldset>
          <div className="sm:col-span-2"><Button variant={ready || skipped || suggestChange || (last && !last.feedback) ? "outline" : "accent"} disabled={busy || !profile || !selectedEditorial || (manual && !theme.trim())} onClick={() => void sample()} data-testid="calibrate-generate">
            {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Gerando amostra…</> : <><Sparkles className="h-4 w-4" /> {last ? 'Experimentar outra amostra' : 'Gerar conteúdo de teste'}</>}</Button></div>
        </div>
      )}
      <section id="calibration-actions" className="scroll-mt-20 space-y-2 rounded-xl border p-3 text-sm" aria-live="polite">
        <strong>{ready ? 'Pronto para ativar' : 'Progresso deste perfil'} · {tracks.filter(t => t.ready).length} de {tracks.length} combinações validadas</strong>
        <p>Para a recomendação, confirme as quatro dimensões em duas situações diferentes por voz e editoria. Você pode avançar antes.</p>
        {suggestChange && <Button variant="accent" onClick={() => { setEditorial(suggestChange.id); setNarrator(suggestChange.voice); jump('test-options'); }}>Testar próxima combinação</Button>}
        <details><summary className="cursor-pointer">Ver progresso por editoria e voz</summary>
        {tracks.map(t => <button key={t.id + t.voice} type="button" className="block w-full rounded border p-2 text-left hover:bg-secondary"
          onClick={() => { setEditorial(t.id); setNarrator(t.voice); jump('test-options'); }}>
          {String(t.name)} · {t.voice === 'authorial' ? 'Autoral' : 'Principal'} · {t.count} teste(s) · {t.confirmed} situação(ões) confirmada(s)
          <span className="block text-xs">{t.label}</span></button>)}</details>
        {last && <p className="text-xs">{String(selectedEditorial?.name)} · {current.label}</p>}
        {last?.feedback && <p>Feedback registrado. {current.ready ? ready ? 'Confira o resumo antes de ativar.' : 'Esta combinação já foi validada. Experimente outra voz ou editoria.' : 'Teste outra situação para conferir se a orientação se mantém.'}</p>}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2"><Button variant="ghost" onClick={onBackToProfiles}><ArrowLeft className="h-4 w-4" /> Revisar perfis</Button><Button variant="ghost" onClick={onBackToEditorials}>Revisar editorias</Button></div>
        <div className="flex flex-wrap items-center gap-2">
          {!withFeedback.length && !skipped && (
            <Button variant="outline" onClick={() => save({ reviews: [...(s.reviews ?? []), { block: 'profiles', action: 'calibration_skipped', at: new Date().toISOString(), note: JSON.stringify(setupRevision(s)) }] })} data-testid="calibration-skip">Dispensar calibração</Button>
          )}
          <Button variant={ready || skipped ? "accent" : "outline"} disabled={busy || (!withFeedback.length && !skipped)} onClick={onNext} data-testid="step-next">Continuar para ativação <ArrowRight className="h-4 w-4" /></Button>
        </div>
      </div>
      {[...(s.calibrations ?? [])].reverse().map(c => <CalibrationCard key={c.id} c={c} stale={!currentCalibration(s, c)} busy={busy}
        refine={rounds.includes(c) ? () => sample(c) : undefined} onSave={fb => saveFeedback(c, fb)} />)}
    </div>
  );
}

function CalibrationCard({ c, stale, busy, refine, onSave }: { busy: boolean; refine?: () => void; c: Calibration; stale: boolean; onSave: (fb: NonNullable<Calibration['feedback']>) => Promise<unknown> }) {
  const [fb, setFb] = useState<NonNullable<Calibration['feedback']>>(c.feedback ?? {});
  const [open, setOpen] = useState(!c.feedback);
  return (
    <div className="scroll-mt-20 space-y-3 rounded-2xl border bg-card p-4" data-testid="calibration" id={'round-' + c.id}>
      <p className="text-xs">{new Date(c.at).toLocaleString('pt-BR')} · {c.narrator === 'authorial' ? 'Voz autoral' : 'Voz principal'}{c.refined_from && ' · Refinamento'}</p>
      <p className="text-xs text-muted-foreground">{stale && <span className="block text-amber-700" data-testid="calibration-stale">Amostra de configuração anterior — preservada como histórico. Gere uma nova para avaliar o contexto atual.</span>}{c.profile_name} · {c.editorial_slug}{c.theme ? ` · ${c.theme}` : ''}</p>
      {c.source && <p className="text-xs text-muted-foreground" data-testid="calibration-source">{[c.source.content_title && 'Conteúdo-mãe: ' + c.source.content_title, c.source.discovery_title && 'Recorte: ' + c.source.discovery_title, acjName(c.source.acj) && 'Movimento: ' + acjName(c.source.acj)].filter(Boolean).join(' · ')}</p>}
      {!!c.library?.length && <p className="text-xs text-muted-foreground" data-testid="calibration-library">Biblioteca consultada: {c.library.join(' · ')}</p>}
      {c.repeat && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" data-testid="calibration-repeat">A Hive avaliou que esta amostra retoma algo já dito{c.repeat.of_date ? ' em ' + new Date(c.repeat.of_date).toLocaleDateString('pt-BR') : ''}: {c.repeat.reason} Ela não conta como situação nova; gere outra ou escolha um tema.</p>}
      <p className="font-display text-base font-semibold" data-testid="calibration-quote">{c.sample.quote}</p>
      <p className="whitespace-pre-line text-sm text-muted-foreground">{c.sample.caption}</p>
      {c.refined_from && <a className="text-sm underline" href={'#round-' + c.refined_from}>Comparar com a original</a>}
      {refine && !open && <Button variant="outline" disabled={busy} onClick={refine}>Refinar esta amostra</Button>}
      {c.feedback && !open && <details className="text-sm"><summary className="cursor-pointer">Ver avaliação desta rodada</summary>
        {dimensions.map(([k, label]) => <p key={k}>{label} · {c.feedback?.checks?.[k] === 'ok' ? 'Funcionou' : c.feedback?.checks?.[k] === 'adjust' ? 'Ajustar' : 'Sem confirmação'} {c.feedback?.[k]}</p>)}
        <p>{c.feedback.lesson}</p></details>}
      {stale ? null : open ? (
        <div className="space-y-2 border-t pt-3">
          <p className="text-sm">Marque o que funcionou e registre os ajustes antes de refinar. O refinamento mantém o tema.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {dimensions.map(([k, l]) => <label key={k} className="text-sm">{l}
              <select className="my-1 w-full rounded border bg-background p-2" value={fb.checks?.[k] ?? ''}
                onChange={e => setFb({ ...fb, checks: { ...fb.checks, [k]: e.target.value || undefined } })}>
                <option value="">A conferir</option><option value="ok">Funcionou</option><option value="adjust">Precisa de ajuste</option>
              </select><Input aria-label={`Feedback: ${l}`} value={String(fb[k] ?? '')} onChange={(e) => setFb({ ...fb, [k]: e.target.value })} placeholder={`${l}: soou certo? o que mudar?`} /></label>)}
          </div>
          <label className="block text-sm"><input type="checkbox" checked={!!fb.distinct} onChange={e => setFb({ ...fb, distinct: e.target.checked })} /> Confirmo que esta situação é diferente das demais avaliadas.</label>
          <Textarea aria-label="Lição para este perfil" rows={2} value={fb.lesson ?? ''} onChange={(e) => setFb({ ...fb, lesson: e.target.value })} placeholder="Lição (opcional): o que a Hive deve lembrar ao escrever por este perfil" />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" disabled={stale} checked={!stale && !!fb.learn} onChange={(e) => setFb({ ...fb, learn: e.target.checked })} aria-label="Guardar como aprendizado deste perfil" /> Guardar como aprendizado deste perfil (usar nas próximas amostras desta voz e guardar a lição ao ativar)</label>
          <Button size="sm" variant="accent" disabled={busy || !(fb.lesson?.trim() || dimensions.some(([k]) => fb.checks?.[k] || fb[k]?.trim()))} onClick={async () => { await onSave(fb); setOpen(false); }} data-testid="calibration-feedback-save">Registrar feedback</Button>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400" data-testid="calibration-feedback-done"><Check className="h-3.5 w-3.5" /> Feedback registrado{c.feedback?.learn ? ' · vira aprendizado do perfil ao ativar' : ''}
          <button type="button" className="text-accent" onClick={() => setOpen(true)}>editar</button></p>
      )}
    </div>
  );
}

// ---------------- 9. Ativar ----------------
function ActivateStep({ s, st, onDone }: { s: SetupSession; st: IdentityState; onDone: () => Promise<void> }) {
  const [adoption, setAdoption] = useState<'future' | 'all'>('future');
  const [busy, setBusy] = useState(false);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  useEffect(() => { campaignApi.list().then(setCampaigns).catch(() => setCampaigns([])); }, []);
  const affected = affectedProfiles(st, s);
  const ids = new Set(affected.map((a) => a.id));
  const camps = campaigns.filter((c) => c.profile_id && ids.has(c.profile_id) && ['draft', 'active', 'paused'].includes(c.status));
  const blocks = (['brand', 'emitters', 'fronts', 'audiences', 'profiles', 'editorials'] as SetupBlock[]).filter((b) => s.proposals[b]);
  const count = (b: SetupBlock, a: string) => (s.proposals[b]?.items ?? []).filter((i) => i.action === a && (b !== 'editorials' || i.selected !== false)).length;
  const notAccepted = blocks.filter((b) => s.proposals[b]?.status === 'proposed');
  const learn = (s.calibrations ?? []).filter((c) => currentCalibration(s, c) && c.feedback?.learn && c.feedback.lesson).length;

  async function activate() {
    setBusy(true);
    try { if (await identityApi.setupCapabilities() !== 2) throw new Error('Publique a atualização do servidor antes de ativar. Sua sessão está salva.'); await identityApi.activate(s.id, adoption); toast.success('Versão ativada.'); await onDone(); }
    catch (e) { toast.error((e as Error).message.replace(/^.*?"message":"([^"]+)".*$/, '$1').slice(0, 220)); setBusy(false); }
  }

  return (
    <div className="space-y-4" data-testid="activate-step">
      <section className="space-y-2 rounded-2xl border bg-card p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">O que muda</p>
        <ul className="space-y-1 text-sm" data-testid="activate-summary">
          {blocks.map((b) => (
            <li key={b}><b>{BLOCK_LABELS[b].title}:</b> {s.proposals[b]!.status === 'skipped' ? 'mantido como está' : s.proposals[b]!.status === 'proposed' ? 'proposta NÃO aceita (não será aplicada)'
              : b === 'brand' ? 'natureza da contribuição revisada' : `${count(b, 'create')} novo(s), ${count(b, 'update')} alterado(s), ${count(b, 'keep')} mantido(s)${count(b, 'archive') ? `, ${count(b, 'archive')} arquivado(s)` : ''}`}</li>
          ))}
          {learn > 0 && <li><b>Aprendizado:</b> {learn} lição(ões) da calibração, com escopo do perfil.</li>}
        </ul>
        {notAccepted.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">Blocos com proposta não aceita ficam como estão.</p>}
      </section>
      <section className="space-y-2 rounded-2xl border bg-card p-4" data-testid="activate-impact">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Impacto</p>
        {affected.length ? <ul className="list-disc space-y-0.5 pl-4 text-sm">{affected.map((a) => <li key={a.id}>{a.name} — {a.why}{a.created ? '' : ' → nova versão'}</li>)}</ul> : <p className="text-sm text-muted-foreground">Nenhum perfil muda de versão.</p>}
        {s.mode === 'recalibrate' && <p className="text-sm">Os outros perfis continuam na versão atual (o que for compartilhado é copiado para o perfil recalibrado).</p>}
        <p className="text-sm">{camps.length ? `${camps.length} campanha(s) em andamento usam esses perfis: ${camps.map((c) => c.name).join(', ')}.` : 'Nenhuma campanha em andamento usa esses perfis.'}</p>
        <p className="text-sm text-muted-foreground">Peças agendadas e conteúdos já criados não mudam: guardam a versão com que nasceram.</p>
      </section>
      <section className="space-y-2 rounded-2xl border bg-card p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Alcance da adoção</p>
        {([['future', 'Só novas criações', 'Campanhas em andamento continuam com a versão atual até você mudar.'], ['all', 'Novas criações e campanhas em andamento', 'Os próximos conteúdos das campanhas em andamento já usam a nova versão.']] as const).map(([v, l, h]) => (
          <label key={v} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${adoption === v ? 'border-accent bg-accent/5' : ''}`}>
            <input type="radio" name="adoption" checked={adoption === v} onChange={() => setAdoption(v)} aria-label={l} />
            <span><span className="block text-sm font-semibold">{l}</span><span className="text-xs text-muted-foreground">{h}</span></span>
          </label>
        ))}
      </section>
      <div className="flex justify-end">
        <Button variant="accent" size="lg" disabled={busy} onClick={() => void activate()} data-testid="activate">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Ativar versão</Button>
      </div>
    </div>
  );
}

// ---------------- 10. Pronto para produzir ----------------
function DoneStep({ s }: { s: SetupSession }) {
  const r = s.result;
  return (
    <div className="space-y-4" data-testid="setup-done">
      <div className="flex items-center gap-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5">
        <CheckCircle2 className="h-10 w-10 shrink-0 text-emerald-600" />
        <div><p className="font-display text-xl font-semibold">Pronto para produzir</p>
          <p className="text-sm text-muted-foreground">Ativado em {new Date(s.activated_at ?? s.updated_at).toLocaleString('pt-BR')} · {r?.adoption === 'all' ? 'novas criações e campanhas em andamento' : 'só novas criações'}{r?.pinned_campaigns ? ` · ${r.pinned_campaigns} campanha(s) mantidas na versão anterior` : ''}</p></div>
      </div>
      {r && (
        <section className="space-y-2 rounded-2xl border bg-card p-4" data-testid="done-versions">
          {r.versions.length ? r.versions.map((v) => (
            <div key={v.profile_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{v.name} <span className="text-xs text-muted-foreground">{v.created ? `criado (v${v.to})` : `v${v.from} → v${v.to}`}</span></span>
              <span className="flex gap-2">
                <Button size="sm" variant="outline" asChild><Link to={`/criar/conteudo?profile=${v.profile_id}`}>Criar conteúdo</Link></Button>
                <Button size="sm" variant="ghost" asChild><Link to={`/campanhas/nova?profile=${v.profile_id}`}>Nova campanha</Link></Button>
              </span>
            </div>
          )) : <p className="text-sm text-muted-foreground">Nenhum perfil mudou de versão.</p>}
          {r.editorials.length > 0 && <p className="text-sm">Editorias: {r.editorials.map((e) => `${e.name} (${e.action === 'create' ? 'nova, em teste' : e.action === 'archive' ? 'arquivada' : 'revisada'})`).join(', ')}.</p>}
          {r.learnings > 0 && <p className="text-sm">{r.learnings} lição(ões) guardadas com escopo de perfil.</p>}
        </section>
      )}
      <Button variant="outline" asChild><Link to={`/identidade?marca=${s.brand_id}`}>Voltar para Minha identidade</Link></Button>
    </div>
  );
}
