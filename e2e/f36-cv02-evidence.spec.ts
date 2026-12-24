import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { cleanupE2EData, seed, sql } from './helpers/admin';
import { e2eUser } from './helpers/env';
import { seedAccounts, seedCampaign, seedIdentityBrand } from './helpers/fixtures';
import { createTenant, deleteTenant, loginAs, type Tenant } from './helpers/tenant';
import { testTargets } from './helpers/target';

// Exclusivamente Supabase descartável. O fluxo hospedado nunca executa este spec.
test.describe('CV-02 · evidência real e isolamento', () => {
  test.skip(!testTargets().local, 'CV-02: somente ambiente descartável');
  let other: Tenant | undefined;
  test.beforeEach(async () => { await cleanupE2EData(); });
  test.afterEach(async () => {
    try { await deleteTenant(other); } finally { other=undefined; await cleanupE2EData(); }
  });
  async function fixture(){
    const {id:userId}=e2eUser();
    const {instagram,linkedin}=await seedAccounts();
    const identity=await seedIdentityBrand();
    const {id,cycleIds}=await seedCampaign({weeks:1,accountIds:[instagram]});
    const [dates]=await sql<{today:string;previous:string}>(`select (now() at time zone 'America/Sao_Paulo')::date::text today, ((now() at time zone 'America/Sao_Paulo')::date-7)::text previous`);
    await sql(`update campaigns set profile_id='${identity.profileA}',profile_version=1,profile_needs_review=false,metadata='{"cv":1}',start_date='${dates.today}',end_date='${dates.today}'::date+6 where id='${id}' and user_id='${userId}';
      update campaign_cycles set start_date='${dates.today}',end_date='${dates.today}'::date+6 where id='${cycleIds[0]}' and user_id='${userId}'`);
    return {userId,instagram,linkedin,profileId:identity.profileA,campaignId:id,...dates};
  }

  test('UI grava meta zero e contagem zero; um único ponto não comprova saldo, inclusive após reload', async ({page})=>{
    const f=await fixture();
    await page.goto('/campanhas/'+f.campaignId);
    const panel=page.getByTestId('cv02-objective');
    await expect(panel).toBeVisible();
    await panel.getByRole('button',{name:'Consultar e configurar objetivo'}).click();
    await expect(panel.getByText('Nenhum objetivo registrado para esta conta.')).toBeVisible();
    await panel.getByRole('button',{name:'Novo objetivo / versão'}).click();
    await panel.getByLabel('Critério verificável').fill('Saldo observado na conta');
    await panel.getByLabel('Regra de associação à campanha').fill('Sem atribuição exclusiva');
    await panel.getByLabel('Meta: Saldo de seguidores (opcional)').fill('0');
    await panel.getByRole('button',{name:'Registrar objetivo'}).click();
    await expect(panel.getByText('Nova versão do objetivo registrada.')).toBeVisible();
    await panel.getByRole('button',{name:'Registrar contagem de seguidores'}).click();
    await panel.getByLabel('Seguidores da conta').fill('0');
    await panel.getByLabel('Referência da evidência (identificador opaco)').fill('e2e-zero');
    await panel.getByRole('button',{name:'Registrar',exact:true}).click();
    await expect(panel.getByText('Evidência registrada.',{exact:false})).toBeVisible();
    await page.reload();
    await page.getByRole('button',{name:'Planejar próximo ciclo'}).click();
    await expect(page.getByTestId('cycle-row')).toHaveCount(2);
    await panel.getByRole('button',{name:'Consultar e configurar objetivo'}).click();
    await expect(panel.getByText('Saldo observado na conta')).toBeVisible();
    await panel.getByRole('button',{name:'Avaliar objetivo do ciclo 1'}).click();
    await expect(panel.getByText('Meta ou resultado inconclusivo.')).toBeVisible();
    await expect(panel.getByText('Não comprovado',{exact:true})).toHaveCount(2);
    const goals=await sql<{target_count:number}>(`select target_count::int from cv02_objective_versions where user_id='${f.userId}'`);
    const followers=await sql<{followers:number}>(`select followers::int from cv02_follower_samples where user_id='${f.userId}'`);
    expect(goals).toEqual([{target_count:0}]);expect(followers).toEqual([{followers:0}]);
    const decision=panel.getByTestId('cv02-next-cycle-decision');
    await expect(decision.getByLabel('Orientação')).toHaveValue('collect');
    await expect(decision.getByRole('option',{name:'Testar um ajuste de estratégia'})).toHaveCount(0);
    await decision.getByLabel('O que levar ao próximo ciclo e por quê?').fill('Obter a segunda contagem; nenhum saldo comprovado.');
    await decision.getByRole('button',{name:'Confirmar decisão para o próximo ciclo'}).click();
    await expect(decision.getByText('Decisão registrada: Corrigir ou completar a medição')).toBeVisible();
    const [link]=await sql<{target_cycle_id:string;decision:string;follower_ids:string[]}>(`select target_cycle_id,decision,follower_ids from cv02_plan_decisions where user_id='${f.userId}'`);
    expect(link.decision).toBe('collect');expect(link.follower_ids).toHaveLength(1);
    await page.goto('/producao?campaign='+f.campaignId+'&cycle='+link.target_cycle_id);
    await expect(page.getByTestId('cv02-plan-context')).toContainText('Obter a segunda contagem; nenhum saldo comprovado.');
    const u=e2eUser(),owner=await loginAs(u.email,u.password);
    other=await createTenant(randomUUID().slice(0,8));
    const own=await owner.rest<Array<Record<string,unknown>>>('/cv02_plan_decisions?select=*');
    expect(own.status).toBe(200);expect(own.data).toHaveLength(1);
    const {id,user_id,created_at,...draft}=own.data[0];
    const foreign=await other.rest<unknown[]>('/cv02_plan_decisions?select=id');
    expect(foreign.status).toBe(200);expect(foreign.data).toEqual([]);
    const post=(user:Tenant,body:object)=>user.rest('/cv02_plan_decisions',{method:'POST',body:JSON.stringify(body)});
    expect((await post(other,draft)).status).toBe(403);
    expect((await post(owner,{...draft,source_cycle_id:randomUUID()})).status).toBe(403);
    expect((await post(owner,{...draft,follower_ids:[randomUUID()]})).status).toBe(403);
    expect((await owner.rest('/cv02_plan_decisions?id=eq.'+id,{method:'PATCH',body:JSON.stringify({rationale:'Alteração não permitida'})})).status).toBe(403);
    expect((await owner.rest('/cv02_plan_decisions?id=eq.'+id,{method:'DELETE'})).status).toBe(403);
  });

  test('Data API usa JWT real; dono do servidor, evento e revisão, sem acesso cruzado ou mutações',async()=>{
    const f=await fixture();
    const u=e2eUser(),owner=await loginAs(u.email,u.password);
    expect(owner.id).toBe(f.userId);
    other=await createTenant(randomUUID().slice(0,8));
    const v={id:randomUUID(),campaign_id:f.campaignId,profile_id:f.profileId,account_id:f.instagram,
      platform:'instagram',version:1,objective:'instagram_growth',source:'manual',
      criterion:'E2E',association_rule:'E2E',timezone:'America/Sao_Paulo',effective_from:f.today,target_count:0};
    const post=(user:Tenant,table:string,body:object)=>user.rest<Array<Record<string,unknown>>>('/'+table,
      {method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(body)});
    const denied=async(p:Promise<{status:number}>)=>expect((await p).status).toBe(403);
    const created=await post(owner,'cv02_objective_versions',v);
    expect(created.status).toBe(201);expect(created.data[0]).toMatchObject({id:v.id,user_id:f.userId,target_count:0});
    await denied(post(owner,'cv02_objective_versions',{...v,id:randomUUID(),version:2,account_id:f.linkedin,platform:'linkedin',objective:'relationship'}));
    await denied(post(owner,'cv02_objective_versions',{...v,id:randomUUID(),version:2,effective_from:f.previous}));
    await denied(post(other,'cv02_objective_versions',{...v,id:randomUUID(),version:2}));
    const point={account_id:f.instagram,source:'manual',sample_day:f.today,timezone:v.timezone,followers:0,evidence_ref:'e2e-zero'};
    const p=await post(owner,'cv02_follower_samples',point);
    expect(p.status).toBe(201);expect(p.data[0]).toMatchObject({followers:0,user_id:f.userId});
    await denied(post(owner,'cv02_follower_samples',{...point,source:'instagram_api',followers:30}));
    await denied(post(owner,'cv02_follower_samples',{...point,user_id:f.userId,followers:30}));
    await denied(post(other,'cv02_follower_samples',{...point,followers:30}));
    // Versão histórica fictícia, preparada pelo administrador LOCAL para janela já encerrada.
    const historic=await seed('cv02_objective_versions',{...v,id:randomUUID(),version:2,objective:'relationship',effective_from:f.previous});
    const event={objective_version_id:historic,event_key:'event-e2e',entity_key:'entity-e2e',event_day:f.previous,
      recorded_day:f.today,trace_ref:'e2e-verified',state:'qualified',confirmed:true};
    const ev=await post(owner,'cv02_objective_records',event);
    expect(ev.status).toBe(201);expect(ev.data[0]).toMatchObject({user_id:f.userId,confirmed:true});
    const reconciliation={objective_version_id:historic,period_from:f.previous,period_to:f.today,
      checked_day:f.today,complete:true,receipt_ref:'e2e-receipt'};
    const rec=await post(owner,'cv02_reconciliations',reconciliation);
    expect(rec.status).toBe(201);expect(rec.data[0]).toMatchObject({user_id:f.userId,complete:true});
    await denied(post(other,'cv02_objective_records',event));
    await denied(post(other,'cv02_reconciliations',reconciliation));
    for(const table of ['cv02_objective_versions','cv02_follower_samples','cv02_objective_records','cv02_reconciliations']){
      const foreign=await other.rest<unknown[]>('/'+table+'?select=id');
      expect(foreign.status).toBe(200);expect(foreign.data).toEqual([]);
      const own=await owner.rest<unknown[]>('/'+table+'?select=id');
      expect(own.status).toBe(200);expect(own.data.length).toBeGreaterThan(0);
      await denied(owner.rest('/'+table+'?user_id=eq.'+f.userId,{method:'DELETE'}));
    }
    await denied(owner.rest('/cv02_follower_samples?user_id=eq.'+f.userId,{method:'PATCH',body:JSON.stringify({followers:10})}));
    const anon=await fetch(testTargets().backend+'/rest/v1/cv02_objective_versions?select=id',{headers:{apikey:process.env.VITE_SUPABASE_PUBLISHABLE_KEY!}});
    expect([401,403]).toContain(anon.status);
  });
});
