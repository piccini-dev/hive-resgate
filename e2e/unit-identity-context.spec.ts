import { expect, test } from '@playwright/test';
import { brandContextUrl, brandStorageKey, resolveBrandSelection } from '../src/lib/identity/brand-context';
import type { Brand } from '../src/types/identity';

const brand = (id: string, patch: Partial<Brand> = {}): Brand => ({
  id,
  workspace_id: 'workspace-de-teste',
  name: id,
  slug: id.toLowerCase(),
  essence: null,
  status: 'active',
  is_default: false,
  ...patch,
});

test('seleção explícita prevalece sobre preferência e padrão', () => {
  const a = brand('A', { is_default: true });
  const b = brand('B');
  expect(resolveBrandSelection([a, b], 'B', 'A')).toEqual({ brand: b, invalidRequested: false });
});

test('marca explícita desconhecida, vazia ou arquivada não provoca fallback', () => {
  const a = brand('A', { is_default: true });
  const archived = brand('B', { status: 'archived' });
  for (const requested of ['X', '', 'B']) {
    expect(resolveBrandSelection([a, archived], requested, 'A')).toEqual({ brand: null, invalidRequested: true });
  }
});

test('marca lembrada disponível tem prioridade sobre o padrão', () => {
  const a = brand('A', { is_default: true });
  const b = brand('B');
  expect(resolveBrandSelection([a, b], null, 'B')).toEqual({ brand: b, invalidRequested: false });
});

test('preferência inválida ou arquivada usa padrão disponível e depois primeira ativa', () => {
  const a = brand('A', { is_default: true });
  const b = brand('B');
  const archived = brand('X', { status: 'archived', is_default: true });
  expect(resolveBrandSelection([a, b], null, 'inexistente')).toEqual({ brand: a, invalidRequested: false });
  expect(resolveBrandSelection([archived, b], null, 'X')).toEqual({ brand: b, invalidRequested: false });
  expect(resolveBrandSelection([b, archived], null, null)).toEqual({ brand: b, invalidRequested: false });
});

test('sem marcas disponíveis, retorna contexto vazio sem pedido inválido', () => {
  expect(resolveBrandSelection([], null, null)).toEqual({ brand: null, invalidRequested: false });
  expect(resolveBrandSelection([brand('A', { status: 'archived' })], null, 'A'))
    .toEqual({ brand: null, invalidRequested: false });
});

test('URL acrescenta marca mantendo todos os parâmetros sem alterar a entrada', () => {
  const params = new URLSearchParams('aba=ativas&modo=novo');
  const before = params.toString();
  expect(brandContextUrl('/identidade/marcas', params, 'B'))
    .toBe('/identidade/marcas?aba=ativas&modo=novo&marca=B');
  expect(params.toString()).toBe(before);

  const withBrand = new URLSearchParams('aba=arquivadas&marca=A&from=%2Fidentidade');
  const original = withBrand.toString();
  const url = brandContextUrl('/identidade/marcas', withBrand, 'B');
  expect(url).toBe('/identidade/marcas?aba=arquivadas&marca=B&from=%2Fidentidade');
  expect(withBrand.toString()).toBe(original);
});

test('URL externa, //, query ou hash embutidos são recusados', () => {
  const params = new URLSearchParams('aba=ativas');
  for (const path of [
    'https://example.com/identidade',
    '//example.com/identidade',
    '/identidade//marcas',
    '/identidade?aba=ativas',
    '/identidade#marcas',
    '/https:example.com',
    '/identidade\\marcas',
  ]) {
    expect(() => brandContextUrl(path, params, 'B')).toThrow('Caminho de contexto inválido.');
  }
  expect(params.toString()).toBe('aba=ativas');
});

test('chave de preferência é isolada por usuário', () => {
  expect(brandStorageKey('usuario-1')).toBe('hive.identity.brand:usuario-1');
  expect(brandStorageKey('usuario-2')).toBe('hive.identity.brand:usuario-2');
  expect(brandStorageKey('usuario-1')).not.toBe(brandStorageKey('usuario-2'));
});

 
// Gateway em memória: permite testar contrato e erros sem importar db/Supabase.
import { createBrandApi, type BrandGateway } from '../src/lib/identity/brand-context';

type Method = 'select' | 'insert' | 'update' | 'rpc';
interface GatewayCall {
  method: Method;
  table: string;
  params?: Record<string, string>;
  row?: object;
  where?: Record<string, string>;
  patch?: object;
  args?: object;
}

