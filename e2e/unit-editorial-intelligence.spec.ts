import { test, expect } from '@playwright/test';
import { editorialTerms, leastUsed, pickCalibrationSource, rankEditorialCandidates } from '../supabase/functions/_shared/editorial-intelligence';
import { calibrationBrief } from '../src/lib/identity/calibration';
import type { Calibration } from '../src/types';

const stock=[
  {id:'auto',title:'Autonomia e responsabilidade',text:'autonomia das equipes',recortes:[{id:'a1',title:'Autonomia sem direção',text:'dispersão'},{id:'a2',title:'Delegar decisões',text:'autonomia'}]},
  {id:'conf',title:'Confiança e conflito',text:'conversas difíceis',recortes:[{id:'c1',title:'Conflito evitado',text:'silêncio nas reuniões'}]},
  {id:'vazio',title:'Sem material',text:'autonomia',recortes:[]},
];
test('calibração: sem tema, a mãe já testada cede lugar e o recorte usado não volta',()=>{
  const signals=[{text:'autonomia das equipes',weight:3}];
  expect(pickCalibrationSource(stock,signals,[],false)).toMatchObject({mother:{id:'auto'},recorte:{id:'a1'}});
  // A instrução "não repita autonomia" não participa: quem afasta a repetição é o uso registrado.
  expect(pickCalibrationSource(stock,signals,[{content_id:'auto',discovery_id:'a1'}],false)).toMatchObject({mother:{id:'conf'},recorte:{id:'c1'}});
  expect(pickCalibrationSource(stock,signals,[{content_id:'auto',discovery_id:'a1'},{content_id:'conf',discovery_id:'c1'}],false)).toMatchObject({mother:{id:'auto'},recorte:{id:'a2'}});
  expect(pickCalibrationSource(stock,signals,[{discovery_id:'a1'},{discovery_id:'a2'},{discovery_id:'c1'}],false)).toBeNull();
});
test('calibração: tema pedido pelo produtor decide a mãe, com outro recorte',()=>{
  const pick=pickCalibrationSource(stock,[{text:'autonomia',weight:5}],[{content_id:'auto',discovery_id:'a1'}],true);
  expect(pick).toMatchObject({mother:{id:'auto'},recorte:{id:'a2'}});
});
test('calibração: a ACJ menos experimentada é a próxima, na ordem das habilitadas',()=>{
  expect(leastUsed(['ACJ-01','ACJ-03'],[])).toBe('ACJ-01');
  expect(leastUsed(['ACJ-01','ACJ-03'],['ACJ-01',null])).toBe('ACJ-03');
  expect(leastUsed(['ACJ-01','ACJ-03'],['ACJ-01','ACJ-03','ACJ-03'])).toBe('ACJ-01');
  expect(leastUsed([],['ACJ-01'])).toBeNull();
});
test('calibração: situações de configurações anteriores continuam na lista do que evitar; as lições, não',()=>{
  const row=(id:string,quote:string,lesson?:string)=>({id,profile_ref:'p',profile_name:'P',editorial_slug:'e',theme:'',sample:{quote,caption:''},at:'2026-12-18',feedback:lesson?{learn:true,lesson}:undefined}) as Calibration;
  const old=row('1','Autonomia sem direção vira dispersão','Lição da configuração antiga'), current=row('2','Conflito evitado custa caro','Comece pela decisão concreta');
  const brief=calibrationBrief([current],'',undefined,[old,current]);
  expect(brief).toContain('Autonomia sem direção vira dispersão');
  expect(brief).toContain('Comece pela decisão concreta');
  expect(brief).not.toContain('Lição da configuração antiga');
});


test('objetivo e recortes relevantes vencem volume de material livre',()=>{
  const abundant={id:'a',title:'Gestão financeira',text:'orçamentos',material:Array(100).fill('planilhas e controles'),used:0};
  const relevant={id:'b',title:'Vida organizacional',text:'sistemas',material:['Escuta e confiança para conflitos'],used:8};
  const result=rankEditorialCandidates([abundant,relevant],[{text:'confiança e conflitos',weight:4}],1);
  expect(result[0].candidate.id).toBe('b');
  expect(result[0].relevance).toBeGreaterThan(0);
});

