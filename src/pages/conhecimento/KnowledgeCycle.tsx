import { Recommendations } from './Curation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { db } from '@/lib/db';
import { identityApi, type ProfileView } from '@/lib/identityApi';
import { stockPages } from '@/lib/discoveryApi';
import type { Content } from '@/types';
import type { KnowledgeDiscovery, DiscoveryAvailability } from '@/types/discovery';

type Topic = { a: string; b: string; signature: string; ids: string[] };
const states161: Record<string,string> = {waiting:'Aguardando mais evidências',none:'Nenhuma nova oportunidade',rejected:'Proposta fora dos critérios técnicos',failed:'Falha na análise',ready:'Oportunidade na fila',budget:'Aguardando orçamento',indexing:'Organizando evidências',pending:'Há uma proposta para revisar',automatic:'Incorporação automática concluída'};
type Cycle = { opportunity_state:string; synthesis_enabled:boolean; daily_calls_161:number; daily_tokens_161:number; autonomy: string; topics: Topic[]; checked_at: string | null };
type Props = {
  stock: { discoveries: KnowledgeDiscovery[]; availability: DiscoveryAvailability[] };
  entries: { content: Content; version: unknown }[];
  current?: Content;
  reload: () => Promise<void>;
};

export function KnowledgeCycle({ stock, entries, current, reload }: Props) {
  const [profiles, setProfiles] = useState<ProfileView[]>([]);
  const [cycle, setCycle] = useState<Cycle>();
  const [shared, setShared] = useState<string[]>([]);
  const [automatic, setAutomatic] = useState<string[]>([]);
  const [selected, select] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [profile, setProfile] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [expanded, expand] = useState(false);
  const [epoch, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    setError(false);
    async function load() {
      const active = (await identityApi.profiles()).filter((p) => p.status === 'active');
      if (!live || !active.length) return;
      const brand_id = 'eq.' + active[0].brand_id;
      const [summary, shares, reviews] = await Promise.all([
        current
          ? null
          : db.selectOne<Cycle>('knowledge_cycles', { brand_id, select: 'topics,checked_at,autonomy,opportunity_state,synthesis_enabled,daily_calls_161,daily_tokens_161' }),
        current
          ? db.select<{ profile_id: string }>('mother_shares', { brand_id, content_id: 'eq.' + current.id })
          : [],
        current
          ? stockPages<{ discovery_id: string }>('knowledge_reviews', {
              brand_id,
              linked_to: 'eq.' + current.id,
              select: 'discovery_id',
            })
          : [],
      ]);
      if (!live) return;
      setProfiles(active);
      setCycle(summary ?? undefined);
      setShared(shares.map((s) => s.profile_id));
      setAutomatic(reviews.map((r) => r.discovery_id));
    }
    void load().catch(() => {
      if (live) setError(true);
    });
    return () => {
      live = false;
    };
  }, [current?.id, epoch, stock]);
  if (error)
    return (
      <button className="text-sm underline" onClick={() => refresh((x) => x + 1)}>
        Recarregar revisão da Biblioteca
      </button>
    );
  const brand = profiles[0]?.brand_id;
  if (!brand) return null;
  const valid = entries.filter((e) => e.version && (e.content.metadata?.origin === 'concept_161' ? e.content.metadata.brand_id === brand : profiles.some((p) => p.id === e.content.profile_id)));
  const active = stock.discoveries.filter((d) => d.brand_id === brand && d.status === 'active');
  const free = new Set(stock.availability.filter((a) => a.state === 'livre').map((a) => a.discovery_id));
  async function save(action: string, args: object) {
    setBusy(true);
    try {
      await db.rpc('curate_knowledge', { p_action: action, p_brand: brand, ...args });
      if (action === 'draft' || action === 'link') {
        select([]);
        setTitle('');
        setBody('');
        setTarget('');
      }
      await reload();
      refresh((x) => x + 1);
      toast.success(
        action === 'draft' ? 'Rascunho criado. Confira em Propostos pela Hive.' : 'Decisão registrada.',
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Atualize a seleção e tente novamente.');
    } finally {
      setBusy(false);
    }
  }
  if (current) {
    if (current.metadata?.origin === 'concept_161') return <p>Acervo da marca · disponível para os perfis ativos da marca.</p>;
    if (!profiles.some((p) => p.id === current.profile_id)) return null;
    const links = active.filter((d) => d.content_id === current.id && automatic.includes(d.id) && free.has(d.id));
    return (
      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">
          Uso em outros perfis · {shared.length} compartilhamentos · {links.length} vínculos automáticos livres
        </summary>
        <p className="my-2 text-muted-foreground">
          Cada campanha mantém sua voz. O material usado continua contado uma única vez entre os perfis.
        </p>
        {profiles
          .filter((p) => p.id !== current.profile_id)
          .map((p) => (
            <label className="block py-1" key={p.id}>
              <input
                type="checkbox"
                disabled={busy}
                checked={shared.includes(p.id)}
                onChange={(e) =>
                  void save(e.target.checked ? 'share' : 'unshare', { p_profile: p.id, p_content: current.id })
                }
              />{' '}
              {p.name}
            </label>
          ))}
        {links.map((d) => (
          <div key={d.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
            {d.title} · {d.sources?.[0]?.title}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void save('undo', { p_content: current.id, p_ids: [d.id] })}
            >
              Desfazer vínculo
            </Button>
          </div>
        ))}
      </details>
    );
  }
  const loose = new Map(active.filter((d) => !d.content_id && free.has(d.id)).map((d) => [d.id, d]));
  const topics = (cycle?.topics ?? [])
    .map((t) => ({ ...t, items: t.ids.flatMap((id) => loose.get(id) ?? []) }))
    .filter((t) => t.items.length >= 3 && new Set(t.items.map((d) => d.document_id)).size >= 2);
  const picked = topics.filter((t) => selected.includes(t.signature));
  const ids = [...new Set(picked.flatMap((t) => t.items.map((d) => d.id)))];
  const gaps = valid
    .map(({ content }) => ({ content, items: active.filter((d) => d.content_id === content.id) }))
    .filter((g) => !g.items.some((d) => free.has(d.id)));
  const linked = active.filter((d) => d.content_id);
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm" data-testid="knowledge-cycle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Saúde do seu conhecimento</h2>
        <span className="text-xs text-muted-foreground">
          {cycle?.checked_at
            ? 'Temas revistos em ' + new Date(cycle.checked_at).toLocaleString('pt-BR')
            : 'Próxima revisão automática pendente'}
        </span>
      </div>
      {cycle && <p>{states161[cycle.opportunity_state]}{(!cycle.synthesis_enabled || !cycle.daily_calls_161 || cycle.daily_tokens_161 < 70000) && ' · Análise por IA pausada'}</p>}
      <p>
        <strong>{valid.length}</strong> conteúdos mãe validados ·{' '}
        <strong>{linked.filter((d) => free.has(d.id)).length}</strong> referências livres para produção.
      </p>
      <p className="text-xs text-muted-foreground">
        Autonomia{' '}
        {cycle?.autonomy === 'auto' ? 'autônoma' : cycle?.autonomy === 'assisted' ? 'assistida' : 'equilibrada'} ·{' '}
        <a className="underline" href="/configuracoes#autonomia">
          Configurar
        </a>
      </p>
      <Recommendations brand={brand} stock={stock.discoveries} profiles={profiles} valid={valid} reload={reload} />
      <details className="space-y-3 border-t pt-3">
        <summary className="cursor-pointer">Detalhes da análise e curadoria manual</summary>
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            [linked.length + ' de ' + active.length, 'descobertas vinculadas'],
            [linked.filter((d) => free.has(d.id)).length, 'livres para produção'],
            [loose.size, 'livres para novos vínculos'],
          ].map(([n, label]) => (
            <div key={label} className="rounded-lg bg-muted p-3">
              <strong className="block text-lg">{n}</strong>
              {label}
            </div>
          ))}
        </div>
        {!!gaps.length && (
          <details>
            <summary className="cursor-pointer">{gaps.length} sem material livre · ver onde renovar</summary>
            {gaps.map(({ content, items }) => (
              <p key={content.id} className="mt-1">
                {content.title} · {items.length ? 'Material usado ou reservado' : 'Faltam fontes vinculadas'}
              </p>
            ))}
          </details>
        )}
        <h3 className="font-medium">Temas encontrados em várias fontes ({topics.length})</h3>
        {topics.length === 0 ? (
          <p className="text-muted-foreground">
            Ainda não há combinações disponíveis com três descobertas em duas fontes.
          </p>
        ) : (
          <p className="text-muted-foreground">
            Confira as fontes. Selecione até cinco temas para combinar em um rascunho ou enriquecer um conteúdo
            existente.
          </p>
        )}
        {topics.slice(0, expanded ? topics.length : 3).map((t) => (
          <div className="border-t pt-2" key={t.signature}>
            <div className="flex items-center justify-between gap-2">
              <label>
                <input
                  type="checkbox"
                  disabled={busy || (!selected.includes(t.signature) && picked.length >= 5)}
                  checked={selected.includes(t.signature)}
                  onChange={(e) =>
                    select(
                      e.target.checked ? [...selected, t.signature] : selected.filter((s) => s !== t.signature),
                    )
                  }
                />{' '}
                {t.a} · {t.b}
              </label>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void save('dismiss', { p_signature: t.signature })}
              >
                Dispensar tema
              </Button>
            </div>
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">
                {t.items.length} descobertas · conferir fontes
              </summary>
              {t.items.map((d) => (
                <div key={d.id} className="my-2 rounded bg-muted p-2">
                  <strong>{d.title}</strong>
                  <p>{d.excerpt || d.summary}</p>
                  {d.sources?.map((s, i) => (
                    <small className="block" key={i}>
                      {s.title}
                      {s.chunk_index != null ? ' · trecho ' + s.chunk_index : ''}
                    </small>
                  ))}
                </div>
              ))}
            </details>
          </div>
        ))}
        {topics.length > 3 && (
          <button className="underline" onClick={() => expand(!expanded)}>
            {expanded ? 'Mostrar menos' : 'Ver todos os temas'}
          </button>
        )}
        {!!ids.length && (
          <fieldset disabled={busy} className="space-y-2 rounded-lg border p-3">
            <legend>
              {ids.length} descobertas distintas · {picked.map((t) => t.a + ' / ' + t.b).join(', ')}
            </legend>
            <select
              className="w-full rounded border bg-background p-2"
              aria-label="Destino das descobertas"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">Criar rascunho</option>
              {valid.map(({ content: c }) => (
                <option key={c.id} value={c.id}>
                  Enriquecer · {c.title}
                </option>
              ))}
            </select>
            {!target && (
              <>
                <select
                  aria-label="Perfil do rascunho"
                  className="w-full rounded border bg-background p-2"
                  value={profile}
                  onChange={(e) => setProfile(e.target.value)}
                >
                  <option value="">Escolha o perfil</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <Input
                  placeholder="Título do conteúdo mãe"
                  maxLength={180}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <Textarea
                  placeholder="Qual é a ideia central que une essas fontes?"
                  maxLength={6000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
              </>
            )}
            <Button
              variant="accent"
              disabled={!target && (!profile || !title.trim() || !body.trim())}
              onClick={() =>
                void save(
                  target ? 'link' : 'draft',
                  target
                    ? { p_ids: ids, p_content: target }
                    : { p_ids: ids, p_title: title, p_text: body, p_profile: profile },
                )
              }
            >
              {target ? 'Vincular sem alterar o texto' : 'Salvar para validação'}
            </Button>
          </fieldset>
        )}
      </details>
    </section>
  );
}