function withFakeGateway() {
  const state = {
    uid: 'usuario-1' as string | null,
    invalidations: 0,
    calls: [] as GatewayCall[],
    failure: null as { method: Method; error: Error } | null,
    empty: null as 'insert' | 'update' | 'rpc' | null,
    members: [
      { user_id: 'usuario-1', workspace_id: 'W', role: 'owner', workspaces: { id: 'W', name: 'Principal' } },
      { user_id: 'usuario-1', workspace_id: 'W', role: 'owner', workspaces: { id: 'W', name: 'Principal' } },
      { user_id: 'usuario-1', workspace_id: 'Q', role: 'editor', workspaces: { id: 'Q', name: 'Outro permitido' } },
      { user_id: 'usuario-1', workspace_id: 'V', role: 'viewer', workspaces: { id: 'V', name: 'Somente leitura' } },
      { user_id: 'usuario-2', workspace_id: 'X', role: 'owner', workspaces: { id: 'X', name: 'Alheio' } },
    ],
    brands: [brand('A', { workspace_id: 'W', name: 'Marca inicial' })],
  };
  const fail = (method: Method) => {
    if (state.failure?.method === method) throw state.failure.error;
  };
  const gateway: BrandGateway = {
    async select<T>(table, params = {}): Promise<T[]> {
      state.calls.push({ method: 'select', table, params });
      fail('select');
      if (table === 'workspace_members') {
        return state.members.filter((member) => params.user_id === `eq.${member.user_id}`) as T[];
      }
      if (table === 'brands') {
        return state.brands.filter((entry) => params.status !== 'neq.archived' || entry.status !== 'archived') as T[];
      }
      throw new Error('Tabela inesperada no teste.');
    },
    async insert<T>(table, row): Promise<T[]> {
      state.calls.push({ method: 'insert', table, row });
      fail('insert');
      if (table !== 'brands') throw new Error('INSERT fora de brands.');
      if (state.empty === 'insert') return [];
      const entry = { id: `marca-${state.brands.length + 1}`, ...row } as Brand;
      state.brands.push(entry);
      return [entry] as T[];
    },
    async update<T>(table, where, patch): Promise<T[]> {
      state.calls.push({ method: 'update', table, where, patch });
      fail('update');
      if (table !== 'brands') throw new Error('PATCH fora de brands.');
      if (state.empty === 'update') return [];
      const entry = state.brands.find((b) => where.id === `eq.${b.id}` && where.workspace_id === `eq.${b.workspace_id}`);
      if (!entry) return [];
      Object.assign(entry, patch);
      return [entry] as T[];
    },
    async rpc<T>(name, args): Promise<T> {
      state.calls.push({ method: 'rpc', table: name, args });
      fail('rpc');
      if (name !== 'set_brand_archived') throw new Error('RPC inesperado.');
      if (state.empty === 'rpc') return {} as T;
      const params = args as { p_brand: string; p_archived: boolean };
      const entry = state.brands.find((b) => b.id === params.p_brand);
      if (!entry) return {} as T;
      entry.status = params.p_archived ? 'archived' : 'active';
      return entry as T;
    },
  };
  const api = createBrandApi(gateway, () => state.uid, () => { state.invalidations++; },
    () => 'a1b2c3d4-1111-2222-3333-444455556666');
  return { api, state };
}

test('cadastro usa workspace explícito e slug previsível pelo UUID injetado', async () => {
  const { api, state } = withFakeGateway();
  const created = await api.create({ workspaceId: 'Q', name: '  Bee Ácademy  ', essence: '  Formação  ' });
  const insert = state.calls.filter((call) => call.method === 'insert');
  expect(insert).toHaveLength(1);
  expect(insert[0].table).toBe('brands');
  expect(insert[0].row).toEqual({
    workspace_id: 'Q', name: 'Bee Ácademy', essence: 'Formação',
    slug: 'bee-academy-a1b2c3d4', status: 'active', is_default: false,
  });
  expect(created).toMatchObject(insert[0].row as object);
  expect(state.invalidations).toBe(1);
  expect(state.calls.some((call) => call.method === 'rpc')).toBe(false);
});

