import { test, expect } from '@playwright/test';
import { coverageFor, compareIndicator, followerBalance, type CoverageScope, type CoveragePost, type CoverageCapture } from '../src/lib/campaign/cv02';

const scope: CoverageScope = { campaignId:'c', profileId:'profile', platform:'instagram', accountIds:['a','b'],
  from:'2026-12-01T00:00:00Z', to:'2026-12-24T00:00:00Z', asOf:'2026-12-23T00:00:00Z' };
function deliveries(n:number, publishedAt:string, status='published'): CoveragePost[] {
  return Array.from({length:n},(_,i)=>['a','b'].map(account=>({
    id:`${status}-${i}-${account}`, campaign_id:'c', attributed_profile_id:'profile',
    account_id:account, platform:'instagram', format:'image', status,
    published_at:status==='published'?publishedAt:null, metadata:{delivery_of:`${status}-${i}`},
  }))).flat();
}
const capture = (p:CoveragePost, at:string, value:number|null=0):CoverageCapture => ({
  post_id:p.id, account_id:p.account_id, captured_at:at, source:'instagram_api', reach:value,
});

test('CV-02 · 13 originais, 26 publicações, 12 medidas maduras sem duplicar originais ou capturas',()=>{
  const posts=deliveries(13,'2026-12-10T00:00:00Z');
  const rows=posts.slice(0,12).map(p=>capture(p,'2026-12-15T00:00:00Z'));
  const result=coverageFor([...posts,posts[0]],[...rows,rows[0]],scope);
  expect(result.total).toEqual({originals:13,published:26,measured:12,matureMeasured:12,
    immature:0,matureUnmeasured:14,scheduled:0,coverage:12/26});
  expect(result.byAccount.a.published).toBe(13);
  expect(result.byAccount.a.measured).toBe(6);
  expect(result.byAccount.b.measured).toBe(6);
});

test('CV-02 · 6 publicadas, 4 medidas imaturas, 10 agendadas preservadas',()=>{
  const posts=deliveries(3,'2026-12-21T00:00:00Z');
  const scheduled=deliveries(5,'2026-12-25T00:00:00Z','scheduled');
  const captures=posts.slice(0,4).map(p=>capture(p,'2026-12-22T00:00:00Z'));
  const result=coverageFor([...posts,...scheduled],captures,scope);
  expect(result.total).toEqual({originals:3,published:6,measured:4,matureMeasured:0,
    immature:6,matureUnmeasured:0,scheduled:10,coverage:4/6});
  expect(scheduled.every(p=>p.status==='scheduled')).toBe(true);
});

test('CV-02 · escopo, zero, ausência, captura de outra conta e futura, fonte e janela',()=>{
  const posts=deliveries(3,'2026-12-10T00:00:00Z');
  const rows=[
    capture(posts[0],'2026-12-14T00:00:00Z',0),
    {...capture(posts[1],'2026-12-14T00:00:00Z'),account_id:'a'},
    capture(posts[2],'2026-12-09T00:00:00Z'),
    capture(posts[3],'2026-12-24T00:00:00Z'),
    capture(posts[4],'2026-12-14T00:00:00Z',null),
    capture(posts[5],'2026-12-14T00:00:00Z',-1),
    {...capture(posts[4],'2026-12-14T00:00:00Z'),source:'manual'},
    {...capture(posts[5],'2026-12-14T00:00:00Z'),source:null},
  ];
  const extra = [
    {...posts[0],id:'other-campaign',campaign_id:'other'},
    {...posts[0],id:'other-profile',attributed_profile_id:'other'},
    {...posts[0],id:'other-account',account_id:'other'},
    {...posts[0],id:'other-network',platform:'linkedin'},
    {...posts[0],id:'outside-window',published_at:'2026-11-30T00:00:00Z'},
    {...posts[0],id:'boundary',published_at:scope.to},
  ];
  const result=coverageFor([...posts,...extra],rows,{...scope,source:'instagram_api',metric:'reach'});
  expect(result.total.published).toBe(6);
  expect(result.total.measured).toBe(1);
  expect(result.total.matureMeasured).toBe(1);
  expect(coverageFor(posts,rows,scope).total.measured).toBe(2);
  expect(coverageFor([],[],scope).total.coverage).toBeNull();
  expect(()=>coverageFor(posts,rows,{...scope,to:scope.from})).toThrow();
});

test('CV-02 · story amadurece em um dia; captura inicial de imagem não vira madura por esperar',()=>{
  const posts=deliveries(1,'2026-12-10T00:00:00Z');
  posts[0].format='story';
  const result=coverageFor(posts,posts.map(p=>capture(p,'2026-12-11T00:00:00Z')),scope);
  expect(result.total.measured).toBe(2);
  expect(result.total.matureMeasured).toBe(1);
  expect(result.total.matureUnmeasured).toBe(1);
});

test('CV-02 · meta, diferença absoluta, referência zero ou ausente',()=>{
  expect(compareIndicator(0,5,4)).toEqual({reference:0,current:5,target:4,delta:5,relativePct:null,targetStatus:'met'});
  expect(compareIndicator(10,5,8)).toMatchObject({delta:-5,relativePct:-50,targetStatus:'not_met'});
  expect(compareIndicator(10,5,8,'lower').targetStatus).toBe('met');
  expect(compareIndicator(null,null,0)).toMatchObject({current:null,delta:null,targetStatus:'unknown'});
  expect(compareIndicator(2,0,null)).toMatchObject({delta:-2,relativePct:-100,targetStatus:'unknown'});
});

