import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { db } from '@/lib/db';
import { identityApi, type ProfileView } from '@/lib/identityApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { Content } from '@/types';
import type { KnowledgeDiscovery } from '@/types/discovery';

const modes = {
  assisted: ['Assistida', 'Você decide sobre novas bases e vínculos.'],
  balanced: [
    'Equilibrada',
    'Pode incorporar após oito aprovações no mesmo tema e tipo de decisão.',
  ],
  auto: ['Autônoma', 'Pode incorporar após cinco aprovações no mesmo tema e tipo de decisão.'],
};
type Mode = keyof typeof modes;
type Summary = { autonomy: Mode; checked_at: string | null; last_review: string | null };
type Decision = {
  id: string;
  profile_id: string | null;
  title: string;
  thesis: string;
  kind: 'create' | 'enrich' | 'review';
  state: string;
  score: number;
  ids: string[];
  target: string | null;
  decided_at: string | null;
  evidence: {
    origin?: string;
    subthemes?: { title: string; ids: string[] }[];
    applications?: string[];
    comparison: string | null;
    reason: string;
    originals: number;
    approved: number;
    required: number;
    points: number[];
    sources: string[];
    tags: string[];
  };
};
const labels = ['Identidade', 'Fontes', 'Comparação com o acervo', 'Variedade de usos', 'Público', 'Diversidade'];
const weights = [25, 20, 20, 15, 10, 10];
const states: Record<string, string> = {
  approved: 'Aprovado',
  dismissed: 'Dispensado',
  automatic: 'Automático',
  adjusted: 'Ajustado',
  incorporated: 'Incorporado',
  undone: 'Desfeito',
};
function date(s: string | null | undefined) {
  return s
    ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
    : 'aguardando a primeira revisão';
}
const summary = (id: string) =>
  db.selectOne<Summary>('knowledge_cycles', { brand_id: 'eq.' + id, select: 'autonomy,last_review,checked_at' });

export function Autonomy() {
  const [brand, B] = useState(''),
    [mode, M] = useState<Mode>(),
    [busy, D] = useState(false),
    [error, E] = useState(false);
  useEffect(() => {
    void identityApi
      .defaultBrandId()
      .then(async (id) => {
        if (id) {
          B(id);
          M((await summary(id))?.autonomy ?? 'balanced');
        }
      })
      .catch(() => E(true));
  }, []);
  async function change(key: Mode) {
    const previous = mode;
    M(key);
    D(true);
    try {
      await db.rpc('decide_knowledge', { p_brand: brand, p_action: key });
      toast.success('Autonomia atualizada para as próximas revisões.');
    } catch {
      M(previous);
      toast.error('Não foi possível salvar a autonomia. A opção anterior foi restaurada.');
    } finally {
      D(false);
    }
  }
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm" id="autonomia">
      <h2 className="font-semibold text-lg">Autonomia da Hive</h2>
      <p>Escolha como a Hive cuida do seu acervo nesta marca. As decisões sobre publicação continuam separadas.</p>
      {busy && <p role="status">Salvando autonomia…</p>}
      {error && <p role="alert">Não foi possível carregar a configuração.</p>}
      <fieldset className="grid gap-2 md:grid-cols-3" disabled={!mode || busy}>
        {(Object.keys(modes) as Mode[]).map((k) => (
          <label
            key={k}
            className={'cursor-pointer rounded-lg border p-3 ' + (mode === k ? 'border-accent bg-accent/10' : '')}
          >
            <input type="radio" name="autonomy" checked={mode === k} onChange={() => void change(k)} />{' '}
            <strong>{modes[k][0]}</strong>
            <span className="mt-1 block text-xs text-muted-foreground">{modes[k][1]}</span>
          </label>
        ))}
      </fieldset>
      <details>
        <summary className="cursor-pointer">Como a Hive ganha autonomia?</summary>
        <p className="mt-2">
          Para cada marca, tema e tipo de decisão, a Hive considera até dez avaliações dos últimos 90 dias.
          Ajustes, recusas ou reversões suspendem a autonomia naquele contexto. No modo assistido, você sempre decide.
        </p>
        <p className="mt-2">
          Novas versões preservam a tese anterior e as campanhas que já a adotaram.
        </p>
      </details>
    </section>
  );
}

