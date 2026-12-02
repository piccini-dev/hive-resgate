import { test, expect } from '@playwright/test';
import { atTime, isoToLocalInput, localInputToIso, setScheduleTimeZone, todayISO, toZoned, wallTimeToInstant } from '../src/lib/schedule';

// Fuso da operação (Estabilização · doc 02 §9.3 · T29): o banco guarda o instante; entrada e exibição
// usam o fuso do produtor, não o do navegador — sem deslocar o horário.
test.describe('unit · fuso da agenda', () => {
  test.afterAll(() => setScheduleTimeZone('America/Sao_Paulo'));

  test('São Paulo: 13h no input vira 16h UTC e volta como 13h', () => {
    setScheduleTimeZone('America/Sao_Paulo');
    expect(localInputToIso('2026-10-20T13:00')).toBe('2026-10-20T16:00:00.000Z');
    expect(isoToLocalInput('2026-10-20T16:00:00.000Z')).toBe('2026-10-20T13:00');
    expect(atTime(new Date(2026, 9, 20), '09:30').toISOString()).toBe('2026-10-20T12:30:00.000Z');
    const z = toZoned(new Date('2026-10-20T16:00:00.000Z'));
    expect([z.getHours(), z.getMinutes()]).toEqual([13, 0]);
  });

  test('outro fuso (Lisboa, com horário de verão): mesmo instante em UTC, apresentação coerente', () => {
    setScheduleTimeZone('Europe/Lisbon');
    expect(localInputToIso('2026-07-01T13:00')).toBe('2026-07-01T12:00:00.000Z');   // verão: UTC+1
    expect(localInputToIso('2026-12-01T13:00')).toBe('2026-12-01T13:00:00.000Z');   // inverno: UTC+0
    expect(isoToLocalInput('2026-07-01T12:00:00.000Z')).toBe('2026-07-01T13:00');
    // hora inexistente na troca (29/03/2026 01:30 em Lisboa) cai num instante bem definido
    const gap = wallTimeToInstant(2026, 2, 29, 1, 30, 'Europe/Lisbon');
    expect(Number.isNaN(gap.getTime())).toBe(false);
  });

  test('fuso inválido é ignorado (mantém o atual)', () => {
    setScheduleTimeZone('America/Sao_Paulo');
    setScheduleTimeZone('Fuso/Inexistente');
    expect(localInputToIso('2026-10-20T13:00')).toBe('2026-10-20T16:00:00.000Z');
  });

  test('"hoje" é o dia de São Paulo, não o do UTC (21h–0h)', () => {
    const late = new Date('2026-11-29T01:55:00Z');              // sábado 28/11, 22:55 em SP
    expect(late.toISOString().slice(0, 10)).toBe('2026-11-29');  // o bug: o dia UTC já virou
    expect(todayISO(late, 'America/Sao_Paulo')).toBe('2026-11-28');
    setScheduleTimeZone('America/Sao_Paulo');
    expect(todayISO(late)).toBe('2026-11-28');
    expect(todayISO(new Date('2026-11-29T03:00:00Z'))).toBe('2026-11-29'); // meia-noite em SP
  });
});