test('CV-02 · saldo só com pontos exatos da mesma conta e fonte, sem atribuição exclusiva',()=>{
  const s={accountId:'a',source:'manual',from:'2026-12-01',to:'2026-12-08'};
  const initial={account_id:'a',source:'manual',date:s.from,followers:100};
  const final={...initial,date:s.to,followers:98};
  const samples=[initial,final,final,{...final,account_id:'b',followers:200},{...final,source:'api',followers:300}];
  expect(followerBalance(samples,s)).toMatchObject({initial:100,final:98,balance:-2,attribution:'account_only'});
  expect(followerBalance([final],s).balance).toBeNull();
  expect(followerBalance([initial,{...final,date:'2026-12-07'}],s).balance).toBeNull();
  expect(followerBalance([...samples,{...final,followers:99}],s).balance).toBeNull();
  expect(followerBalance([{...initial,followers:0},final],s).balance).toBe(98);
});


import { readCampaignEvidence, type ReadingCampaign, type ReadingPost } from '../src/lib/campaign/cv02-reading';

const rc: ReadingCampaign = { id: 'c', profile_id: 'profile', account_ids: ['a', 'b'], metadata: { cv: 1 } };
const ra = [{ id: 'a', platform: 'instagram' }, { id: 'b', platform: 'linkedin' }];
const rw = { from: '2026-12-01T00:00:00Z', to: '2026-12-24T00:00:00Z', asOf: '2026-12-23T00:00:00Z' };
const rp = (id: string, overrides: Partial<ReadingPost> = {}): ReadingPost => ({
  id, campaign_id: 'c', profile_id: 'profile', account_id: 'a', platform: 'instagram',
  format: 'image', status: 'published', published_at: '2026-12-10T00:00:00Z', ...overrides,
});
const rm = (post_id: string, overrides: Partial<CoverageCapture> = {}): CoverageCapture => ({
  post_id, account_id: 'a', source: 'instagram_api', captured_at: '2026-12-15T00:00:00Z', reach: 0, ...overrides,
});

test('CV-02 leitura: contas e fontes separadas, zero válido, captura precoce não é madura', () => {
  const result = readCampaignEvidence(rc, ra, [rp('a1'), rp('a2', { published_at: '2026-12-22T00:00:00Z' }),
    rp('b1', { account_id: 'b', platform: 'linkedin' })], [], [
    rm('a1'), rm('a1', { source: 'manual', reach: 10 }),
    rm('a2', { captured_at: '2026-12-22T03:00:00Z' }), rm('b1', { account_id: 'b', source: 'linkedin_export', impressions: 11, reach: null }),
    rm('a1', { account_id: 'b', source: 'foreign' }),
    rm('a1', { source: 'future', captured_at: '2026-12-24T00:00:00Z' }),
    rm('a1', { source: 'missing', reach: null }),
  ], rw);
  expect(result.status).toBe('ready');
  if (result.status !== 'ready') throw new Error('unexpected status');
  const [a, b] = result.accounts;
  expect(a.published).toBe(2);
  expect(a.immature).toBe(1);
  expect(a.sources.map(s => s.source)).toEqual(['instagram_api', 'manual']);
  expect(a.sources[0].coverage).toMatchObject({ measured: 2, matureMeasured: 1, immature: 1 });
  expect(a.sources[0].captures[0].reach).toBe(0);
  expect(a.sources[1].coverage.measured).toBe(1);
  expect(b.sources.map(s => s.source)).toEqual(['linkedin_export']);
});

test('CV-02 leitura: período, perfil, snapshot, conta e data ausente têm tratamento explícito', () => {
  const result = readCampaignEvidence(rc, ra, [
    rp('ok', { profile_id: null, context_snapshot_id: 'known' }),
    rp('wrong', { profile_id: 'other' }), rp('unknown', { profile_id: null }),
    rp('conflict', { context_snapshot_id: 'conflict' }), rp('missing-snapshot', { context_snapshot_id: 'missing' }),
    rp('outside', { published_at: rw.to }), rp('before', { published_at: '2026-11-30T23:59:59Z' }),
    rp('other-campaign', { campaign_id: 'other' }), rp('wrong-platform', { platform: 'linkedin' }),
    rp('date-missing', { published_at: null }), rp('scheduled', { status: 'scheduled', published_at: null }),
  ], [{ id: 'known', profile_id: 'profile' }, { id: 'conflict', profile_id: 'other' }], [], rw);
  if (result.status !== 'ready') throw new Error('unexpected status');
  expect(result.gaps).toEqual({ attribution: 4, account: 1, publicationDate: 1, missingAccounts: 0 });
  expect(result.accounts[0]).toMatchObject({ published: 1, scheduled: 1, sources: [] });
  expect(result.accounts[1]).toMatchObject({ published: 0, sources: [] });
});

test('CV-02 leitura: legado e perfil não revisado não entram automaticamente', () => {
  expect(readCampaignEvidence({ ...rc, metadata: {} }, ra, [rp('a1')], [], [rm('a1')], rw)).toEqual({ status: 'review_required' });
  expect(readCampaignEvidence({ ...rc, profile_needs_review: true }, ra, [rp('a1')], [], [rm('a1')], rw)).toEqual({ status: 'review_required' });
});


import { evaluateObjective, previousEquivalent, followerSampleFromSnapshot,
  type ObjectiveScope, type ObjectiveRecord, type ObjectiveReconciliation, type ObjectiveWindow } from '../src/lib/campaign/cv02-objectives';