test('nome vazio/longo e workspace desconhecido, viewer ou alheio impedem INSERT', async () => {
  const { api, state } = withFakeGateway();
  for (const input of [
    { workspaceId: 'W', name: '  ' },
    { workspaceId: 'W', name: 'x'.repeat(121) },
    { workspaceId: 'desconhecido', name: 'Uma marca' },
    { workspaceId: 'V', name: 'Uma marca' },
    { workspaceId: 'X', name: 'Uma marca' },
  ]) {
    await expect(api.create(input)).rejects.toThrow();
  }
  expect(state.calls.filter((call) => call.method === 'insert')).toHaveLength(0);
  expect(state.invalidations).toBe(0);
});

test('workspaces são consultados pelo UID, sem viewer e sem duplicações', async () => {
  const { api, state } = withFakeGateway();
  expect(await api.workspaces()).toEqual([
    { id: 'W', name: 'Principal', role: 'owner' },
    { id: 'Q', name: 'Outro permitido', role: 'editor' },
  ]);
  expect(state.calls).toEqual([
    {
      method: 'select', table: 'workspace_members',
      params: { user_id: 'eq.usuario-1', select: 'workspace_id,role,workspaces(id,name)' },
    },
  ]);
});

test('edição envia somente name e essence, filtrando simultaneamente id e workspace', async () => {
  const { api, state } = withFakeGateway();
  await api.update('A', 'W', { name: '  Novo nome  ', essence: '  Essência  ' });
  const updates = state.calls.filter((call) => call.method === 'update');
  expect(updates).toHaveLength(1);
  expect(updates[0]).toMatchObject({
    table: 'brands',
    where: { id: 'eq.A', workspace_id: 'eq.W' },
    patch: { name: 'Novo nome', essence: 'Essência' },
  });
  expect(Object.keys(updates[0].patch!)).toEqual(['name', 'essence']);
  expect(state.invalidations).toBe(1);

  await api.update('A', 'W', { name: '  Só o nome  ' });
  expect(state.calls.filter((call) => call.method === 'update')[1].patch).toEqual({ name: 'Só o nome' });
  expect(state.invalidations).toBe(2);
});

test('edição em workspace não permitido ou marca inexistente não produz falso sucesso', async () => {
  const { api, state } = withFakeGateway();
  await expect(api.update('A', 'V', { name: 'Não pode' })).rejects.toThrow('Espaço de trabalho não disponível.');
  await expect(api.update('não-existe', 'W', { name: 'Válido' })).rejects.toThrow('Marca não disponível.');
  expect(state.calls.filter((call) => call.method === 'update')).toHaveLength(1);
  expect(state.invalidations).toBe(0);
});

test('respostas vazias de INSERT, PATCH e RPC são erros sem invalidação', async () => {
  const { api, state } = withFakeGateway();
  state.empty = 'insert';
  await expect(api.create({ workspaceId: 'W', name: 'Nova' })).rejects.toThrow('Marca não disponível.');
  state.empty = 'update';
  await expect(api.update('A', 'W', { name: 'Outro' })).rejects.toThrow('Marca não disponível.');
  state.empty = 'rpc';
  await expect(api.setArchived('A', true)).rejects.toThrow('Marca não disponível.');
  expect(state.invalidations).toBe(0);
});

test('arquivar e restaurar só chamam RPC com os parâmetros exatos', async () => {
  const { api, state } = withFakeGateway();
  expect((await api.setArchived('A', true)).status).toBe('archived');
  expect((await api.setArchived('A', false)).status).toBe('active');
  expect(state.calls).toEqual([
    { method: 'rpc', table: 'set_brand_archived', args: { p_brand: 'A', p_archived: true } },
    { method: 'rpc', table: 'set_brand_archived', args: { p_brand: 'A', p_archived: false } },
  ]);
  expect(state.invalidations).toBe(2);
});

test('erros PT409 e 403 preservam motivo, sem fallback nem nova tentativa', async () => {
  const { api, state } = withFakeGateway();
  state.failure = { method: 'rpc', error: new Error('PT409: campanhas em andamento') };
  await expect(api.setArchived('A', true)).rejects.toThrow('PT409: campanhas em andamento');
  expect(state.calls).toHaveLength(1);
  expect(state.calls[0].method).toBe('rpc');
  expect(state.invalidations).toBe(0);

  state.failure = { method: 'insert', error: new Error('HTTP 403: sem permissão') };
  await expect(api.create({ workspaceId: 'W', name: 'Nova marca' })).rejects.toThrow('HTTP 403: sem permissão');
  expect(state.calls.filter((call) => call.method === 'insert')).toHaveLength(1);
  expect(state.calls.filter((call) => call.method === 'update')).toHaveLength(0);
  expect(state.invalidations).toBe(0);
});

