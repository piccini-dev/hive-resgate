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