const ow: ObjectiveWindow = { from: '2026-12-01', to: '2026-12-08', asOf: '2026-12-12' };
const os: ObjectiveScope = { campaignId: 'c', profileId: 'profile', accountId: 'a', platform: 'instagram',
  objective: 'relationship', source: 'manual', criterionId: 'qualified-v1' };
const or = (id: string, overrides: Partial<ObjectiveRecord> = {}, s = os): ObjectiveRecord => ({
  ...s, eventId: id, entityId: id, eventDay: '2026-12-03', recordedDay: '2026-12-04',
  traceId: 'proof-' + id, state: 'qualified', confirmed: true, ...overrides,
});
const oc = (s = os, overrides: Partial<ObjectiveReconciliation> = {}): ObjectiveReconciliation => ({
  ...s, from: ow.from, to: ow.to, checkedDay: '2026-12-10', complete: true, receiptId: 'check-a', ...overrides,
});

test('CV-02 objetivo: zero exclusivamente após reconciliação explícita; revogação ou janela aberta impede zero', () => {
  expect(evaluateObjective(os, ow, {}, {count: 3}).count).toMatchObject({current: null, targetStatus: 'unknown'});
  expect(evaluateObjective(os, ow, {reconciliations: [oc()]}, {count: 3}).count).toMatchObject({current: 0, targetStatus: 'not_met'});
  expect(evaluateObjective(os, ow, {reconciliations: [oc(), oc(os, {complete:false, checkedDay:'2026-12-11'})]}).count.current).toBeNull();
  expect(evaluateObjective(os, {...ow, asOf:'2026-12-05'}, {reconciliations: [oc()]}).count.current).toBeNull();
  expect(evaluateObjective(os, ow, {records:[or('x', {eventDay:'invalid'})], reconciliations:[oc()]}).count.current).toBeNull();
});

test('CV-02 objetivo: autoridade e relacionamento contam pessoas qualificadas únicas, não mensagens ou curtidas', () => {
  const authority: ObjectiveScope = {...os, platform:'linkedin', objective:'linkedin_authority'};
  const rs = [or('1',{entityId:'person'},authority), or('2',{entityId:'person'},authority),
    or('3',{state:'rejected'},authority), or('4',{profileId:'other'},authority),
    or('5',{source:'different'},authority), or('6',{eventDay:ow.to},authority)];
  const partial = evaluateObjective(authority,ow,{records:rs});
  expect(partial.current.observedCount).toBe(1);
  expect(partial.count.current).toBeNull();
  const good = evaluateObjective(authority,ow,{records:rs,reconciliations:[oc(authority)]},{count:1});
  expect(good.count).toMatchObject({current:1,targetStatus:'met'});
  expect(good.interpretation).toBe('associated');
  const noTrace = evaluateObjective(authority,ow,{records:[...rs,or('7',{traceId:null},authority)],reconciliations:[oc(authority)]});
  expect(noTrace.current.ambiguous).toBe(1);
  expect(noTrace.count.current).toBeNull();
});

test('CV-02 objetivo: B2B só considera oportunidades aceitas únicas com cadeia verificável', () => {
  const b2b: ObjectiveScope = {...os, platform:'linkedin', objective:'b2b_opportunity', source:'crm'};
  const records = [or('a',{state:'accepted',entityId:'opp-1'},b2b), or('duplicate',{state:'accepted',entityId:'opp-1',traceId:'proof-a'},b2b),
    or('b',{state:'rejected'},b2b), or('c',{state:'accepted',campaignId:'other'},b2b)];
  expect(evaluateObjective(b2b,ow,{records,reconciliations:[oc(b2b)]}).count.current).toBe(1);
  expect(evaluateObjective(b2b,ow,{records:[...records,or('d',{state:'accepted',confirmed:false},b2b)],reconciliations:[oc(b2b)]}).count.current).toBeNull();
});

test('CV-02 objetivo: vendas deduplicadas, estorno e receita líquida, moeda e prova comercial', () => {
  const sales: ObjectiveScope = {...os, objective:'formation_sale', source:'orders', currency:'BRL'};
  const records = [or('p1',{state:'paid',revenueMinor:12000},sales),
    or('p1-duplicate',{entityId:'p1',state:'paid',revenueMinor:12000,traceId:'proof-p1'},sales),
    or('p2',{state:'paid',revenueMinor:20000},sales),
    or('p2-refund',{entityId:'p2',state:'refunded',revenueMinor:0,recordedDay:'2026-12-09'},sales),
    or('p3',{state:'paid',revenueMinor:5000},sales),
    or('p3-adjustment',{entityId:'p3',state:'paid',revenueMinor:3000,recordedDay:'2026-12-10'},sales),
    or('other-currency',{state:'paid',revenueMinor:90000,currency:'USD'},sales)];
  const result=evaluateObjective(sales,ow,{records,reconciliations:[oc(sales)]},{count:2,revenueMinor:15000});
  expect(result.count).toMatchObject({current:2,targetStatus:'met'});
  expect(result.revenue).toMatchObject({current:15000,targetStatus:'met'});
  const missing = evaluateObjective(sales,ow,{records:[...records,or('p4',{state:'paid',revenueMinor:null},sales)],reconciliations:[oc(sales)]});
  expect(missing.count.current).toBe(3);
  expect(missing.revenue?.current).toBeNull();
});