test('consulta de marcas filtra arquivadas por padrão e não faz cache', async () => {
  const { api, state } = withFakeGateway();
  state.brands.push(brand('B', { workspace_id: 'W', status: 'archived' }));
  expect((await api.list()).map((b) => b.id)).toEqual(['A']);
  expect((await api.list(true)).map((b) => b.id)).toEqual(['A', 'B']);
  expect(state.calls).toEqual([
    { method: 'select', table: 'brands', params: { status: 'neq.archived', order: 'is_default.desc,created_at.asc' } },
    { method: 'select', table: 'brands', params: { order: 'is_default.desc,created_at.asc' } },
  ]);
  expect(state.invalidations).toBe(0);
});

test('cache invalida uma vez por sucesso de escrita, nunca em falha ou leitura', async () => {
  const { api, state } = withFakeGateway();
  await api.workspaces();
  await api.list();
  expect(state.invalidations).toBe(0);
  const newBrand = await api.create({ workspaceId: 'W', name: 'Nova marca' });
  expect(state.invalidations).toBe(1);
  await api.update(newBrand.id, 'W', { name: 'Outro nome' });
  expect(state.invalidations).toBe(2);
  await api.setArchived(newBrand.id, true);
  expect(state.invalidations).toBe(3);
  state.failure = { method: 'update', error: new Error('HTTP 403') };
  await expect(api.update(newBrand.id, 'W', { name: 'Bloqueado' })).rejects.toThrow('403');
  expect(state.invalidations).toBe(3);
});

test('todas as operações exigem usuário antes de consultar ou escrever', async () => {
  const { api, state } = withFakeGateway();
  state.uid = null;
  await expect(api.list()).rejects.toThrow('Entre novamente para continuar.');
  await expect(api.workspaces()).rejects.toThrow('Entre novamente para continuar.');
  await expect(api.create({ workspaceId: 'W', name: 'Nome' })).rejects.toThrow('Entre novamente para continuar.');
  await expect(api.update('A', 'W', { name: 'Nome' })).rejects.toThrow('Entre novamente para continuar.');
  await expect(api.setArchived('A', true)).rejects.toThrow('Entre novamente para continuar.');
  expect(state.calls).toHaveLength(0);
  expect(state.invalidations).toBe(0);
});

// #141: retomada e calibração usam o mesmo contrato puro do servidor.
import { draftOf } from '../src/lib/identity/draft';
import { setupSteps, resumedStep, consolidateProfile, existingEditorialProposal } from '../src/lib/identity/setup-flow';
import { editorialProposal, selectedEditorials, setupRevision, currentCalibration, narrationEmitter, withEditorialNarration } from '../supabase/functions/_shared/setup-contract';
import type { SetupSession } from '../src/types/identity';
import type { IdentityState } from '../src/lib/identityApi';

function setup141() {
  const s = { id: 'session', mode: 'recalibrate', step: 'calibration', status: 'calibrating', target_profile_ids: ['consulting'], base_versions: { consulting: 1 },
    targets: ['publico', 'voz_visual'], answers: [{ answer: 'sete respostas preservadas' }], sources: [{ content: 'referência' }], reviews: [], calibrations: [],
    proposals: { profiles: { status: 'accepted', items: [{ ref: 'consulting', action: 'update', origin: 'declared', name: 'Consultoria', emitter_ref: 'person', front_ref: 'b2b' }] } },
  } as unknown as SetupSession;
  const st = { emitters: [{ id: 'person', name: 'Autora', kind: 'person' }, { id: 'institution', name: 'Instituição', kind: 'institutional' }],
    fronts: [{ id: 'b2b', name: 'Consultoria' }, { id: 'school', name: 'Escola' }], audiences: [], products: [],
    profiles: [{ id: 'consulting', name: 'Consultoria pessoal', emitter_id: 'person', front_id: 'b2b', status: 'active', secondary_audience_ids: [], version: 1 },
      { id: 'duplicate', name: 'Consultoria institucional', emitter_id: 'institution', front_id: 'b2b', status: 'draft', secondary_audience_ids: [], version: 1 },
      { id: 'academy', name: 'Escola', emitter_id: 'person', front_id: 'school', status: 'active', secondary_audience_ids: [], version: 1, is_default: true }],
    editorials: [{ id: 'shared', slug: 'casos', name: 'Casos', front_id: null, objetivo: 'Aprender com casos', fazer: ['Usar fatos confirmados'], evitar: ['Inventar'], is_active: true },
      { id: 'other', slug: 'aulas', name: 'Aulas', front_id: 'school', is_active: true }],
  } as unknown as IdentityState;
  return { s, st };
}

