import { test, expect } from '@playwright/test';
import { DIAGRAM_FORMS, diagramPrompt, formHost, formOfDecision, formsOf, normalizeDiagram, openForms } from '../supabase/functions/_shared/diagram-forms.ts';

const item = (nome: string, desc = 'Descrição do item') => ({ nome, desc });

test.describe('unit · formas de diagrama', () => {
  test('cada forma mora em um dos quatro modelos e todo modelo tem mais de uma forma', () => {
    for (const variant of ['M03-A', 'M03-B', 'M03-C', 'M03-D']) expect(formsOf([variant]).length, variant).toBeGreaterThanOrEqual(2);
    expect(formsOf(['M03-C'])).toEqual(['movimento', 'ciclo', 'contraste']);
    expect(formHost('iceberg')).toBe('M03-B');
    expect(formHost('inexistente')).toBeUndefined();
  });

  test('a quantidade de itens segue o texto, dentro do que a forma comporta', () => {
    expect(normalizeDiagram({ form: 'camadas', items: [item('Sintoma'), item('Padrão'), item('Crença')] })?.items).toHaveLength(3);
    expect(normalizeDiagram({ form: 'camadas', items: [item('Só'), item('Dois')] })).toBeNull();
    expect(normalizeDiagram({ form: 'mapa', items: Array.from({ length: 8 }, (_, i) => item(`Parte ${i}`)) })?.items).toHaveLength(6);
    expect(normalizeDiagram({ form: 'movimento', items: [item('Antes'), item('Depois')] })?.states).toHaveLength(2);
    expect(normalizeDiagram({ form: 'forma-inventada', items: [item('A'), item('B'), item('C')] })).toBeNull();
    expect(normalizeDiagram('texto solto')).toBeNull();
  });

  test('campos próprios de cada forma são exigidos e cortados no limite', () => {
    expect(normalizeDiagram({ form: 'convergencia', items: [item('A'), item('B'), item('C')] })).toBeNull(); // sem o resultado
    expect(normalizeDiagram({ form: 'convergencia', center: 'Desmonte silencioso.', items: [item('A'), item('B'), item('C')] })?.center).toBe('Desmonte sil');
    expect(normalizeDiagram({ form: 'matriz', axes: { x: 'Direção' }, items: [item('A'), item('B'), item('C'), item('D')] })).toBeNull();
    expect(normalizeDiagram({ form: 'matriz', axes: { x: 'Direção', y: 'Confiança' }, items: [item('A'), item('B'), item('C'), item('D')] })?.axes).toEqual({ x: 'Direção', y: 'Confiança' });
    const pairs = normalizeDiagram({ form: 'contraste', items: [{ de: 'Cobrar a entrega', para: 'Combinar o resultado' }, { de: 'Sem chegada' }, { de: 'Corrigir', para: 'Aprender' }] });
    expect(pairs?.items).toEqual([{ nome: 'Cobrar a entrega', desc: 'Combinar o resultado' }, { nome: 'Corrigir', desc: 'Aprender' }]);
    expect(normalizeDiagram({ form: 'iceberg', above: 9, items: [item('A'), item('B'), item('C')] })?.above).toBe(1); // sempre sobram dois submersos
    expect(normalizeDiagram({ form: 'iceberg', above: 2, items: [item('A'), item('B'), item('C'), item('D')] })?.above).toBe(2);
  });

  test('formato anterior continua válido e o novo espelha os campos que o app antigo lê', () => {
    expect(normalizeDiagram({ poleA: 'Bônus', poleB: 'Confiança' })).toMatchObject({ form: 'relacao', poleA: 'Bônus', poleB: 'Confiança' });
    expect(normalizeDiagram({ layers: [item('A'), item('B'), item('C'), item('D')] })).toMatchObject({ form: 'camadas' });
    expect(normalizeDiagram({ form: 'mapa', items: [item('A'), item('B'), item('C')] })?.nodes).toHaveLength(3);
    expect(normalizeDiagram({ states: [item('A'), item('B'), item('C')] }, ['ciclo', 'contraste'])).toBeNull(); // fora das formas permitidas
    expect(formOfDecision('M03-B', null)).toBe('camadas');
    expect(formOfDecision('M03-B', { form: 'iceberg' })).toBe('iceberg');
    expect(formOfDecision('M01-A', null)).toBe('');
  });

  test('as formas dos dois últimos diagramas saem da escolha enquanto restarem três opções', () => {
    const all = Object.keys(DIAGRAM_FORMS);
    const open = openForms(all, ['camadas', 'camadas', 'movimento']);
    expect(open).not.toContain('camadas');
    expect(open).toContain('movimento'); // só os dois últimos contam
    expect(openForms(['camadas', 'iceberg'], ['camadas'])).toEqual(['camadas', 'iceberg']); // modelo pedido: não sobra opção para excluir
    const prompt = diagramPrompt(open);
    expect(prompt).toContain('"form":"iceberg"');
    expect(prompt).not.toContain('"form":"camadas"');
  });
});
