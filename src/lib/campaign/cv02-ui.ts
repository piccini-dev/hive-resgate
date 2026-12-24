import type { ObjectiveKind, ObjectiveWindow } from './cv02-objectives';
import { eligibleCampaign, type ReadingCampaign } from './cv02-reading';

export const OBJECTIVE_LABELS:Record<ObjectiveKind,string>={
  instagram_growth:'Crescimento no Instagram',linkedin_authority:'Autoridade no LinkedIn',
  relationship:'Relacionamento',b2b_opportunity:'Oportunidades B2B',formation_sale:'Venda de formação',
};
export const OBJECTIVE_INDICATORS:Record<ObjectiveKind,string>={
  instagram_growth:'Saldo de seguidores',linkedin_authority:'Interlocutores qualificados',
  relationship:'Interlocutores qualificados',b2b_opportunity:'Oportunidades aceitas',formation_sale:'Pedidos pagos líquidos de estornos',
};
export function objectiveOptions(platform:string):ObjectiveKind[]{
  if(platform==='instagram')return ['instagram_growth','relationship','b2b_opportunity','formation_sale'];
  if(platform==='linkedin')return ['linkedin_authority','relationship','b2b_opportunity','formation_sale'];
  return [];
}
export function canObjectivePanel(c:ReadingCampaign&{status:string}){
  const close=c.metadata?.cv_close as {mode?:string}|undefined;
  return eligibleCampaign(c)&&close?.mode!=='simple'&&(['draft','active','paused'].includes(c.status)
    ||(c.status==='ended'&&close?.mode==='review'));
}
const validDay=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function cycleObjectiveWindow(from:string,endInclusive:string,asOf:string):ObjectiveWindow{
  if(![from,endInclusive,asOf].every(validDay)||from>endInclusive||asOf<from)throw Error('Período inválido.');
  return {from,to:new Date(Date.parse(endInclusive)+86400000).toISOString().slice(0,10),asOf};
}
export function parseOptionalCount(value:string,allowNegative=false):number|null{
  const s=value.trim();if(!s)return null;
  if(!/^-?\d+$/.test(s))throw Error('Informe um número inteiro.');
  const n=Number(s);
  if(!Number.isSafeInteger(n)||(!allowNegative&&n<0))throw Error('Quantidade inválida.');
  return n;
}
export function parseOptionalMoney(value:string):number|null{
  const s=value.trim();if(!s)return null;
  if(!/^\d+(?:[.,]\d{1,2})?$/.test(s))throw Error('Use valor positivo com até duas casas decimais, sem separador de milhares.');
  const [a,b='']=s.replace(',','.').split('.');
  const n=Number(a)*100+Number(b.padEnd(2,'0'));
  if(!Number.isSafeInteger(n)||n<0)throw Error('Valor inválido.');
  return n;
}
export function evidenceFlag(raw:unknown):boolean{return raw==='true';}
// GitHub Pages de teste, já validado; configuração explícita sempre prevalece.
export function deploymentEvidenceFlag(raw:unknown,appEnv:unknown):boolean{
  return evidenceFlag(raw===undefined&&appEnv==='teste'?'true':raw);
}