test('CV-02 objetivo: saldo compartilhado da conta, referência equivalente e nenhum ponto reconstruído', () => {
  const growth: ObjectiveScope = {...os, objective:'instagram_growth', source:'instagram_api'};
  const followers = [{account_id:'a',source:'instagram_api',date:'2026-11-24',followers:100},
    {account_id:'a',source:'instagram_api',date:ow.from,followers:110},
    {account_id:'a',source:'instagram_api',date:ow.to,followers:125}];
  expect(previousEquivalent(ow)).toEqual({from:'2026-11-24',to:ow.from,asOf:ow.asOf});
  const measured = evaluateObjective(growth,ow,{followers},{count:10},{from:'2026-11-24',to:ow.from});
  expect(measured.count).toMatchObject({current:15,reference:10,delta:5,targetStatus:'met'});
  expect(measured.current.attribution).toBe('account_only');
  expect(evaluateObjective({...growth,campaignId:'another'},ow,{followers}).count.current).toBe(15);
  expect(evaluateObjective(growth,ow,{followers},{},{from:'2026-11-25',to:ow.from}).count.reference).toBeNull();
  expect(evaluateObjective(growth,ow,{followers:followers.slice(2)}).count.current).toBeNull();
  expect(followerSampleFromSnapshot('a','instagram',{captured_at:'2026-12-08T01:00:00Z',profile:{followers_count:125}},'America/Sao_Paulo'))
    .toEqual({account_id:'a',source:'instagram_api',date:'2026-12-07',followers:125});
  expect(followerSampleFromSnapshot('a','instagram',{profile:{followers_count:125}},'America/Sao_Paulo')).toBeNull();
});


import { compareObservations, comparisonAge, type ComparableObservation, type ComparisonScope } from '../src/lib/campaign/cv02-comparison';
const cs: ComparisonScope = { campaignId:'c',profileId:'p',accountId:'a',platform:'instagram',
  current:{from:'2026-12-08T00:00:00Z',to:'2026-12-15T00:00:00Z'},
  reference:{from:'2026-12-01T00:00:00Z',to:'2026-12-08T00:00:00Z'},asOf:'2026-12-24T00:00:00Z'};
const co = (id:string, overrides:Partial<ComparableObservation> = {}):ComparableObservation => ({
  postId:id, originalId:id,campaignId:'c',profileId:'p',accountId:'a',platform:'instagram',
  format:'image',intent:'autoridade',source:'instagram_api',distribution:'organic',metric:'reach',
  publishedAt:'2026-12-09T00:00:00Z',capturedAt:'2026-12-13T00:00:00Z',value:10,...overrides,
});
const prevRows = (campaignId='c') => Array.from({length:5},(_,i)=>co('prev-'+i,
  {campaignId,publishedAt:'2026-12-02T00:00:00Z',capturedAt:'2026-12-06T00:00:00Z',value:0}));

test('CV-02 referência: equivalência, mediana, zero e deduplicação de original',()=>{
  const now=Array.from({length:5},(_,i)=>co('now-'+i,{value:10+i}));
  const report=compareObservations([...now,...prevRows(),co('duplicate',{originalId:'now-0',capturedAt:'2026-12-14T00:00:00Z',value:11})],cs);
  expect(report.groups).toHaveLength(1);
  expect(report.groups[0]).toMatchObject({currentSample:5,referenceSample:5,comparison:{current:12,reference:0,delta:12,relativePct:null}});
  expect(report.interpretation).toBe('observational');
  expect(compareObservations([...now.slice(1),...prevRows()],cs).groups[0].comparison.current).toBeNull();
  expect(compareObservations([...now,...prevRows().slice(1)],cs).groups[0].comparison.reference).toBeNull();
  expect(compareObservations([...now,...prevRows()],{...cs,reference:{from:'2026-12-02T00:00:00Z',to:'2026-12-08T00:00:00Z'}}).referenceEligible).toBe(false);
});

test('CV-02 referência: não mistura distribuição, intenção, conta, formato, fonte ou idade',()=>{
  const base=Array.from({length:5},(_,i)=>co('now-'+i));
  const extra=[co('paid',{distribution:'paid'}),co('other-intent',{intent:'presenca'}),
    co('other-source',{source:'manual'}),co('other-format',{format:'carousel'}),
    co('older',{capturedAt:'2026-12-18T00:00:00Z'}),co('unripe',{capturedAt:'2026-12-10T00:00:00Z'}),
    co('future',{capturedAt:'2026-12-25T00:00:00Z'}),co('unknown',{distribution:null}),
    co('missing',{value:null}),co('other-account',{accountId:'b'}),co('other-profile',{profileId:'x'})];
  const r=compareObservations([...base,...extra,...prevRows()],cs);
  const organic=r.groups.find(g=>g.currentSample===5)!;
  expect(organic.referenceSample).toBe(5);
  expect(r.groups.filter(g=>g.currentSample===1)).toHaveLength(5);
  expect(r.groups.filter(g=>g.currentSample===1).every(g=>g.comparison.reference===null && g.comparison.current===null)).toBe(true);
  expect(r.excluded.current).toBe(4);
  expect(comparisonAge(1,'story')).toBe('1–3d');
  expect(comparisonAge(1,'image')).toBeNull();
});

