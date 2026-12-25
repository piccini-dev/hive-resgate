import { test, expect } from '@playwright/test';
import { audienceTiers, exclusiveTarget } from '../supabase/functions/_shared/audience-policy';
const leaders = { id: 'leaders', name: 'Líderes' }, transformers = { id: 'transformers', name: 'Transformadores' }, other = { id: 'other', name: 'Outros' };
const all = [leaders, transformers, other];
test('prioridade legada e secundários são preservados', () => {
  expect(audienceTiers({ primary_audience_id: 'leaders', secondary_audience_ids: ['transformers'] }, all)).toEqual({ priority: [leaders], secondary: [transformers] });
});
test('dois prioritários equivalentes mais um secundário', () => {
  const t = audienceTiers({ primary_audience_id: 'leaders', secondary_audience_ids: ['transformers', 'other'], priority_audience_ids: ['leaders', 'transformers'] }, all);
  expect(t).toEqual({ priority: [leaders, transformers], secondary: [other] });
  expect(exclusiveTarget(t.priority, t.secondary, { scope: 'exclusive', audience_id: 'transformers' })).toEqual(transformers);
  expect(exclusiveTarget(t.priority, t.secondary, { scope: 'exclusive', audience_id: 'other' })).toEqual(other);
  expect(exclusiveTarget(t.priority, t.secondary, { scope: 'inherit', audience_id: 'transformers' })).toBeNull();
});
test('perfil sem públicos não assume um público externo', () => {
  expect(audienceTiers({}, all)).toEqual({ priority: [], secondary: [] });
  expect(exclusiveTarget([], [], { scope: 'exclusive', audience_id: 'leaders' })).toBeNull();
});
test('lista explícita vazia não reintroduz prioridade legada e público alheio é recusado', () => {
  const t = audienceTiers({ primary_audience_id: 'leaders', secondary_audience_ids: ['transformers'], priority_audience_ids: [] }, all);
  expect(t).toEqual({ priority: [], secondary: [leaders, transformers] });
  expect(exclusiveTarget(t.priority, t.secondary, { scope: 'exclusive', audience_id: 'other' })).toBeNull();
});
