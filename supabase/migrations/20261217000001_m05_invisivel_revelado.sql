-- M05 · O Invisível Revelado: metáforas visuais (prancha e diretrizes do Marcos, 11 e 15/12).
-- A prancha chegou como "M04", número que já é do Convite; a família de metáfora visual é a M05,
-- que existia vazia. Três intenções (contraste, revelação, paradoxo), sem cena nem layout fixo:
-- a cena é escrita a partir do texto da peça (hive-decide) e o título vai para a área vazia da imagem.
-- Idempotente. Rollback: supabase/rollback/20261217000001_m05_invisivel_revelado.sql

UPDATE public.design_manifestacoes SET
  nome = 'O Invisível Revelado',
  operacao = 'metáfora visual que revela uma dinâmica',
  funcao = 'Tornar perceptível, por uma metáfora simples, uma dinâmica que costuma passar despercebida',
  quando_usar = '["a ideia descreve uma dinâmica, tensão ou efeito que pouca gente percebe","uma imagem faz ver o que a frase sozinha só afirma","há contraste, revelação ou paradoxo sustentado pelo texto","provocar percepção e reflexão"]'::jsonb,
  quando_nao = '["a frase se sustenta melhor sozinha (ver M01)","a presença do autor é parte da mensagem (ver M02)","é preciso explicar partes, etapas ou relações (ver M03)","a mesma imagem serviria a quase qualquer frase de liderança","o paradoxo teria de ser inventado"]'::jsonb,
  score_criteria = '{"grows_with":["visual_metaphor_value","verbal_tension","conceptual_density"],"gate":"só selecionar se a metáfora for específica desta ideia","teste_final":"a imagem revela algo que o texto sozinho não fazia perceber?"}'::jsonb
WHERE id = 'M05';

INSERT INTO public.design_variacoes
  (id, manifestacao_id, nome, operacao, sensacao, quando_usar, quando_nao, limites, layer_stack, asset_requirements, selection_rule, status, version, ordem, brand_id)
SELECT v.id, 'M05', v.nome, v.operacao, v.sensacao, v.quando_usar, v.quando_nao,
  '{"chars_min":15,"chars_ideal_max":80,"chars_limit":120,"max_linhas":3,"destaque_permitido":true,"image_required":true,"spiral_default":"optional","signature_default":false}'::jsonb,
  '[
    {"role":"photo","source":{"asset_query":"metafora_da_peca"},"geometry":{"x":0,"y":0,"w":100,"h":100,"fit":"cover"},"required":true},
    {"role":"readability_overlay","source":{"token":"azul_mp"},"geometry":{"x":0,"y":0,"w":100,"h":100},"required":false},
    {"role":"headline","source":{"font":"arbutus_slab","text":"visual_text","token_color":"creme"},"geometry":{"x":9,"cy":26,"w":80,"align":"left"},"required":true},
    {"role":"bee_spiral_official","source":{"asset":"espiral_oficial"},"geometry":{"w":6,"cx":90,"cy":93},"required":false}
  ]'::jsonb,
  '{}'::jsonb, v.regra, 'frozen', 'v1.0', v.ordem, m.brand_id
FROM public.design_manifestacoes m, (VALUES
  ('M05-A','Contraste','mostrar a diferença entre duas realidades',
   '["tensão","percepção","clareza"]'::jsonb,
   '["uma diferença relevante entre realidades, perspectivas, escolhas ou consequências","as partes funcionam e o conjunto não","o que se diz e o que se faz"]'::jsonb,
   '["dividir a imagem em duas metades por hábito","antes e depois","certo contra errado"]'::jsonb,
   '{"conditions":"visual_metaphor_value >= HIGH AND conceptual_opposition >= HIGH"}'::jsonb, 1),
  ('M05-B','Revelação','tornar visível o que passa despercebido',
   '["descoberta","profundidade","silêncio"]'::jsonb,
   '["algo presente, mas pouco percebido: um limite, uma sustentação, uma dependência ou um efeito","o que sustenta o que aparece"]'::jsonb,
   '["porta ou luz ao fundo por hábito","mistério sem relação com o texto"]'::jsonb,
   '{"default":true,"conditions":"visual_metaphor_value >= HIGH"}'::jsonb, 2),
  ('M05-C','Paradoxo','mostrar duas forças legítimas em convivência',
   '["tensão","equilíbrio","interdependência"]'::jsonb,
   '["duas forças legítimas cuja convivência pede outro olhar","uma força sustenta ou limita a outra"]'::jsonb,
   '["paradoxo que o texto não sustenta","oposição entre certo e errado","balança ou pedras por hábito"]'::jsonb,
   '{"conditions":"visual_metaphor_value >= HIGH AND paradox = TRUE"}'::jsonb, 3)
) AS v(id,nome,operacao,sensacao,quando_usar,quando_nao,regra,ordem)
WHERE m.id = 'M05'
ON CONFLICT (id) DO UPDATE SET nome=excluded.nome, operacao=excluded.operacao, sensacao=excluded.sensacao,
  quando_usar=excluded.quando_usar, quando_nao=excluded.quando_nao, limites=excluded.limites, layer_stack=excluded.layer_stack,
  asset_requirements=excluded.asset_requirements, selection_rule=excluded.selection_rule, status=excluded.status, ativo=true, ordem=excluded.ordem;

-- As três regras do banco que listam famílias: a produção aceita a M05 e a imagem dela, criada por IA,
-- só segue com aprovação humana. Troca pontual sobre a definição em uso, para não regravar o resto.
DO $do$
DECLARE r record; def text; pos int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('approve_cycle_production', $a$NOT IN ('M01','M02','M03') THEN$a$, $a$NOT IN ('M01','M02','M03','M05') THEN$a$),
    ('piece_readiness', $a$variant LIKE 'M02-%')$a$, $a$variant LIKE 'M02-%' OR variant LIKE 'M05-%')$a$),
    ('approve_piece', $a$variant LIKE 'M02-%')$a$, $a$variant LIKE 'M02-%' OR variant LIKE 'M05-%')$a$)
  ) AS t(fn, old, new) LOOP
    SELECT pg_get_functiondef(p.oid) INTO STRICT def FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname=r.fn;
    CONTINUE WHEN position(r.new IN def) > 0;
    pos := position(r.old IN def);
    IF pos = 0 THEN RAISE EXCEPTION 'A regra de família visual mudou em %. Revise esta migration.', r.fn; END IF;
    EXECUTE replace(def, r.old, r.new);
  END LOOP;
END $do$;