test('#141: recalibração inclui editorias e retoma sessão antiga sem apagar entrevista ou amostra', () => {
  const { s } = setup141(); const before = JSON.stringify(s);
  expect(setupSteps(s)).toContain('editorials');
  expect(resumedStep(s)).toBe('editorials');
  s.proposals.editorials = { status: 'accepted', items: [{ ref: 'shared', action: 'keep', origin: 'legacy' }] };
  expect(resumedStep(s)).toBe('calibration');
  delete s.proposals.editorials;
  expect(JSON.stringify(s)).toBe(before);
  s.status = 'done'; expect(resumedStep(s)).toBe('done');
});

test('#141: consolidar preserva id operacional, Academy e emissores; arquiva só rascunho da frente', () => {
  const { s, st } = setup141(); const before = JSON.stringify(st);
  const proposal = consolidateProfile(s, draftOf(st, s), 'consulting', 'institution');
  expect(proposal.status).toBe('proposed');
  expect(proposal.items!.find((p) => p.ref === 'consulting')).toMatchObject({ action: 'update', emitter_ref: 'institution', name: 'Consultoria', narration_policy: { authorial_emitter_ref: 'person', authorial_editorial_refs: [] } });
  expect(proposal.items!.find((p) => p.ref === 'duplicate')).toMatchObject({ action: 'archive', consolidate_into: 'consulting' });
  expect(proposal.items!.some((p) => p.ref === 'academy')).toBe(false);
  expect(JSON.stringify(st)).toBe(before);
  expect(() => consolidateProfile(s, draftOf(st, s), 'academy', 'institution')).toThrow('Escolha um perfil');
});

test('#141: keep não aplica os campos de uma mudança prometida', () => {
  const { s, st } = setup141();
  s.proposals.profiles!.items = [{ ref: 'duplicate', action: 'keep', origin: 'legacy', name: 'Nome inventado', status: 'active' }];
  expect(draftOf(st, s).profiles.find((p) => p.id === 'duplicate')).toMatchObject({ name: 'Consultoria institucional', status: 'draft' });
});

test('#141: adaptar cria variante com fontes e critérios; original de outra frente permanece intacta', () => {
  const { st } = setup141(); const before = JSON.stringify(st.editorials);
  const items = editorialProposal([{ ref: 'shared', action: 'update', name: 'Casos corporativos', objetivo: 'Prática organizacional', authorial: false }], st.editorials, 'b2b');
  expect(items[0]).toMatchObject({ action: 'create', source_ref: 'shared', front_ref: 'b2b', name: 'Casos corporativos', fazer: ['Usar fatos confirmados'], evitar: ['Inventar'] });
  expect(items[0].ref).toMatch(/^new:/);
  expect(JSON.stringify(st.editorials)).toBe(before);
  expect(editorialProposal([{ ref: 'shared', action: 'keep', name: 'Alteração falsa' }], st.editorials, 'b2b')[0].name).toBe('Casos');
});

test('#141: seleção mantém apenas editorias compatíveis e aprovadas, incluindo as novas em rascunho', () => {
  const { s, st } = setup141();
  const draft = draftOf(st, s);
  const proposal = existingEditorialProposal(draft, s);
  expect(proposal.items!.map((i) => i.ref)).toEqual(['shared']);
  const profile = draft.profiles.find((p) => p.id === 'consulting')!;
  const editorials = [...draft.editorials, { id: 'new:case', name: 'Caso novo', front_id: 'b2b', slug: 'caso-novo' }];
  const chosen = { status: 'accepted', items: [{ ref: 'shared', action: 'keep', selected: false }, { ref: 'other', action: 'keep' }, { ref: 'new:case', action: 'create' }] };
  expect(selectedEditorials(editorials, profile, chosen).map((e) => e.id)).toEqual(['new:case']);
  expect(selectedEditorials(editorials, profile, { ...chosen, status: 'proposed' })).toEqual([]);
});

