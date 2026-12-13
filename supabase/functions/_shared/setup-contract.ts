// #141: contrato puro compartilhado pelo percurso, calibração e servidor.
// Sem acesso a banco, IA ou estado global. As propostas continuam sendo dados em rascunho.
// deno-lint-ignore no-explicit-any
export type SetupRow = Record<string, any>;
export const SETUP_CONTRACT_VERSION = 2;

export function setupRevision(s: SetupRow): SetupRow {
  const proposals: SetupRow = {};
  for (const block of ['brand', 'emitters', 'fronts', 'audiences', 'profiles', 'editorials']) {
    const p = s.proposals?.[block];
    if (p?.status === 'accepted') proposals[block] = { items: p.items ?? [], ...(p.essence !== undefined ? { essence: p.essence } : {}) };
    else if (p?.status === 'skipped') proposals[block] = { status: 'skipped' };
  }
  return { contract: SETUP_CONTRACT_VERSION, base_versions: s.base_versions ?? {}, targets: s.target_profile_ids ?? [], proposals };
}

const stable = (x: unknown): unknown => Array.isArray(x) ? x.map(stable) : x && typeof x === 'object'
  ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, stable(v)])) : x;
export const sameRevision = (a: unknown, b: unknown): boolean => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
export const currentCalibration = (s: SetupRow, c: SetupRow): boolean => !!c.context_revision && sameRevision(c.context_revision, setupRevision(s));

export function selectedEditorials(editorials: SetupRow[], profile: SetupRow, proposal?: SetupRow): SetupRow[] {
  const eligible = editorials.filter((e) => e.is_active !== false && e.curation_status !== 'archived' && (!e.front_id || e.front_id === profile.front_id));
  if (proposal?.status !== 'accepted') return [];
  const refs = new Set((proposal.items ?? []).filter((e: SetupRow) => e.selected !== false && e.action !== 'archive').map((e: SetupRow) => e.ref));
  return eligible.filter((e) => refs.has(e.id));
}

export const editorialSlug = (name: string): string => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'editoria';

// Adaptar uma editoria no onboarding cria uma variante. A original e seus usos ficam intactos.
// keep mantém os campos reais: o texto da IA não pode simular alteração num item mantido.
export function editorialProposal(items: SetupRow[], existing: SetupRow[], frontRef?: string): SetupRow[] {
  const slugs = new Set(existing.map((e) => e.slug));
  return items.filter((i) => i.action !== 'archive').map<SetupRow | null>((it) => {
    const old = existing.find((e) => e.id === it.ref);
    if (it.action === 'keep') return old ? { ...old, ref: old.id, front_ref: old.front_id, action: 'keep', origin: 'legacy', why: it.why, authorial: it.authorial === true, selected: it.selected !== false } : null;
    let slug = editorialSlug(String(it.slug || it.name || old?.name || 'editoria'));
    const base = slug; let n = 2;
    while (slugs.has(slug)) slug = `${base}-${n++}`;
    slugs.add(slug);
    return { ...old, ...it, id: undefined, ref: it.action === 'update' ? `new:adapt-${old?.id ?? it.ref}` : it.ref,
      source_ref: old?.id ?? it.source_ref, action: 'create', slug, front_ref: frontRef || it.front_ref || old?.front_id || null,
      selected: it.selected !== false, curation_status: 'testing', is_active: true };
  }).filter((i): i is SetupRow => !!i && (!i.front_ref || !frontRef || i.front_ref === frontRef));
}

// A exceção autoral pertence à editoria, dentro do mesmo perfil operacional.
export function narrationEmitter(profile: SetupRow, editorialRef?: string, requested?: 'default' | 'authorial'): string {
  const policy = profile.narration_policy ?? {};
  const allowed = !!editorialRef && (policy.authorial_editorial_refs ?? []).includes(editorialRef) && !!policy.authorial_emitter_ref;
  if (requested === 'authorial' && !allowed) throw new Error('Esta editoria não permite narrativa autoral neste perfil.');
  return allowed && requested !== 'default' ? policy.authorial_emitter_ref : profile.emitter_id;
}

export function withEditorialNarration(profile: SetupRow, proposal?: SetupRow): SetupRow {
  if (proposal?.status !== 'accepted' || !profile.narration_policy?.authorial_emitter_ref) return profile;
  return { ...profile, narration_policy: { ...profile.narration_policy, authorial_editorial_refs: (proposal.items ?? [])
    .filter((e: SetupRow) => e.selected !== false && e.action !== 'archive' && e.authorial === true && (!e.front_ref || e.front_ref === profile.front_id)).map((e: SetupRow) => e.ref) } };
}
