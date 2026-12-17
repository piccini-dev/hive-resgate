// Evidência observacional, calculada sem chamadas de IA nem promoção para metodologia.
// Compara somente peças maduras, do mesmo perfil, conta, rede, formato e janela de captura.
export interface PerformancePost {
  id:string;attributed_profile_id:string|null;account_id:string|null;platform:string;format:string;
  status:string;published_at:string|null;published_date:string|null;
  content_id:string|null;editorial_line_id:string|null;narrative_architecture:string|null;metadata?:Record<string,unknown>|null;
}
export interface MetricCapture {
  post_id:string;account_id:string|null;source:string|null;captured_at:string;
  reach?:number|null;impressions?:number|null;likes?:number|null;comments?:number|null;saves?:number|null;shares?:number|null;
}
const metrics=['reach','impressions','likes','comments','saves','shares'] as const;
type MetricName=typeof metrics[number];
const valid=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
function ageBand(days:number,format:string):string|null{
  if(!Number.isFinite(days)||days<(format==='story'?1:3))return null;
  if(days<3)return '1–3d';
  if(days<7)return '3–7d';
  if(days<14)return '7–14d';
  if(days<30)return '14–30d';
  if(days<90)return '30–90d';
  return '90d+';
}
const median=(xs:number[])=>{const a=[...xs].sort((x,y)=>x-y);const i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const rounded=(n:number)=>Math.round(n*100)/100;
interface Observation{post:PerformancePost;value:number;metric:string;account:string;platform:string;format:string;age:string;source:string}
export interface PerformanceEvidence{
  coverage:{published:number;unattributed:number;profile_posts:number;account_posts:number;mature_measured:number;comparable_groups:number};
  patterns:Array<{dimension:string;value:string;platform:string;account_id:string;format:string;maturity:string;source:string;metric:string;sample:number;comparison_sample:number;median:number;comparison_median:number;direction:'above'|'below'}>;
  baselines:Array<{platform:string;account_id:string;format:string;maturity:string;source:string;metric:string;sample:number;median:number}>;
}
export function performanceEvidence(posts:readonly PerformancePost[],captures:readonly MetricCapture[],profileId:string,accountIds:readonly string[]=[]):PerformanceEvidence{
  const published=posts.filter(p=>p.status==='published');
  const scoped=published.filter(p=>p.attributed_profile_id===profileId);
  const accounted=scoped.filter(p=>p.account_id&&(!accountIds.length||accountIds.includes(p.account_id)));
  const byId=new Map(accounted.map(p=>[p.id,p]));
  // Capturas com perfil/conta indefinidos ou obtidas antes da maturação não viram zero.
  const latest=new Map<string,{post:PerformancePost;capture:MetricCapture;age:string}>();
  for(const c of captures){
    const p=byId.get(c.post_id);
    if(!p||!c.account_id||p.account_id!==c.account_id||!c.source)continue;
    const publishedAt=Date.parse(p.published_at??p.published_date??'');
    const time=Date.parse(c.captured_at);
    const age=ageBand((time-publishedAt)/86400000,p.format);
    if(!age||!metrics.some(m=>valid(c[m])))continue;
    // Entregas para contas diferentes são observações distintas; duplicata do
    // mesmo original/conta em dois registros não aumenta a amostra.
    const delivery=typeof p.metadata?.delivery_of==='string'?p.metadata.delivery_of:p.id;
    const key=delivery+'|'+c.account_id;
    const prev=latest.get(key);
    if(!prev||time>Date.parse(prev.capture.captured_at))latest.set(key,{post:p,capture:c,age});
  }
  const groups=new Map<string,Observation[]>();
  for(const {post,capture,age} of latest.values()){
    for(const name of metrics){
      const x=capture[name];
      if(!valid(x))continue;
      // O alcance/interações por 100 alcançados são métricas separadas.
      // LinkedIn sem alcance mantém contagem observada; não cria taxa fictícia.
      const perReach=name!=='reach'&&name!=='impressions'&&valid(capture.reach)&&capture.reach>0;
      const metric=perReach?name+'_por_100_alcancados':name;
      const row:Observation={post,value:perReach?100*x/capture.reach!:x,metric,account:capture.account_id!,platform:post.platform,format:post.format,age,source:capture.source!};
      const key=JSON.stringify([row.account,row.platform,row.format,row.age,row.source,row.metric]);
      const list=groups.get(key)??[];list.push(row);groups.set(key,list);
    }
  }
  const baselines:PerformanceEvidence['baselines']=[],patterns:PerformanceEvidence['patterns']=[];
  const dimensions=[['conteudo_mae','content_id'],['editoria','editorial_line_id'],['arquitetura','narrative_architecture']] as const;
  for(const rows of groups.values()){
    if(rows.length<5)continue;
    const {platform,account,format,age,source,metric}=rows[0];
    baselines.push({platform,account_id:account,format,maturity:age,source,metric,sample:rows.length,median:rounded(median(rows.map(r=>r.value)))});
    for(const [dimension,field] of dimensions){
      const values=[...new Set(rows.map(r=>r.post[field]).filter((x):x is string=>!!x))];
      for(const value of values){
        const subset=rows.filter(r=>r.post[field]===value);
        // Sem grupo de referência independente não há evidência de efeito.
        const peers=rows.filter(r=>r.post[field]&&r.post[field]!==value);
        if(subset.length<3||peers.length<3)continue;
        const a=median(subset.map(r=>r.value)),b=median(peers.map(r=>r.value));
        if(Math.abs(a-b)<Math.max(1,.25*b))continue;
        patterns.push({dimension,value,platform,account_id:account,format,maturity:age,source,metric,sample:subset.length,comparison_sample:peers.length,median:rounded(a),comparison_median:rounded(b),direction:a>b?'above':'below'});
      }
    }
  }
  // Limita o prompt; prioriza evidência de amostras maiores e mantém observações
  // favoráveis e desfavoráveis. O modelo deve tratar todas como hipóteses.
  const order=(a:PerformanceEvidence['patterns'][number],b:PerformanceEvidence['patterns'][number])=>Math.min(b.sample,b.comparison_sample)-Math.min(a.sample,a.comparison_sample)||Math.abs(b.median-b.comparison_median)-Math.abs(a.median-a.comparison_median);
  const top=[...patterns.filter(p=>p.direction==='above').sort(order).slice(0,8),...patterns.filter(p=>p.direction==='below').sort(order).slice(0,8)];
  return {coverage:{published:published.length,unattributed:published.filter(p=>!p.attributed_profile_id).length,profile_posts:scoped.length,account_posts:accounted.length,mature_measured:latest.size,comparable_groups:baselines.length},
    patterns:top,baselines:baselines.sort((a,b)=>b.sample-a.sample).slice(0,30)};
}
