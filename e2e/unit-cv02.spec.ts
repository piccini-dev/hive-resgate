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