export function LibraryProgress({ documents }: { documents: string[] }) {
  const [info, set] = useState<{
    cycle: Summary | null;
    done: string[];
    pending: number;
    running: number;
    failed: number;
  } | null>(null);
  const [error, E] = useState(false);
  useEffect(() => {
    let live = true;
    void identityApi
      .defaultBrandId()
      .then(async (b) => {
        if (!b) return;
        const brand_id = 'eq.' + b;
        const [cycle, runs, items] = await Promise.all([
          summary(b),
          db.select<{ document_id: string; status: string }>('knowledge_analysis_runs', {
            brand_id,
            select: 'document_id,status',
          }),
          db.select('knowledge_decisions', { brand_id, state: 'eq.pending', select: 'id' }),
        ]);
        if (live)
          set({
            cycle,
            done: runs.filter((r) => r.status === 'completed').map((r) => r.document_id),
            running: runs.filter((r) => r.status === 'running').length,
            failed: runs.filter((r) => r.status === 'failed').length,
            pending: items.length,
          });
      })
      .catch(() => E(true));
    return () => {
      live = false;
    };
  }, []);
  const done = documents.filter((d) => info?.done.includes(d)).length;
  return (
    <section className="rounded-xl border bg-card p-4 text-sm">
      <h2 className="font-semibold">Revisão da Biblioteca</h2>
      {info ? (
        <>
          <p className="mt-2">
            {done} de {documents.length} documentos analisados ·{' '}
            {info.running
              ? 'Análise em andamento'
              : info.failed
                ? 'Há documentos com erro'
                : done === documents.length
                  ? 'Leitura em dia'
                  : 'Aguardando leitura'}
          </p>
          <progress className="my-2 w-full accent-orange-500" value={done} max={documents.length || 1} />
          <p className="mb-2 text-xs text-muted-foreground">
            Última revisão de descobertas · {date(info.cycle?.last_review ?? info.cycle?.checked_at)}
          </p>
          <Link className="underline" to="/conteudos-mae">
            {info.pending ? info.pending + ' recomendações para conferir' : 'Acompanhar conteúdos mãe'} →
          </Link>
        </>
      ) : (
        <p>{error ? 'Não foi possível consultar a revisão.' : 'Consultando…'}</p>
      )}
    </section>
  );
}

type Props = {
  brand: string;
  profiles: ProfileView[];
  valid: { content: Content }[];
  stock: KnowledgeDiscovery[];
  reload: () => Promise<void>;
};
export function Recommendations(props: Props) {
  const [items, set] = useState<Decision[]>([]),
    [error, E] = useState(false),
    [more, show] = useState(false);
  useEffect(() => {
    let live = true;
    E(false);
    void db
      .select<Decision>('knowledge_decisions', {
        brand_id: 'eq.' + props.brand,
        state: 'neq.superseded',
        order: 'decided_at.desc.nullsfirst,score.desc,id.asc',
        limit: '150',
      })
      .then(
        (x) => {
          if (live) set(x);
        },
        () => {
          if (live) E(true);
        },
      );
    return () => {
      live = false;
    };
  }, [props.brand, props.stock]);
  const pending = items.filter(
    (r) =>
      r.state === 'pending' &&
      r.ids.every((id) => props.stock.some((d) => d.id === id && (!d.content_id || r.evidence.origin === 'concept_161') && d.status === 'active')),
  );
  const history = items.filter((r) => r.state !== 'pending');
  const automatic = history.filter((r) => r.state === 'automatic').slice(0, 2);
  const card = (d: Decision) => <Recommendation key={d.id + d.state} {...props} d={d} />;
  if (error)
    return (
      <p role="alert">
        Não foi possível consultar as recomendações.{' '}
        <button className="underline" onClick={() => void props.reload()}>
          Tentar novamente
        </button>
      </p>
    );
  return (
    <>
      {!!automatic.length && (
        <section>
          <h3 className="font-semibold">O que a Hive fez por você</h3>
          {automatic.map(card)}
        </section>
      )}
      {!!pending.length && (
        <section>
          <h3 className="font-semibold">Preciso da sua opinião ({pending.length})</h3>
          {pending.slice(0, more ? pending.length : 3).map(card)}
          {pending.length > 3 && (
            <button className="underline" onClick={() => show(!more)}>
              {more ? 'Mostrar menos' : 'Ver demais sugestões'}
            </button>
          )}
        </section>
      )}
      {!!history.length && (
        <details>
          <summary className="cursor-pointer">Histórico de decisões recentes</summary>
          {history.map(card)}
        </details>
      )}
    </>
  );
}

