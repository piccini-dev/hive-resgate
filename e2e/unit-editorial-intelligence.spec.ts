import { test, expect } from '@playwright/test';
import { editorialTerms, rankEditorialCandidates } from '../supabase/functions/_shared/editorial-intelligence';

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
