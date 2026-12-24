import { test, expect } from '@playwright/test';
import {chooseChannel, reading} from '../src/lib/campaign/living';

const accounts = ['instagram','linkedin'].map(platform => ({platform, is_default:true, status:'connected'}));
test('CV-01 · um canal mesmo com duas contas padrão', () => {
  expect(chooseChannel('auto','',accounts)).toBe('instagram');
  expect(chooseChannel('auto','B2B',accounts)).toBe('linkedin');
  expect(chooseChannel('auto','Stories B2B',accounts)).toBe('instagram');
  expect(chooseChannel('linkedin','Instagram',accounts)).toBe('linkedin');
  expect(chooseChannel('both','',accounts)).toBeNull();
  expect(chooseChannel('auto','',[])).toBeNull();
});
test('CV-01 · ausência, cobertura parcial e entregas pendentes', () => {
  const base = { scheduled:10, originals:3, published:6 };
  expect(reading({...base, published:0})).toContain('Ainda não');
  expect(reading(base)).toContain('Sem métricas');
  expect(reading({...base,measured:4})).toContain('4 de 6');
  expect(reading({...base,measured:6})).toContain('não comprovam');
});

import { buildCyclePlan } from '../src/lib/campaign/plan';
import type { Campaign, CampaignCycle, SocialAccount } from '../src/types';
test('CV-01 · dez dias com cadência diária geram dez datas e dez espaços por conta', () => {
  const plan = buildCyclePlan({ metadata:{cv:1}, account_ids:['a'], cadence:{a:7} } as unknown as Campaign,
    { start_date:'2026-10-01',end_date:'2026-10-10',idx:3 } as CampaignCycle,
    [{ id:'a',platform:'instagram',label:'A' } as SocialAccount]);
  expect(plan.calendar).toHaveLength(10);
  expect(plan.calendar.map(day=>day.slots.length)).toEqual(Array(10).fill(1));
  expect(plan.totals.pieces).toBe(10);
});

import {executionCycle} from '../src/lib/campaign/living';
test('CV-01 · uma peça em duas contas pode ser executada em ciclos distintos', () => {
  const cycles = [
    {campaign_id:'outra',start_date:'2027-01-01',end_date:'2027-01-20'},
    {campaign_id:'a',start_date:'2027-01-01',end_date:'2027-01-07'},
    {campaign_id:'a',start_date:'2027-01-08',end_date:'2027-01-17'},
  ];
  expect(executionCycle(cycles,'a','2027-01-07')).toBe(cycles[1]);
  expect(executionCycle(cycles,'a','2027-01-08')).toBe(cycles[2]);
  expect(executionCycle(cycles,'a','2027-01-18')).toBeUndefined();
});