test('CV-02 referência: campanha anterior só se explicitamente revisada; conflitos não criam amostras',()=>{
  const now=Array.from({length:5},(_,i)=>co('now-'+i));
  expect(compareObservations([...now,...prevRows('legacy')],cs).groups[0].referenceSample).toBe(0);
  expect(compareObservations([...now,...prevRows('legacy')],{...cs,reviewedReferenceCampaignIds:['legacy']}).groups[0].referenceSample).toBe(5);
  const conflict=compareObservations([...now,co('conflict',{originalId:'now-0',value:999}),...prevRows()],cs);
  expect(conflict.conflicts.current).toBe(1);
  expect(conflict.groups[0].currentSample).toBe(4);
  expect(conflict.groups[0].comparison.current).toBeNull();
});

test('CV-02 referência: contraste só com pelo menos três observações por lado',()=>{
  const now=Array.from({length:6},(_,i)=>co('now-'+i,{variant:i<3?'storytelling':'concept',value:i<3?20:5}));
  const r=compareObservations(now,cs);
  expect(r.groups[0].contrasts).toHaveLength(2);
  expect(r.groups[0].contrasts.find(c=>c.variant==='storytelling')).toMatchObject({sample:3,peerSample:3,delta:15,interpretation:'observational'});
  expect(compareObservations(now.slice(0,5),cs).groups[0].contrasts).toEqual([]);
});


import { canReviewPerformance, cycleReadingWindow, reviewAdvice } from '../src/lib/campaign/cv02-review';

test('CV-02 revisão: campanha nova com perfil, legado e encerramento simples não entram',()=>{
  expect(canReviewPerformance({...rc,status:'active'})).toBe(true);
  expect(canReviewPerformance({...rc,status:'paused'})).toBe(true);
  expect(canReviewPerformance({...rc,status:'draft'})).toBe(false);
  expect(canReviewPerformance({...rc,status:'ended'})).toBe(false);
  expect(canReviewPerformance({...rc,status:'ended',metadata:{cv:1,cv_close:{mode:'simple'}}})).toBe(false);
  expect(canReviewPerformance({...rc,status:'ended',metadata:{cv:1,cv_close:{mode:'review'}}})).toBe(true);
  expect(canReviewPerformance({...rc,status:'active',metadata:{}})).toBe(false);
  expect(canReviewPerformance({...rc,status:'active',profile_needs_review:true})).toBe(false);
});

test('CV-02 revisão: fim inclusivo no fuso da operação, inclusive virada do mês',()=>{
  const converter=(value:string)=>new Date(value+'-03:00').toISOString();
  const w=cycleReadingWindow('2026-12-27','2026-12-31','2027-01-05T00:00:00Z',converter);
  expect(w).toEqual({from:'2026-12-27T03:00:00.000Z',to:'2027-01-01T03:00:00.000Z',asOf:'2027-01-05T00:00:00Z'});
  expect(()=>cycleReadingWindow('2026-02-30','2026-03-01',rw.asOf,converter)).toThrow();
  expect(()=>cycleReadingWindow('2026-12-05','2026-12-04',rw.asOf,converter)).toThrow();
});

test('CV-02 revisão: sem publicação, sem coleta, publicação recente e lacunas geram próximos passos distintos',()=>{
  const read=(posts:ReadingPost[],captures:CoverageCapture[]=[])=>{
    const r=readCampaignEvidence(rc,ra,posts,[],captures,rw);
    if(r.status!=='ready')throw Error('resultado inesperado');
    return reviewAdvice(r);
  };
  expect(read([])).toEqual(['no_publication']);
  expect(read([rp('a1')])).toEqual(['check_collection','define_objective']);
  expect(read([rp('new',{published_at:'2026-12-22T00:00:00Z'})])).toEqual(['wait_maturity','define_objective']);
  expect(read([rp('wrong',{profile_id:'other'})])).toEqual(['verify_attribution']);
  expect(read([rp('a1'),rp('a2')],[rm('a1'),rm('a2',{source:'manual'})])).toEqual(['check_collection','define_objective']);
  expect(read([rp('a1')],[rm('a1')])).toEqual(['define_objective']);
});


import { evaluatePersistedObjective, selectObjectiveVersion, type ObjectiveVersionRow,
  type PersistentObjectiveData, type FollowerPointRow, type ObjectiveEventRow, type ReconciliationRow } from '../src/lib/campaign/cv02-persistence';
const pv:ObjectiveVersionRow={id:'goal-1',user_id:'u1',campaign_id:'c',profile_id:'profile',account_id:'a',platform:'instagram',
  version:1,objective:'instagram_growth',source:'manual',criterion:'Saldo ao fim do ciclo',association_rule:'Conta compartilhada',
  timezone:'America/Sao_Paulo',effective_from:'2026-12-01',target_count:10,target_revenue_minor:null,currency:null};
const ps={userId:'u1',campaignId:'c',profileId:'profile',accountId:'a',platform:'instagram' as const};
const pf=(id:string,day:string,followers:number,overrides:Partial<FollowerPointRow>={}):FollowerPointRow=>({
  id,user_id:'u1',account_id:'a',source:'manual',sample_day:day,timezone:'America/Sao_Paulo',followers,evidence_ref:'receipt-'+id,...overrides
});
const pd=(overrides:Partial<PersistentObjectiveData>={}):PersistentObjectiveData=>({versions:[pv],followers:[],records:[],reconciliations:[],...overrides});

