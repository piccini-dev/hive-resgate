import { svcHeaders } from './gemini.ts';
import { contributionText, belongsToHistoryBrand, balancedContribution, type ContributionPost, type ContributionUnit, type HistoryAttribution } from './memory-text.ts';
import { rankEditorialCandidates } from './editorial-intelligence.ts';

export interface HistoricalPost extends ContributionPost,HistoryAttribution{
  id:string;platform:string;format:string;content_id:string|null;plan_id:string|null;
  account_id:string|null;created_at:string;published_at:string|null;published_date:string|null;status:string;
  narrative_architecture:string|null;editorial_line_id:string|null;attributed_profile_id:string|null;
  metadata:Record<string,unknown>|null;text:string;
  acj_primary?:string|null; acj_snapshot?:Record<string,unknown>|null; acj_frozen_at?:string|null;
}
export async function readHistory<T>(path:string):Promise<T>{
  const response=await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1${path}`,{headers:svcHeaders()});
  if(!response.ok)throw new Error('Não foi possível consultar o histórico para diferenciar os posts. Tente novamente.');
  return response.json() as Promise<T>;
}
export async function historyPages<T>(path:string):Promise<T[]>{
  const rows:T[]=[];
  for(;;){
    const page=await readHistory<T[]>(path+'&limit=500&offset='+rows.length);
    rows.push(...page);
    if(page.length<500)return rows;
  }
}
const postFields='id,platform,format,title,caption,carousel_text,metadata,profile_id,context_snapshot_id,campaign_id,account_id,content_id,plan_id,created_at,published_at,published_date,status,narrative_architecture,editorial_line_id,acj_primary,acj_snapshot,acj_frozen_at';
export async function loadHistoricalPosts(userId:string,brandId:string,opts:{platform?:string;exclude?:string;cycleId?:string|null;includeDeliveries?:boolean}={}):Promise<HistoricalPost[]>{
  const status=opts.cycleId
    ? `or=(status.in.(approved,scheduled,published),and(cycle_id.eq.${opts.cycleId},status.in.(draft,pending_approval)))`
    : 'status=in.(approved,scheduled,published)';
  const [raw,members,campaignRows]=await Promise.all([
    historyPages<Omit<HistoricalPost,'text'|'attributed_profile_id'>>(`/user_posts?user_id=eq.${userId}&${status}&select=${postFields}&order=created_at.desc,id.asc${opts.platform?'&platform=eq.'+opts.platform:''}${opts.exclude?'&id=neq.'+opts.exclude:''}`),
    historyPages<{workspace_id:string}>(`/workspace_members?user_id=eq.${userId}&select=workspace_id&order=workspace_id.asc`),
    historyPages<{id:string;profile_id:string|null}>(`/campaigns?user_id=eq.${userId}&select=id,profile_id&order=id.asc`),
  ]);
  const brands=members.length?await historyPages<{id:string}>(`/brands?workspace_id=in.(${members.map(m=>m.workspace_id).join(',')})&status=eq.active&select=id&order=id.asc`):[];
  const profileIds=[...new Set([...raw.map(p=>p.profile_id),...campaignRows.map(c=>c.profile_id)].filter((id):id is string=>!!id))];
  const snapshotIds=[...new Set(raw.map(p=>p.context_snapshot_id).filter((id):id is string=>!!id))];
  const profiles=new Map<string,string>(), snapshots=new Map<string,string>(), snapshotProfiles=new Map<string,string>();
  for(let i=0;i<profileIds.length;i+=75){
    const ids=profileIds.slice(i,i+75);
    for(const p of await historyPages<{id:string;brand_id:string}>(`/communication_profiles?id=in.(${ids.join(',')})&select=id,brand_id&order=id.asc`))profiles.set(p.id,p.brand_id);
  }
  for(let i=0;i<snapshotIds.length;i+=75){
    const ids=snapshotIds.slice(i,i+75);
    for(const p of await historyPages<{id:string;brand_id:string;profile_id:string|null}>(`/context_snapshots?user_id=eq.${userId}&id=in.(${ids.join(',')})&select=id,brand_id,profile_id&order=id.asc`))if(p.brand_id){snapshots.set(p.id,p.brand_id);if(p.profile_id)snapshotProfiles.set(p.id,p.profile_id);}
  }
  const campaigns=new Map<string,string>();
  for(const c of campaignRows){const b=c.profile_id&&profiles.get(c.profile_id);if(b)campaigns.set(c.id,b);}
  const eligible=raw.filter(p=>(opts.includeDeliveries||!p.metadata?.delivery_of)&&belongsToHistoryBrand(p,brandId,profiles,campaigns,snapshots,brands.length===1?brands[0].id:null));
  const units=new Map<string,ContributionUnit[]>();
  for(let i=0;i<eligible.length;i+=75){
    const ids=eligible.slice(i,i+75).map(p=>p.id);
    for(const u of await historyPages<ContributionUnit&{post_id:string}>(`/post_units?user_id=eq.${userId}&post_id=in.(${ids.join(',')})&select=post_id,title,body,narration,subtitles&order=post_id.asc,position.asc,id.asc`)){
      const list=units.get(u.post_id)??[];list.push(u);units.set(u.post_id,list);
    }
  }
  const campaignProfiles=new Map(campaignRows.map(c=>[c.id,c.profile_id]));
  const eligibleById=new Map(eligible.map(p=>[p.id,p]));
  const profileOf=(p:typeof eligible[number])=>{
    const snap=p.context_snapshot_id?snapshotProfiles.get(p.context_snapshot_id):undefined;
    const camp=p.campaign_id?campaignProfiles.get(p.campaign_id):undefined;
    // Sem atribuição verificável não existe aprendizagem por perfil.
    return p.profile_id??(snap&&camp&&snap!==camp?null:snap??camp??null);
  };
  return eligible.map(p=>{
    const parent=typeof p.metadata?.delivery_of==='string'?eligibleById.get(p.metadata.delivery_of):undefined;
    const attributed=profileOf(p)??(parent?profileOf(parent):null);
    return {...p,attributed_profile_id:attributed,text:contributionText(p,units.get(p.id)??[])};
  });
}
// Recuperação barata em TODO o texto local disponível e alguns recentes, não
// só o início da legenda. A similaridade semântica existente complementa isso.
export function pertinentHistory(history:readonly HistoricalPost[],query:string,limits:{relevant:number;recent:number}){
  const valid=history.filter(p=>!p.metadata?.delivery_of&&p.text.trim());
  const ranked=rankEditorialCandidates(valid.map(p=>({id:p.id,title:p.title??'',text:p.text,original:p})),[{text:query,weight:1}],limits.relevant)
    .filter(r=>r.relevance>0).map(r=>r.candidate.original);
  const selected=new Map([...ranked,...valid.slice(0,limits.recent)].map(p=>[p.id,p]));
  return [...selected.values()].map(p=>({id:p.id,platform:p.platform,text:balancedContribution(p.text,2400)}));
}
