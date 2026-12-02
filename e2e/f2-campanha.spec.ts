import { test, expect, type Page } from '@playwright/test';
import { cleanupE2EData, sql } from './helpers/admin';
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
    expect(c.account_ids).toHaveLength(2);
    expect(Object.keys(c.cadence)).toHaveLength(2);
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

    await page.getByRole('button', { name: 'Renomear' }).click();
    await page.getByLabel('Nome da campanha').fill('Presença Marcos');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(page.getByTestId('campaign-name')).toHaveText('Presença Marcos');

    await page.getByRole('button', { name: 'Pausar' }).click();
    await expect(page.getByTestId('campaign-status')).toHaveText('Pausada');
    await page.getByRole('button', { name: 'Retomar' }).click();
    await expect(page.getByTestId('campaign-status')).toHaveText('Ativa');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Encerrar' }).click();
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
