// #141: runtime do servidor com REST inteiramente sintético; não concede acesso à rede.
import { setupRevision } from '../../supabase/functions/_shared/setup-contract.ts';
Deno.env.set('SUPABASE_URL', 'http://127.0.0.1:54321');
const { draftContext } = await import('../../supabase/functions/_shared/identity-draft.ts');
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const brand = { id: id(1), workspace_id: id(2), name: 'Marca sintética', essence: 'Contribuição' };
const emitters = [{ id: id(3), kind: 'institutional', name: 'Marca', first_person: false }, { id: id(4), kind: 'person', name: 'Pessoa', first_person: true }];
const profiles = [{ id: id(5), emitter_id: id(4), front_id: id(6), name: 'Perfil atual', version: 1, secondary_audience_ids: [], offer_ids: [] }];
const makeSession = (authorial = false) => ({ brand_id: brand.id, mode: 'recalibrate', target_profile_ids: [id(5)], base_versions: { [id(5)]: 1 }, proposals: {
  profiles: { status: 'accepted', items: [{ ref: id(5), action: 'update', name: 'Perfil institucional', emitter_ref: id(3), narration_policy: { authorial_emitter_ref: id(4), authorial_editorial_refs: [] } }] },
  editorials: { status: 'accepted', contract_version: 2, items: [{ ref: 'new:editorial', action: 'create', name: 'Nova editoria', slug: 'nova-editoria', front_ref: id(6), selected: true, authorial, objetivo: 'Leitura corporativa' }] },
} });
const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
async function scenario(authorial: boolean, run: (s: ReturnType<typeof makeSession>) => Promise<void>) {
  const session = makeSession(authorial), realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = new URL(String(input)); assert(u.origin === 'http://127.0.0.1:54321', 'Destino externo proibido');
    const table = u.pathname.split('/').at(-1)!;
    const data: Record<string, unknown> = { setup_sessions: [session], workspace_members: [{ workspace_id: brand.workspace_id }], brands: [brand], genesis_core: [], emitters,
      business_fronts: [{ id: id(6), name: 'Consultoria', territories: [] }], audiences: [], communication_profiles: profiles,
      bee_products: [], bee_editorials: [{ id: id(7), slug: 'original', name: 'Original', front_id: null, is_active: true }], bee_directives: [], knowledge_documents: [] };
    assert(table in data, `Leitura não prevista: ${table}`); return Response.json(data[table]);
  };
  try { await run(session); } finally { globalThis.fetch = realFetch; }
}
Deno.test('#141: calibra editoria inédita em rascunho com emissor institucional', () => scenario(false, async (s) => {
  const ctx = await draftContext(id(8), id(9), id(5), { editorial_ref: 'new:editorial', narrator: 'default', context_revision: setupRevision(s) });
  assert(ctx?.emitter.kind === 'institutional', 'Emissor deve ser institucional');
  assert(ctx?.calibration?.editorial.objetivo === 'Leitura corporativa', 'Deve usar a definição inédita da sessão');
  assert(ctx?.snapshot_id === null, 'Calibração não grava snapshot ativo');
}));
Deno.test('#141: exceção autoral só na editoria aprovada e seleção principal continua possível', () => scenario(true, async (s) => {
  const ctx = await draftContext(id(8), id(9), id(5), { editorial_ref: 'new:editorial', narrator: 'authorial', context_revision: setupRevision(s) });
  assert(ctx?.emitter.id === id(4), 'Exceção deve usar a pessoa autorizada');
  const standard = await draftContext(id(8), id(9), id(5), { editorial_ref: 'new:editorial', narrator: 'default', context_revision: setupRevision(s) });
  assert(standard?.emitter.id === id(3), 'Escolha institucional deve prevalecer');
}));
Deno.test('#141: recusa revisão antiga, perfil fora do alvo e editoria não selecionada', () => scenario(false, async (s) => {
  for (const [profile, editorial, revision] of [[id(5), 'new:editorial', {}], [id(99), 'new:editorial', setupRevision(s)], [id(5), id(7), setupRevision(s)]]) {
    let rejected = false;
    try { await draftContext(id(8), id(9), String(profile), { editorial_ref: String(editorial), context_revision: revision as Record<string, unknown> }); } catch { rejected = true; }
    assert(rejected, 'Amostra incompatível deve ser recusada');
  }
}));