test('exploração limitada de acervo subutilizado não elimina a melhor aderência',()=>{
  const items=[
    {id:'a',title:'Confiança e diálogo',text:'conflitos',used:12},
    {id:'b',title:'Confiança',text:'diálogo',used:8},
    {id:'c',title:'Orçamento',text:'controles',used:9},
    {id:'d',title:'Transformação',text:'mudanças',used:0},
  ];
  const result=rankEditorialCandidates(items,[{text:'confiança diálogo conflitos',weight:4}],2,1);
  expect(result.map(r=>r.candidate.id)).toEqual(['a','d']);
  expect(result.map(r=>r.exploration)).toEqual([false,true]);
  expect(rankEditorialCandidates(items,[],0,5)).toEqual([]);
});

test('acentos normalizados e termo repetido não cria peso extra',()=>{
  expect(editorialTerms('CONFIANÇA confiança')).toEqual(['confianca']);
  const a={id:'a',title:'Confiança',text:''};
  const b={id:'b',title:'Confiança confiança confiança',text:''};
  const ranked=rankEditorialCandidates([b,a],[{text:'confiança',weight:4}],2);
  expect(ranked.map(r=>r.candidate.id)).toEqual(['a','b']);
  expect(ranked[0].relevance).toBe(ranked[1].relevance);
});

import { balancedContribution, belongsToHistoryBrand, contributionText } from '../supabase/functions/_shared/memory-text';

test('memória preserva argumento e conclusão do roteiro, narração e legenda',()=>{
  const text=contributionText({title:'Post importado',caption:'Legenda #lideranca'},[{title:'Capa',body:'Argumento original',narration:'Uma explicação oral',subtitles:'Uma explicação oral'},{body:'Conclusão concreta'}]);
  expect(text).toContain('Conclusão concreta');
  expect(text).toContain('Uma explicação oral');
  expect(text.match(/Uma explicação oral/g)?.length).toBe(1);
  expect(text).not.toContain('Post importado');
  expect(text).not.toContain('#lideranca');
  const long='ABERTURA '+('a'.repeat(200))+'CENTRO'+('b'.repeat(200))+' CONCLUSÃO';
  const short=balancedContribution(long,100);
  expect(short.length).toBeLessThanOrEqual(100);
  expect(short).toContain('ABERTURA');
  expect(short).toContain('CONCLUSÃO');
});

test('histórico sem atribuição não mistura marcas e conflito explícito não vira evidência',()=>{
  const profiles=new Map([['academy','bee'],['consulting','bee'],['other','outra']]);
  const campaigns=new Map([['c','bee'],['x','outra']]);
  const snapshots=new Map([['s','bee']]);
  const belongs=(p:Parameters<typeof belongsToHistoryBrand>[0],sole:string|null=null)=>belongsToHistoryBrand(p,'bee',profiles,campaigns,snapshots,sole);
  expect(belongs({profile_id:'academy'})).toBe(true);
  expect(belongs({profile_id:'consulting'})).toBe(true);
  expect(belongs({profile_id:'other'})).toBe(false);
  expect(belongs({profile_id:'academy',campaign_id:'x'})).toBe(false);
  expect(belongs({context_snapshot_id:'s'})).toBe(true);
  expect(belongs({},null)).toBe(false);
  expect(belongs({},'bee')).toBe(true);
  expect(belongs({profile_id:'unknown'},'bee')).toBe(false);
});

import { performanceEvidence, recordedRecorteAcj, type PerformancePost, type MetricCapture } from '../supabase/functions/_shared/production-performance';

const published=(id:string,over:Partial<PerformancePost>={}):PerformancePost=>({
  id,attributed_profile_id:'academy',account_id:'ig-a',platform:'instagram',format:'carousel',status:'published',
  published_at:'2026-12-01T12:00:00Z',published_date:null,content_id:null,editorial_line_id:null,narrative_architecture:null,...over,
});
const captured=(id:string,over:Partial<MetricCapture>={}):MetricCapture=>({
  post_id:id,account_id:'ig-a',source:'api',captured_at:'2026-12-05T12:00:00Z',reach:100,likes:1,...over,
});