test('CV-02 persistência: versão explicitamente selecionada; versões futuras e outro dono são ignorados',()=>{
  const newer={...pv,id:'goal-2',version:2,effective_from:'2026-12-05'};
  const foreign={...pv,id:'foreign',version:5,user_id:'other'};
  expect(selectObjectiveVersion([pv,newer,foreign],ps,'2026-12-01')?.id).toBe('goal-1');
  expect(selectObjectiveVersion([pv,newer,foreign],ps,'2026-12-06')?.id).toBe('goal-2');
  expect(selectObjectiveVersion([pv,newer],{...ps,versionId:'goal-1'},'2026-12-06')?.id).toBe('goal-1');
  expect(selectObjectiveVersion([pv,{...pv,id:'conflicting'}],ps,'2026-12-01')).toBeNull();
  expect(evaluatePersistedObjective({...ps,profileId:'other'},ow,pd()).status).toBe('objective_missing');
});

test('CV-02 persistência: série da conta, mesma fonte e fuso, sem reconstrução de referência anterior à vigência',()=>{
  const followers=[pf('initial',ow.from,0),pf('final',ow.to,10),
    pf('other-source',ow.to,999,{source:'instagram_api'}),pf('other-zone',ow.to,999,{timezone:'UTC'}),
    pf('foreign',ow.to,999,{user_id:'u2'}),pf('other-account',ow.to,999,{account_id:'b'}),pf('no-proof',ow.to,999,{evidence_ref:''}),
    pf('old','2026-11-24',99)];
  const result=evaluatePersistedObjective(ps,ow,pd({followers}),{from:'2026-11-24',to:ow.from});
  if(result.status!=='ready')throw Error('resultado inesperado');
  expect(result.assessment.count).toMatchObject({current:10,reference:null,targetStatus:'met'});
  expect(result.assessment.current.attribution).toBe('account_only');
  const concurrent=evaluatePersistedObjective({...ps,campaignId:'c2'},ow,pd({versions:[{...pv,campaign_id:'c2',id:'c2-goal'}],followers}));
  if(concurrent.status!=='ready')throw Error('resultado inesperado');
  expect(concurrent.assessment.count.current).toBe(10);
  const conflicted=evaluatePersistedObjective(ps,ow,pd({followers:[...followers,pf('contradiction',ow.to,11)]}));
  if(conflicted.status!=='ready')throw Error('resultado inesperado');
  expect(conflicted.assessment.count.current).toBeNull();
});

test('CV-02 persistência: registros e reconciliações só da versão selecionada e do mesmo dono',()=>{
  const goal={...pv,objective:'relationship' as const,target_count:1};
  const record:ObjectiveEventRow={id:'r',user_id:'u1',objective_version_id:goal.id,event_key:'event',entity_key:'person',
    event_day:'2026-12-03',recorded_day:'2026-12-04',trace_ref:'receipt',state:'qualified',confirmed:true,revenue_minor:null};
  const recon:ReconciliationRow={id:'rec',user_id:'u1',objective_version_id:goal.id,period_from:ow.from,period_to:ow.to,
    checked_day:'2026-12-10',complete:true,receipt_ref:'receipt'};
  const records=[record,{...record,id:'other-version',objective_version_id:'goal-2',entity_key:'person2'},
    {...record,id:'other-user',user_id:'u2',entity_key:'person3'}];
  const missing=evaluatePersistedObjective(ps,ow,pd({versions:[goal],records,reconciliations:[{...recon,objective_version_id:'goal-2'}]}));
  if(missing.status!=='ready')throw Error('resultado inesperado');
  expect(missing.assessment.current.observedCount).toBe(1);
  expect(missing.assessment.count.current).toBeNull();
  const confirmed=evaluatePersistedObjective(ps,ow,pd({versions:[goal],records,reconciliations:[recon]}));
  if(confirmed.status!=='ready')throw Error('resultado inesperado');
  expect(confirmed.assessment.count).toMatchObject({current:1,targetStatus:'met'});
});


import { createCv02Store, type Cv02Transport, type ManualObjectiveDraft } from '../src/lib/campaign/cv02-store';
const sid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ss={userId:sid(1),campaignId:sid(2),profileId:sid(3),accountId:sid(4),platform:'instagram' as const};
const sv:ObjectiveVersionRow={...pv,id:sid(5),user_id:ss.userId,campaign_id:ss.campaignId,profile_id:ss.profileId,account_id:ss.accountId};
const sw:ObjectiveWindow={from:'2026-12-01',to:'2026-12-08',asOf:'2026-12-12'};
function memoryTransport(selectRows:(table:string,params:Record<string,string>)=>unknown[]=()=>[],fail=false){
  const calls:Array<{method:string;table:string;params?:Record<string,string>;row?:Record<string,unknown>}>=[];
  const transport:Cv02Transport={
    async select<T>(table:string,params:Record<string,string>={}):Promise<T[]>{
      calls.push({method:'GET',table,params});return selectRows(table,params) as T[];
    },
    async insert<T>(table:string,row:object):Promise<T[]>{
      calls.push({method:'INSERT',table,row:row as Record<string,unknown>});
      if(fail)throw new Error('network');
      return [{...row,user_id:ss.userId}] as T[];
    }
  };
  return {transport,calls};
}
const sd:ManualObjectiveDraft={id:sid(6),objective:'instagram_growth',criterion:'Saldo de seguidores',associationRule:'Conta compartilhada',
  timezone:'America/Sao_Paulo',effectiveFrom:'2026-12-12',targetCount:0,targetRevenueMinor:null};
const storeNow=()=>new Date('2026-12-13T01:00:00Z'); // 12/12, 22h em São Paulo