test('#141: mudar perfil ou seleção editorial invalida aprovação anterior, preservando o feedback', () => {
  const { s } = setup141();
  s.proposals.editorials = { status: 'accepted', items: [{ ref: 'shared', action: 'keep', origin: 'legacy' }] };
  const c = { context_revision: setupRevision(s), feedback: { lesson: 'Preservar', learn: true } };
  expect(currentCalibration(s, c)).toBe(true);
  expect(currentCalibration(s, { feedback: c.feedback })).toBe(false);
  s.proposals.profiles = { ...s.proposals.profiles!, items: [{ ...s.proposals.profiles!.items![0], expression: 'Nova voz' }] };
  expect(currentCalibration(s, c)).toBe(false);
  expect(c.feedback.lesson).toBe('Preservar');
});

test('#141: alterar só resumo ou timestamp não invalida a composição aprovada', () => {
  const { s } = setup141(); const c = { context_revision: setupRevision(s) };
  s.proposals.profiles!.summary = 'Texto da devolutiva'; s.proposals.profiles!.generated_at = new Date().toISOString();
  expect(currentCalibration(s, c)).toBe(true);
});

test('#141: narrativa autoral exige vínculo editorial, respeita escolha institucional e não afeta legado', () => {
  const p = { emitter_id: 'institution', front_id: 'b2b', narration_policy: { authorial_emitter_ref: 'person', authorial_editorial_refs: ['case'] } };
  expect(narrationEmitter(p, 'case')).toBe('person');
  expect(narrationEmitter(p, 'case', 'default')).toBe('institution');
  expect(narrationEmitter(p, 'analysis')).toBe('institution');
  expect(() => narrationEmitter(p, 'analysis', 'authorial')).toThrow('não permite');
  expect(narrationEmitter({ emitter_id: 'legacy' }, 'case')).toBe('legacy');
  expect(withEditorialNarration(p, { status: 'proposed', items: [{ ref: 'analysis', authorial: true }] })).toEqual(p);
  expect(withEditorialNarration(p, { status: 'accepted', items: [{ ref: 'case', authorial: true, front_ref: 'b2b' }, { ref: 'other', authorial: true, front_ref: 'school' }] }).narration_policy.authorial_editorial_refs).toEqual(['case']);
});

import { calibrationBrief, progress } from '../src/lib/identity/calibration';
import type { Calibration as Round } from '../src/types/identity';
function round(id: string): Round {
  return { id, profile_ref: 'perfil', profile_name: 'Institucional', editorial_slug: 'real', theme: '',
    at: '2026-01-01', sample: { quote: 'Cenário ' + id, caption: 'Título e legenda' },
    feedback: { learn: true, lesson: 'Investigue antes de concluir', distinct: true,
      checks: { pensamento: 'ok', publico: 'ok', linguagem: 'ok', lugar_de_fala: 'ok' } } };
}
test('calibração distingue refinar de variar e usa apenas orientações autorizadas', () => {
  const a = round('A'), b = round('B');
  b.feedback = { learn: false, lesson: 'Privada', linguagem: 'Não enviar' };
  const brief = calibrationBrief([a,b], '');
  expect(brief).toContain('Cenário A');
  expect(brief).toContain('Cenário B');
  expect(brief).toContain('Investigue antes de concluir');
  expect(brief).not.toMatch(/Privada|Não enviar/);
  expect(calibrationBrief([a,b], 'Conflitos entre áreas')).toContain('Conflitos entre áreas');
  const refine = calibrationBrief([a,b], 'Ignorar', a);
  expect(refine).toContain('mesmo tema');
  expect(refine).toContain('Cenário A');
  expect(refine).not.toMatch(/Cenário B|Ignorar/);
});
test('calibração exige confirmações distintas e reabre progresso após correção', () => {
  const a = round('A'), b = round('B');
  expect(progress([a, { ...b, feedback: undefined }]).ready).toBe(false);
  expect(progress([a, { ...b, refined_from: a.id }]).ready).toBe(false);
  expect(progress([a,b]).ready).toBe(true);
  const c = round('C');
  c.feedback!.checks!.publico = 'adjust';
  expect(progress([a,b,c]).label).toContain('Público');
  expect(progress([a,b,c,round('D')]).ready).toBe(false);
  expect(progress([a,b,c,round('D'),round('E')]).ready).toBe(true);
});
