import { test, expect, type Page } from '@playwright/test';
import { cleanupE2EData, seed, sql } from './helpers/admin';
import { e2eUser } from './helpers/env';
import { mockCampaignAI, WEEKLY_FOCUS } from './helpers/mocks';
import { seedAccounts, seedCampaign } from './helpers/fixtures';

// F2 — Criação de campanha (Telas 02–08), lista e detalhe. IA mockada.
test.describe('F2 · criação de campanha', () => {
  test.beforeEach(async () => { await cleanupE2EData(); });
  test.afterAll(async () => { await cleanupE2EData(); });

  async function goToProposal(page: Page) {
    await page.goto('/criar');
    await page.getByTestId('create-campaign').click();
    await expect(page).toHaveURL(/\/campanhas\/nova/);
    await expect(page.getByTestId('type-organica')).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Conte para a Hive o que você pretende fazer.').fill('Quero ser referência em liderança sistêmica.');
    await page.getByRole('button', { name: 'Continuar →' }).click();
    await expect(page.getByTestId('moment-label')).toHaveText('Expansão de presença');
    await expect(page.getByTestId('weekly-line')).toBeVisible();
  }

  test('wizard completo: tipo → proposta com o objetivo de cada semana → ativa', async ({ page }) => {
    const calls = await mockCampaignAI(page);
    await seedAccounts();
    await goToProposal(page);
    // O que é interno da Hive não é decisão desta tela.
    await expect(page.getByTestId('mix-bars')).toHaveCount(0);
    await expect(page.getByText('arquitetura relacional')).toHaveCount(0);

    await expect(page.getByTestId('weeks-2')).toContainText('Recomendado');
    await expect(page.getByTestId('weeks-2')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('campaign-range')).toContainText('2 semanas');
    await expect(page.getByLabel('Semana 1', { exact: true })).toHaveValue(WEEKLY_FOCUS['2'][0]);
    await page.getByTestId('weeks-1').click();
    await expect(page.getByTestId('campaign-range')).toContainText('1 semana');
    await expect(page.getByLabel('Semana 1', { exact: true })).toHaveValue(WEEKLY_FOCUS['1'][0]);
    await page.getByTestId('weeks-2').click();
    await page.getByLabel('Semana 2', { exact: true }).fill('Foco em seguidores: converter quem chegou em quem acompanha.');
    await page.getByRole('button', { name: 'Ativar campanha →' }).click();

    await expect(page.getByText('Sua campanha começou.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Revisar primeiro ciclo →' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Editar, pausar ou encerrar esta campanha' })).toBeVisible();

    // O que foi pedido à IA carrega a intenção e o tipo.
    expect(calls.moment[0]).toMatchObject({ type: 'organica', intent: 'Quero ser referência em liderança sistêmica.' });
    expect(calls.strategy[0]).toMatchObject({ mode: 'recommend', intent: 'Quero ser referência em liderança sistêmica.' });

    const { id: uid } = e2eUser();
    const [c] = await sql<{ id: string; status: string; duration_weeks: number; strategy: { mix: Record<string, number>; matrix: Array<{ weeks: string; focus?: string }> }; account_ids: string[]; cadence: Record<string, number>; start_date: string; moment: { label: string } }>(
      `select id, status, duration_weeks, strategy, account_ids, cadence, start_date::text, moment from campaigns where user_id='${uid}'`);
    expect(c.status).toBe('active');
    expect(c.duration_weeks).toBe(2);
    expect(Object.values(c.strategy.mix).reduce((a, b) => a + b, 0)).toBe(100);
    expect(c.strategy.matrix.map((b) => [b.weeks, b.focus])).toEqual([
      ['1', WEEKLY_FOCUS['2'][0]], ['2', 'Foco em seguidores: converter quem chegou em quem acompanha.'],
    ]);
    // CV-01 · as contas da outra plataforma não entram no planejamento.
    const [ig] = await sql<{id:string}>(`select id from social_accounts where user_id='${uid}' and platform='instagram'`);
    expect(c.account_ids).toEqual([ig.id]);
    expect(Object.keys(c.cadence)).toEqual([ig.id]);
    expect(c.moment.label).toBe('Expansão de presença');
    const cycles = await sql<{ idx: number; start_date: string; end_date: string; status: string }>(
      `select idx, start_date::text, end_date::text, status from campaign_cycles where campaign_id='${c.id}' order by idx`);
    expect(cycles.map((x) => x.idx)).toEqual([1, 2]);
    expect(cycles[0].start_date).toBe(c.start_date);
    expect(new Date(`${cycles[0].start_date}T12:00:00`).getDay()).toBe(1); // segunda-feira
    expect((new Date(cycles[1].start_date).getTime() - new Date(cycles[0].start_date).getTime()) / 86_400_000).toBe(7);

    // Depois de ativada, o objetivo de cada semana continua editável na página da campanha.
    await page.getByRole('link', { name: 'Editar, pausar ou encerrar esta campanha' }).click();
    const line = page.getByTestId('campaign-weekly-line');
    await line.getByLabel('Semana 1', { exact: true }).fill('Foco em alcance no Instagram.');
    await line.getByRole('button', { name: 'Salvar objetivos' }).click();
    await expect(page.getByText('Objetivos atualizados.')).toBeVisible();
    const [after] = await sql<{ focus: string }>(`select strategy->'matrix'->0->>'focus' as focus from campaigns where id='${c.id}'`);
    expect(after.focus).toBe('Foco em alcance no Instagram.');
  });

  test('CV-01 · duas abas criam um único sucessor e revisão permanece no histórico', async ({page}) => {
    await mockCampaignAI(page);
    await seedAccounts();
    await goToProposal(page);
    await page.getByTestId('weeks-1').click();
    await page.getByRole('button',{name:'Ativar campanha →'}).click();
    await page.getByRole('link',{name:'Editar, pausar ou encerrar esta campanha'}).click();
    await expect(page.getByTestId('cycle-row')).toHaveCount(1);
    const other = await page.context().newPage();
    await other.goto(page.url());
    const tabs = [page,other];
    for (const tab of tabs) await tab.getByRole('spinbutton',{name:'Próximo ciclo (dias)'}).fill('10');
    await Promise.all(tabs.map(tab => tab.getByRole('button',{name:'Planejar próximo ciclo'}).click()));
    for (const tab of tabs) await expect(tab.getByTestId('cycle-row')).toHaveCount(2);
    await other.close();
    const rows = await sql<{idx:number; days:number}>(`select idx,end_date-start_date+1 days from campaign_cycles where user_id='${e2eUser().id}' order by idx`);
    expect(rows).toEqual([{idx:1,days:7},{idx:2,days:10}]);
    await page.getByRole('button', {name:'Encerrar',exact:true}).click();
    await page.getByRole('button', {name:'Encerrar com aprendizado'}).click();
    await page.getByRole('button', {name:'Confirmar encerramento com leitura'}).click();
    await expect(page.getByText('Revisão de encerramento', {exact:true})).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('campaign-status')).toHaveText('Encerrada');
  });

  test('pedir outra proposta reenvia o pedido da pessoa; duração personalizada', async ({ page }) => {
    const calls = await mockCampaignAI(page);
    await seedAccounts();
    await goToProposal(page);
    await page.getByRole('button', { name: 'Pedir outra proposta' }).click();
    await page.getByLabel('O que a Hive deve mudar?').fill('O foco é só o Instagram.');
    await page.getByRole('button', { name: 'Refazer proposta' }).click();
    await expect(page.getByTestId('moment-label')).toHaveText('Consolidação de autoridade');
    expect(calls.moment.at(-1)).toMatchObject({ user_note: 'O foco é só o Instagram.' });
    expect(calls.strategy.at(-1)).toMatchObject({ mode: 'recommend', user_note: 'O foco é só o Instagram.' });

    await page.getByTestId('weeks-custom').click();
    await page.getByLabel('Semanas', { exact: true }).fill('6');
    await expect(page.getByTestId('campaign-range')).toContainText('6 semanas');
    await expect(page.getByLabel('Semanas 1–2', { exact: true })).toHaveValue(WEEKLY_FOCUS['4'][0]);
    await page.getByRole('button', { name: 'Ativar campanha →' }).click();
    await expect(page.getByText('Sua campanha começou.')).toBeVisible();

    const { id: uid } = e2eUser();
    const [c] = await sql<{ id: string; duration_weeks: number; strategy: { mix: Record<string, number>; matrix: Array<{ weeks: string; focus: string }> } }>(
      `select id, duration_weeks, strategy from campaigns where user_id='${uid}'`);
    expect(c.duration_weeks).toBe(6);
    expect(Object.values(c.strategy.mix).reduce((a, b) => a + b, 0)).toBe(100);
    expect(c.strategy.matrix.map((b) => b.weeks)).toEqual(['1–2', '3–4', '5', '6']);
    expect(c.strategy.matrix.map((b) => b.focus)).toEqual(WEEKLY_FOCUS['4']);
    expect(await sql(`select 1 from campaign_cycles where campaign_id='${c.id}'`)).toHaveLength(6);
  });

  test('sem contas conectadas não deixa ativar', async ({ page }) => {
    await mockCampaignAI(page);
    await goToProposal(page);
    await expect(page.getByText('Nenhuma conta conectada.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ativar campanha →' })).toBeDisabled();
  });

  test('redes da campanha: escolher só Instagram guarda a rede e só as contas dela', async ({ page }) => {
    await mockCampaignAI(page);
    const acc = await seedAccounts();
    await page.goto('/campanhas/nova');
    await expect(page.getByTestId('network-both')).toHaveCount(0);
    await expect(page.getByTestId('network-auto')).toHaveAttribute('aria-pressed', 'true');
    // Rede sem conta conectada avisa já aqui e não deixa seguir.
    await sql(`update social_accounts set status='disconnected' where id='${acc.linkedin}'`);
    await page.reload();
    await page.getByTestId('network-linkedin').click();
    await expect(page.getByTestId('network-missing')).toContainText('LinkedIn');
    await expect(page.getByRole('button', { name: 'Continuar →' })).toBeDisabled();
    await page.getByTestId('network-instagram').click();
    await page.getByRole('button', { name: 'Continuar →' }).click();
    await page.getByRole('button', { name: 'Ativar campanha →' }).click();
    await expect(page.getByText('Sua campanha começou.')).toBeVisible();
    const [c] = await sql<{ networks: string[]; account_ids: string[] }>(`select metadata->'networks' networks, account_ids from campaigns where user_id='${e2eUser().id}'`);
    expect(c).toEqual({ networks: ['instagram'], account_ids: [acc.instagram] });
  });

  test('detalhe mostra os posts por situação e por onde continuar', async ({ page }) => {
    const acc = await seedAccounts();
    const camp = await seedCampaign({ weeks: 2, name: 'Campanha com posts', accountIds: [acc.instagram] });
    await seed('user_posts', { platform: 'instagram', format: 'image', status: 'pending_approval', title: 'Post para aprovar', caption: 'Legenda do post',
      carousel_text: { quote: 'Post para aprovar' }, cycle_id: camp.cycleIds[0], campaign_id: camp.id });
    await page.goto(`/campanhas/${camp.id}`);
    await expect(page.getByTestId('campaign-summary')).toHaveText('1 para aprovar');
    await expect(page.getByTestId('campaign-posts-review').getByTestId('campaign-post')).toContainText('Post para aprovar');
    await expect(page.getByTestId('cycle-row').first()).toContainText('1 para aprovar');
    // Estratégia, perfil e contas ficam recolhidos: a tela abre no trabalho.
    await expect(page.getByText('Contas e cadência')).toBeHidden();
    await page.getByRole('button', { name: /Continuar de onde parei/ }).click();
    await expect(page).toHaveURL(new RegExp(`/producao\\?campaign=${camp.id}&cycle=${camp.cycleIds[0]}`));
  });

  test('lista e detalhe: semana, ciclos, renomear, pausar/retomar, encerrar', async ({ page }) => {
    const acc = await seedAccounts();
    const { id } = await seedCampaign({ weeks: 8, name: 'Presença Teste', accountIds: [acc.linkedin, acc.instagram] });
    await page.goto('/campanhas');
    const card = page.getByTestId('campaign-card').filter({ hasText: 'Presença Teste' });
    await expect(card.getByTestId('campaign-week')).toHaveText('Semana 1 de 8');
    await expect(card).toContainText('Nenhum conteúdo produzido ainda');
    await card.getByRole('link', { name: 'Presença Teste' }).click();

    await expect(page).toHaveURL(new RegExp(`/campanhas/${id}`));
    await expect(page.getByTestId('cycle-row')).toHaveCount(8);
    await expect(page.getByTestId('cycle-row').first()).toContainText('atual');
    await expect(page.getByTestId('campaign-summary')).toHaveText('Esta campanha ainda não tem posts.');

    await page.getByRole('button', { name: 'Renomear' }).click();
    await page.getByLabel('Nome da campanha').fill('Presença Marcos');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(page.getByTestId('campaign-name')).toHaveText('Presença Marcos');

    // Pausar, encerrar e excluir ficam nas configurações: o cabeçalho tem só a ação de continuar.
    await page.getByText('Estratégia e configurações', { exact: true }).click();
    await page.getByRole('button', { name: 'Pausar' }).click();
    await expect(page.getByTestId('campaign-status')).toHaveText('Pausada');
    await page.getByRole('button', { name: 'Retomar' }).click();
    await expect(page.getByTestId('campaign-status')).toHaveText('Ativa');
    await page.getByRole('button', { name: 'Encerrar', exact: true }).click();
    await page.getByRole('button', { name: 'Encerrar com aprendizado' }).click();
    await expect(page.getByText('Nenhuma conclusão será aplicada automaticamente a outras campanhas.')).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByTestId('campaign-status')).toHaveText('Ativa');
    await page.getByRole('button', { name: 'Encerrar', exact: true }).click();
    await page.getByRole('button', { name: 'Apenas encerrar' }).click();
    await expect(page.getByTestId('campaign-status')).toHaveText('Encerrada');

    const [row] = await sql<{ name: string; status: string }>(`select name, status from campaigns where id='${id}'`);
    expect(row).toEqual({ name: 'Presença Marcos', status: 'ended' });
  });

  test('"Hive, recomende" sugere o próximo movimento real', async ({ page }) => {
    await page.goto('/criar');
    await page.getByTestId('create-recommend').click();
    await expect(page.getByTestId('next-move-title')).toHaveText('Comece por uma Campanha Orgânica');

    await seedCampaign({ weeks: 4, name: 'Orgânica Viva' });
    await page.reload();
    await page.getByTestId('create-recommend').click();
    await expect(page.getByTestId('next-move-title')).toHaveText('Orgânica Viva · Ciclo 01');
  });

  test('@live wizard com a IA de verdade', async ({ page }) => {
    test.setTimeout(180_000);
    await seedAccounts();
    await page.goto('/campanhas/nova');
    await page.getByLabel('Conte para a Hive o que você pretende fazer.').fill('Ampliar minha presença como referência em liderança sistêmica.');
    await page.getByRole('button', { name: 'Continuar →' }).click();
    await expect(page.getByTestId('weekly-line')).toBeVisible({ timeout: 150_000 });
    await expect(page.getByLabel('Semana 1', { exact: true })).not.toBeEmpty();
    await page.getByRole('button', { name: 'Ativar campanha →' }).click();
    await expect(page.getByText('Sua campanha começou.')).toBeVisible();
    const { id: uid } = e2eUser();
    const [c] = await sql<{ strategy: { mix: Record<string, number>; rationale: string }; moment: { label: string; summary: string } }>(
      `select strategy, moment from campaigns where user_id='${uid}'`);
    expect(Object.values(c.strategy.mix).reduce((a, b) => a + b, 0)).toBe(100);
    expect(c.strategy.rationale.length).toBeGreaterThan(40);
    expect(c.moment.summary.length).toBeGreaterThan(40);
  });
});