test('CV-02 API: portão ou sessão bloqueada implicam zero chamadas',async()=>{
  const m=memoryTransport();
  const disabled=createCv02Store({transport:m.transport,enabled:()=>false,userId:()=>ss.userId});
  await expect(disabled.load(ss,sw)).rejects.toThrow('não habilitado');
  await expect(disabled.createVersion(ss,sd)).rejects.toThrow('não habilitado');
  const wrong=createCv02Store({transport:m.transport,enabled:()=>true,userId:()=>sid(99)});
  await expect(wrong.load(ss,sw)).rejects.toThrow('Sessão inválida');
  expect(m.calls).toEqual([]);
});

test('CV-02 API: leitura paginada por conta, fonte e fuso da versão, sem consultas extra',async()=>{
  const points=Array.from({length:500},(_,i)=>({...pf(String(i),sw.from,100),user_id:ss.userId,account_id:ss.accountId}));
  const final={...pf('end',sw.to,110),user_id:ss.userId,account_id:ss.accountId};
  const m=memoryTransport((table,p)=>table==='cv02_objective_versions'?[sv]:
    table==='cv02_follower_samples'?(p.offset==='0'?points:[final]):[]);
  const store=createCv02Store({transport:m.transport,enabled:()=>true,userId:()=>ss.userId});
  const r=await store.load(ss,sw);
  if(r.status!=='ready')throw Error('resultado inesperado');
  expect(r.assessment.count.current).toBe(10);
  expect(m.calls.map(c=>c.table)).toEqual(['cv02_objective_versions','cv02_follower_samples','cv02_follower_samples']);
  expect(m.calls[0].params).toMatchObject({user_id:'eq.'+ss.userId,campaign_id:'eq.'+ss.campaignId,
    profile_id:'eq.'+ss.profileId,account_id:'eq.'+ss.accountId,platform:'eq.instagram'});
  expect(m.calls[1].params).toMatchObject({source:'eq.manual',timezone:'eq.America/Sao_Paulo',and:'(sample_day.gte.2026-12-01,sample_day.lte.2026-12-08)',limit:'500',offset:'0'});
  expect(m.calls[2].params?.offset).toBe('500');
});

test('CV-02 API: meta versionada sem gravar campos do servidor, ponto zero e restrição temporal',async()=>{
  const m=memoryTransport((table,p)=>table==='cv02_objective_versions'?(p.select==='version'?[{version:2}]:[sv]):[]);
  const store=createCv02Store({transport:m.transport,enabled:()=>true,userId:()=>ss.userId,now:storeNow});
  const goal=await store.createVersion(ss,sd);
  expect(goal.version).toBe(3);
  const write=m.calls.find(c=>c.method==='INSERT')!;
  expect(write.row).toMatchObject({source:'manual',target_count:0,version:3});
  expect(write.row).not.toHaveProperty('user_id');expect(write.row).not.toHaveProperty('created_at');
  const selected={...ss,versionId:sv.id};
  await store.recordFollower(selected,{id:sid(7),sampleDay:'2026-12-12',followers:0,evidenceRef:'registro-7'});
  expect(m.calls.filter(c=>c.method==='INSERT').at(-1)?.row).toMatchObject({followers:0,sample_day:'2026-12-12',source:'manual',account_id:ss.accountId});
  const before=m.calls.filter(c=>c.method==='INSERT').length;
  await expect(store.recordFollower(selected,{id:sid(8),sampleDay:'2026-12-13',followers:1,evidenceRef:'registro-8'})).rejects.toThrow('futuro');
  await expect(store.createVersion(ss,{...sd,effectiveFrom:'2026-12-11'})).rejects.toThrow('anterior');
  expect(m.calls.filter(c=>c.method==='INSERT')).toHaveLength(before);
});

test('CV-02 API: evento e reconciliação por versão manual, erro não repete escrita',async()=>{
  const sale:ObjectiveVersionRow={...sv,objective:'formation_sale',currency:'BRL',target_revenue_minor:100};
  const m=memoryTransport(()=>[sale]);
  const selected={...ss,versionId:sale.id};
  const store=createCv02Store({transport:m.transport,enabled:()=>true,userId:()=>ss.userId,now:storeNow});
  const ev={id:sid(9),eventKey:'event-9',entityKey:'order-9',eventDay:'2026-12-07',traceRef:'proof-9',state:'paid' as const,confirmed:true,revenueMinor:150};
  await store.recordEvent(selected,ev);
  await store.reconcile(selected,{id:sid(10),from:sw.from,to:sw.to,complete:true,receiptRef:'reconcile-9'});
  expect(m.calls.filter(c=>c.method==='INSERT').map(c=>c.table)).toEqual(['cv02_objective_records','cv02_reconciliations']);
  expect(m.calls.find(c=>c.table==='cv02_objective_records'&&c.method==='INSERT')?.row).toMatchObject({objective_version_id:sale.id,recorded_day:'2026-12-12',revenue_minor:150});
  await expect(store.recordEvent(selected,{...ev,state:'refunded',revenueMinor:150})).rejects.toThrow('incompatível');
  const other=memoryTransport(()=>[{...sale,source:'orders'}]);
  await expect(createCv02Store({transport:other.transport,enabled:()=>true,userId:()=>ss.userId,now:storeNow}).recordEvent(selected,ev)).rejects.toThrow('não aceita');
  expect(other.calls.filter(c=>c.method==='INSERT')).toHaveLength(0);
  const failure=memoryTransport(()=>[sale],true);
  await expect(createCv02Store({transport:failure.transport,enabled:()=>true,userId:()=>ss.userId,now:storeNow}).recordEvent(selected,ev)).rejects.toThrow('network');
  expect(failure.calls.filter(c=>c.method==='INSERT')).toHaveLength(1);
});