test('desempenho: grupo comparável tem mediana e padrões, não confunde falta de dado com zero',()=>{
  const posts=[...Array.from({length:3},(_,i)=>published('a'+i,{content_id:'A'})),...Array.from({length:3},(_,i)=>published('b'+i,{content_id:'B'}))];
  const captures=posts.map(p=>captured(p.id,{likes:p.content_id==='A'?8:1,comments:null}));
  const result=performanceEvidence(posts,captures,'academy');
  expect(result.coverage.mature_measured).toBe(6);
  expect(result.patterns).toEqual(expect.arrayContaining([expect.objectContaining({dimension:'conteudo_mae',value:'A',direction:'above',sample:3,comparison_sample:3,median:8,metric:'likes_por_100_alcancados'})]));
  expect(result.baselines.some(b=>b.metric.includes('comments'))).toBe(false);
  expect(result.baselines.find(b=>b.metric==='likes_por_100_alcancados')?.median).toBe(4.5);
});

test('desempenho: não usa outro perfil, conta, capturas prematuras ou entrega duplicada',()=>{
  const posts=[
    published('a'),published('b',{attributed_profile_id:'consulting'}),published('c',{attributed_profile_id:null}),
    published('d',{account_id:'ig-b'}),published('e'),published('rep',{metadata:{delivery_of:'a'}}),
  ];
  const obs=[captured('a'),captured('b'),captured('c'),captured('d',{account_id:'ig-b'}),captured('e',{captured_at:'2026-12-02T12:00:00Z'}),captured('rep')];
  const result=performanceEvidence(posts,obs,'academy',['ig-a']);
  expect(result.coverage.unattributed).toBe(1);
  expect(result.coverage.profile_posts).toBe(4);
  expect(result.coverage.mature_measured).toBe(1);
  expect(result.patterns).toEqual([]);
  expect(result.baselines).toEqual([]);
});

test('desempenho: LinkedIn sem alcance usa contagens, últimas capturas válidas e zero observado',()=>{
  const posts=Array.from({length:5},(_,i)=>published('li'+i,{account_id:'li-a',platform:'linkedin',format:'image'}));
  const obs=posts.flatMap(p=>[captured(p.id,{account_id:'li-a',reach:null,likes:4}),captured(p.id,{account_id:'li-a',reach:null,likes:0,captured_at:'2026-12-06T12:00:00Z'})]);
  const result=performanceEvidence(posts,obs,'academy',['li-a']);
  expect(result.baselines).toEqual([expect.objectContaining({metric:'likes',median:0,sample:5,platform:'linkedin'})]);
  expect(result.patterns).toEqual([]);
});

test('ACJ aprende somente de intenção de recorte congelada e de pares comparáveis',()=>{
  const tagged=(id:string,acj:string,over:Partial<PerformancePost>={})=>published(id,{
    plan_id:'plan-'+id,acj_primary:acj,acj_snapshot:{plan_id:'plan-'+id,acj_primary:acj},acj_frozen_at:'2026-12-01T12:00:00Z',...over,
  });
  const posts=[...Array.from({length:3},(_,i)=>tagged('a'+i,'ACJ-02')),...Array.from({length:3},(_,i)=>tagged('b'+i,'ACJ-04')),
    tagged('old','ACJ-01',{acj_snapshot:{contract_id:'mae',acj_primary:'ACJ-01'}}),
    tagged('draft','ACJ-02',{acj_frozen_at:null}),tagged('foreign','ACJ-02',{attributed_profile_id:'consulting'})];
  expect(recordedRecorteAcj(posts[6])).toBeNull();
  expect(recordedRecorteAcj(posts[7])).toBeNull();
  const evidence=performanceEvidence(posts,posts.map(p=>captured(p.id,{comments:p.id.startsWith('a')?8:1})),'academy');
  expect(evidence.coverage.recorte_acj_posts).toBe(6);
  expect(evidence.coverage.recorte_acj_mature_measured).toBe(6);
  expect(evidence.patterns).toEqual(expect.arrayContaining([expect.objectContaining({dimension:'acj',value:'ACJ-02',direction:'above',sample:3,comparison_sample:3,metric:'comments_por_100_alcancados'})]));
  expect(evidence.patterns.some(p=>p.dimension==='acj'&&p.value==='ACJ-01')).toBe(false);
});
