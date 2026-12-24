// Execute na raiz de uma cópia do projeto com Node 24 e --experimental-strip-types.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const {prepareOpportunity} = await import(pathToFileURL(resolve('supabase/functions/_shared/territory.ts')).href);
const input={
  profile:'Teste',identity:'Marca fictícia',
  sources:Array.from({length:6},(_,i)=>({id:'source-'+i,document_id:'doc-'+i%3,
    kind:['historia','conceito','pratica'][i%3],title:'Exemplo '+i,summary:'Resumo de exemplo '+i})),
  bases:[{id:'free-1',title:'Base disponível',thesis:'Primeira tese'}],
  comparison_only:[{title:'Segunda base em revisão',thesis:'Texto de comparação',pending:'Uma revisão em curso'}]
};
const answer=()=>({territory:{target:'B1',conflict:false,title:'Uma tese diferente da anterior',
  thesis:'A ideia tem desdobramentos distintos e aplicações práticas. '.repeat(7),
  distinction:'Uma contribuição suficientemente diferente e abrangente para os públicos do projeto de exemplo.',
  subthemes:['Primeiro tema','Segundo tema','Terceiro tema'].map((title,i)=>({title,ids:['S'+(i*2+1),'S'+(i*2+2)]})),
  applications:['Possibilidade inicial','Outra aplicação','Última aplicação']}});
const p=prepareOpportunity(input);
test('mantém a base bloqueada só para comparação',()=>{
  assert.deepEqual(JSON.parse(p.usr).comparison_only,input.comparison_only);
  assert.deepEqual(p.schema.properties.territory.properties.target.enum,['B1']);
  assert.ok(!p.usr.includes('free-1') && !p.usr.includes('source-0'));
});
test('mantém a correspondência exata das referências locais',()=>{
  const v=p.classify(answer());
  assert.equal(v.state,'proposed');
  assert.equal(v.proposal.target,'free-1');
  assert.deepEqual(v.proposal.ids,input.sources.map(x=>x.id));
});
test('não aceita alvo inexistente',()=>{
  const a=answer();a.territory.target='B2';
  assert.equal(p.classify(a).reason,'invalid_target');
});
test('bloqueia títulos em revisão mesmo com acento ou caixa diferentes',()=>{
  for(const title of ['SEGUNDA BASE EM REVISAO','Uma revisao em curso!']){
    const a=answer();a.territory.target=null;a.territory.title=title;
    assert.equal(p.classify(a).reason,'pending_title');
  }
});
test('sem alvo elegível permite criação distinta e abstenção',()=>{
  const z=prepareOpportunity({...input,bases:[]});
  assert.equal(z.classify(answer()).reason,'invalid_target');
  const a=answer();a.territory.target=null;
  assert.equal(z.classify(a).state,'proposed');
  for(const outcome of ['none','waiting']) assert.equal(z.classify({territory:null,outcome}).state,outcome);
});
test('rejeita referências de outro lote',()=>{
  const a=answer();a.territory.subthemes[0].ids[0]='S999';
  assert.equal(p.classify(a).reason,'source_ids');
});
test('preserva regras atuais da síntese ampla',()=>{
  const z=prepareOpportunity({...input,sources:input.sources.map(s=>({...s,kind:'conceito'}))});
  assert.equal(z.classify(answer()).reason,'source_diversity');
});
test('aceita a reserva antiga sem informação adicional',()=>{
  const z=prepareOpportunity({...input,comparison_only:undefined});
  assert.equal(z.classify(answer()).state,'proposed');
  assert.ok(!z.usr.includes('comparison_only'));
});
