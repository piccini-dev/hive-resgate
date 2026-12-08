import { test, expect } from '@playwright/test';
import { joinCaption, pickHashtags, splitCaption } from '../supabase/functions/_shared/caption-finish.ts';

const SIGNATURE = ['#LiderancaSistemica', '#CocriandoNovasRealidades', '#CocriandoasOrganizacoesdoFuturo', '#epossivel', '#TACC'];

test.describe('unit · acabamento da legenda', () => {
  test('separa o texto das hashtags finais, sem tocar em # no meio do texto', () => {
    const { body, tags } = splitCaption('O líder #1 escuta.\n\nFecho.\n\n#Lideranca #epossivel\n#TACC ');
    expect(body).toBe('O líder #1 escuta.\n\nFecho.');
    expect(tags).toEqual(['#Lideranca', '#epossivel', '#TACC']);
    expect(splitCaption('Sem hashtag nenhuma.')).toEqual({ body: 'Sem hashtag nenhuma.', tags: [] });
  });

  test('ficam as hashtags do tema e só duas de assinatura, que mudam de um post para outro', () => {
    const picked = pickHashtags([...SIGNATURE, '#CulturaOrganizacional', '#culturaorganizacional', '#Autorresponsabilidade'], SIGNATURE, 'O bônus que custa o futuro.');
    expect(picked.slice(0, 2)).toEqual(['#CulturaOrganizacional', '#Autorresponsabilidade']);
    expect(picked).toHaveLength(4);
    expect(picked.filter((t) => SIGNATURE.includes(t))).toHaveLength(2);
    const pairs = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((seed) => pickHashtags([], SIGNATURE, seed).join(' ')));
    expect(pairs.size).toBeGreaterThan(2); // não é sempre o mesmo par
    expect(pickHashtags(['#a', '#b', '#c', '#d', '#e', '#f'], [], 'x')).toEqual(['#a', '#b', '#c', '#d']); // sem assinatura: só as do tema, até 4
  });

  test('a legenda volta montada com uma linha em branco antes das hashtags', () => {
    expect(joinCaption('Texto.', ['#a', '#b'])).toBe('Texto.\n\n#a #b');
    expect(joinCaption('Texto.', [])).toBe('Texto.');
  });
});
