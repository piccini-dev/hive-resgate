-- Desfaz a M05. As receitas são arquivadas, não apagadas: peças já feitas continuam com a própria arte.
-- A exigência de aprovar a imagem da M05 (piece_readiness, approve_piece) fica: peças já feitas dependem dela.
UPDATE public.design_variacoes SET status='archived', ativo=false WHERE manifestacao_id='M05';
UPDATE public.design_manifestacoes SET nome='Ideia Visual (Conceito)', operacao='metafora visual', funcao='Uma metafora visual representa o conceito',
  quando_usar='[]'::jsonb, quando_nao='[]'::jsonb, score_criteria='{}'::jsonb WHERE id='M05';
DO $do$
DECLARE def text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO STRICT def FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='approve_cycle_production';
  EXECUTE replace(def, $a$NOT IN ('M01','M02','M03','M05') THEN$a$, $a$NOT IN ('M01','M02','M03') THEN$a$);
END $do$;