function Recommendation({ d, brand, profiles, valid, stock, reload }: Props & { d: Decision }) {
  const [edit, open] = useState(false),
    [title, T] = useState(d.title),
    [thesis, S] = useState(d.thesis),
    [profile, P] = useState(d.profile_id ?? ''),
    [target, C] = useState(d.target ?? ''),
    [busy, B] = useState(false);
  const pending = d.state === 'pending',
    base = valid.find((v) => v.content.id === target)?.content;
  const name = (id?: string | null) => profiles.find((p) => p.id === id)?.name;
  const kind =
    d.kind === 'create'
      ? 'Novo conteúdo mãe'
      : d.kind === 'review'
        ? 'Revisar possível sobreposição'
        : 'Enriquecer referências';
  const byBrand = d.evidence.origin === 'concept_161';
  const conceptual = byBrand || d.evidence.origin === 'conceptual_151';
  const semantic = d.evidence.origin === 'semantic_151';
  const requiresChoice = d.kind === 'review' || (!byBrand && !target && !profile);
  async function decide(action: string) {
    B(true);
    try {
      if (byBrand) await db.rpc('decide_concept_161', {p_id:d.id,p_action:action,p_title:title,p_thesis:thesis});
      else await db.rpc('decide_knowledge', {
        p_brand: brand,
        p_action: action,
        p_id: d.id,
        p_target: target || null,
        p_profile: profile || null,
        p_title: target ? null : title,
        p_thesis: target ? null : thesis,
      });
      await reload();
      toast.success(action === 'undo' ? 'Ação desfeita.' : 'Decisão registrada.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Confira o material antes de tentar novamente.');
    } finally {
      B(false);
    }
  }
  return (
    <article className="my-3 space-y-2 rounded-lg border p-4">
      <p className="text-xs text-muted-foreground">
        {byBrand && target ? 'Evoluir tese' : kind} · {byBrand ? 'Acervo da marca' : name(base?.profile_id ?? d.profile_id) ?? 'Perfil a confirmar'}
        {!pending && ' · ' + states[d.state] + ' · ' + date(d.decided_at)}
      </p>
      <h4 className="font-semibold">{d.title}</h4>
      <p>{d.thesis}</p>
      {d.evidence.comparison && (
        <p>
          {conceptual ? 'Distinção em relação ao acervo' : 'Base relacionada'} · <strong>{d.evidence.comparison}</strong>
        </p>
      )}
      {conceptual ? (
        <div className="space-y-2">
           {byBrand && <p>Calibração do tema · {d.evidence.approved} de {d.evidence.required} aprovações <progress aria-label="Calibração do tema" value={d.evidence.approved} max={d.evidence.required}/></p>}
          <strong>Desdobramentos do território</strong>
          <ul className="list-disc pl-5">{d.evidence.subthemes?.map(s => <li key={s.title}>{s.title}</li>)}</ul>
          <details><summary>Possibilidades editoriais</summary><ul className="list-disc pl-5">{d.evidence.applications?.map(a => <li key={a}>{a}</li>)}</ul></details>
        </div>
      ) : !semantic && <div className="flex gap-3 items-center">
        <progress
          className={'w-32 ' + (d.score >= 90 ? 'accent-emerald-500' : 'accent-amber-500')}
          aria-label="Aderência"
          value={d.score}
          max={100}
        />
        <strong>
          {d.score}/100 · {d.score >= 90 ? 'Excelente aderência' : 'Boa aderência'}
        </strong>
      </div>}
      {(pending || semantic) && <p>{d.evidence.reason}</p>}
      <details>
        <summary className="cursor-pointer underline">{conceptual || semantic ? 'Ver' : 'Entender a nota e ver'} {d.ids.length} referências</summary>
        {!conceptual && !semantic && <p className="my-2 text-xs">
          A nota mede sinais no texto, no perfil e nas fontes. A origem é estimada pelo título do documento. A nota
          não representa uma probabilidade.
        </p>}
        {d.evidence.points.map((p, i) => (
          <p key={i}>
            {labels[i]} · {p}/{weights[i]}
          </p>
        ))}
        {d.kind === 'create' && !conceptual && (
          <p>
            Calibração na análise · {d.evidence.approved} de {d.evidence.required} aprovações de alta aderência.
          </p>
        )}
        {d.ids.map((id) => {
          const k = stock.find((x) => x.id === id);
          return k ? (
            <div className="mt-2 border-t pt-2" key={id}>
              <strong>{k.sources?.[0]?.title ?? k.title}</strong>
              <p>{k.excerpt || k.summary}</p>
            </div>
          ) : (
            <p key={id}>Referência indisponível</p>
          );
        })}
      </details>
      {pending && edit && (
        <fieldset className="space-y-2" disabled={busy}>
          {!byBrand && <select
            aria-label="Destino da recomendação"
            className="w-full rounded border bg-background p-2"
            value={target}
            onChange={(e) => C(e.target.value)}
          >
            <option value="">{d.kind === 'create' ? 'Criar conteúdo mãe' : 'Escolha a base'}</option>
            {valid.map(({ content: c }) => (
              <option key={c.id} value={c.id}>
                {c.title} · {name(c.profile_id)}
              </option>
            ))}
          </select>}
          {(byBrand || (!target && d.kind === 'create')) && (
            <>
              {!byBrand && <select
                className="w-full rounded border bg-background p-2"
                aria-label="Perfil da recomendação"
                value={profile}
                onChange={(e) => P(e.target.value)}
              >
                <option value="">Selecione o perfil</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>}
              <Input aria-label="Título" maxLength={180} value={title} onChange={(e) => T(e.target.value)} />
              <Textarea
                rows={5}
                aria-label="Tese"
                maxLength={6000}
                value={thesis}
                onChange={(e) => S(e.target.value)}
              />
            </>
          )}
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        {pending ? (
          <>
            {(!requiresChoice || edit) && (
              <Button
                size="sm"
                variant="accent"
                disabled={
                  busy || (byBrand ? title.trim().length < 12 || thesis.trim().length < 300 : (!target && (d.kind !== 'create' || !profile || !title.trim() || !thesis.trim())))
                }
                onClick={() => void decide('approve')}
              >
                {byBrand ? 'Aprovar versão' : target ? 'Incorporar referências' : 'Aprovar'}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (edit) {
                  T(d.title);
                  S(d.thesis);
                  C(d.target ?? '');
                  P(d.profile_id ?? '');
                }
                open(!edit);
              }}
            >
              {edit ? 'Cancelar' : requiresChoice ? 'Escolher destino' : 'Ajustar'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void decide('dismiss')}>
              Dispensar
            </Button>
          </>
        ) : (
          <>
            {base && d.state !== 'undone' && (
              <Link className="underline" to={'/conteudos-mae?content=' + base.id}>
                Ver conteúdo
              </Link>
            )}
            {(d.state === 'automatic' || (byBrand && ['approved','adjusted'].includes(d.state))) && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void decide('undo')}>
                Desfazer
              </Button>
            )}
          </>
        )}
      </div>
    </article>
  );
}