import { canObjectivePanel, cycleObjectiveWindow, evidenceFlag, deploymentEvidenceFlag, objectiveOptions, parseOptionalCount,parseOptionalMoney } from '../src/lib/campaign/cv02-ui';

test('CV-02 interface: portão desligado por padrão, elegibilidade e objetivos por canal',()=>{
  expect([undefined,false,true,'false','1','TRUE'].map(evidenceFlag)).toEqual([false,false,false,false,false,false]);
  expect(evidenceFlag('true')).toBe(true);
  expect(deploymentEvidenceFlag(undefined,'teste')).toBe(true);
  expect(deploymentEvidenceFlag('false','teste')).toBe(false);
  expect(deploymentEvidenceFlag(undefined,undefined)).toBe(false);
  expect(deploymentEvidenceFlag(undefined,'producao')).toBe(false);
  expect(canObjectivePanel({...rc,status:'draft'})).toBe(true);
  expect(canObjectivePanel({...rc,status:'ended',metadata:{cv:1,cv_close:{mode:'simple'}}})).toBe(false);
  expect(canObjectivePanel({...rc,status:'ended',metadata:{cv:1,cv_close:{mode:'review'}}})).toBe(true);
  expect(canObjectivePanel({...rc,status:'active',profile_needs_review:true})).toBe(false);
  expect(canObjectivePanel({...rc,status:'active',metadata:{}})).toBe(false);
  expect(objectiveOptions('instagram')).toContain('instagram_growth');
  expect(objectiveOptions('instagram')).not.toContain('linkedin_authority');
  expect(objectiveOptions('linkedin')).toContain('linkedin_authority');
  expect(objectiveOptions('linkedin')).not.toContain('instagram_growth');
  expect(objectiveOptions('facebook')).toEqual([]);
});

test('CV-02 interface: meta ausente não é zero; dinheiro em centavos e fim inclusivo do ciclo',()=>{
  expect(parseOptionalCount('')).toBeNull();
  expect(parseOptionalCount('0')).toBe(0);
  expect(parseOptionalCount('-4',true)).toBe(-4);
  expect(()=>parseOptionalCount('-1')).toThrow();
  expect(()=>parseOptionalCount('1,5')).toThrow();
  expect(parseOptionalMoney('')).toBeNull();
  expect(parseOptionalMoney('0')).toBe(0);
  expect(parseOptionalMoney('12,09')).toBe(1209);
  expect(parseOptionalMoney('12.9')).toBe(1290);
  expect(()=>parseOptionalMoney('1.234,50')).toThrow();
  expect(()=>parseOptionalMoney('-5')).toThrow();
  expect(cycleObjectiveWindow('2026-12-28','2026-12-31','2027-01-01')).toEqual({from:'2026-12-28',to:'2027-01-01',asOf:'2027-01-01'});
  expect(()=>cycleObjectiveWindow('2026-12-30','2026-12-28','2026-12-30')).toThrow();
});

import { buildReviewDecision, immediateSuccessor, suggestedDecision } from '../src/lib/campaign/cv02-handoff';
import type { Campaign, CampaignCycle } from '../src/types/campaign';
test('CV-02 decisão: lacuna gera coleta, escopo restrito ao sucessor, ids de entrada e zero preservados',async()=>{
  const m=memoryTransport((table)=>table==='cv02_objective_versions'?[sv]:table==='cv02_follower_samples'?[{...pf(sid(9),sw.from,0),user_id:ss.userId,account_id:ss.accountId}]:[]);
  const reading=await createCv02Store({transport:m.transport,enabled:()=>true,userId:()=>ss.userId}).load(ss,sw);
  if(reading.status!=='ready')throw Error('resultado inesperado');
  const c:Campaign={id:ss.campaignId,user_id:ss.userId,profile_id:ss.profileId,account_ids:[ss.accountId],metadata:{cv:1},status:'active',name:'E2E',type:'organica',cadence:{},created_at:'',updated_at:''};
  const source={id:sid(11),campaign_id:c.id,user_id:c.user_id,idx:1,start_date:sw.from,end_date:'2026-12-07',status:'done'} as CampaignCycle;
  const target={...source,id:sid(12),idx:2,start_date:sw.to,end_date:'2026-12-14',status:'not_started'} as CampaignCycle;
  expect(immediateSuccessor(c,source,[target])).toBe(target);
  expect(immediateSuccessor(c,source,[{...target,status:'planned'}])).toBeUndefined();
  expect(suggestedDecision(reading)).toBe('collect');
  const draft=buildReviewDecision(c,source,target,reading,'collect','Conferir segunda contagem.');
  expect(draft).toMatchObject({source_cycle_id:source.id,target_cycle_id:target.id,objective_version_id:sv.id,follower_ids:[sid(9)],decision:'collect',snapshot:{complete:false}});
  expect(draft).not.toHaveProperty('user_id');
  expect(()=>buildReviewDecision(c,source,target,reading,'test_adjustment','Ajuste')).toThrow('Complete');
  expect(()=>buildReviewDecision(c,source,{...target,idx:3},reading,'collect','Ajuste')).toThrow('indisponível');
});
