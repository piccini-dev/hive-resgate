-- Projeção de auditoria sobre as mesmas CTEs do piloto, sem texto da biblioteca.
 select (select count(*) from editorials) available_editorials,
 (select count(distinct id) from distinct_matches) screened,
 (select count(distinct id) from distinct_matches where content_id is null) additional,
 (select count(distinct id) from distinct_matches where slug='trecho-livro-contextualizado' and content_id is null) extra_book,
 (select count(*) from recent) recent_posts,
 (select count(*) from legacy) history_unknown,count(*) filter(where prior_unknown) flagged,count(*) sample, count(distinct fingerprint) distinct_passages,count(distinct slug) eds,
 count(*) filter(where path='vinculo_existente') linked,
 count(*) filter(where path='revisar_possivel_associacao') suggested,
 count(*) filter(where path='oportunidade_sem_base') independent,
 count(*) filter(where slug='trecho-livro-contextualizado' and origin<>'livro') wrong_book,
 count(*) filter(where slug='depoimento-narrativizado' and origin<>'depoimento') wrong_testimonial,
 count(*) filter(where slug='proximo-movimento-potente-e-possivel' and not exists(select from pool t where t.id=report.discovery_id and t.action)) no_action,
 count(*) filter(where origin in ('orientacao','resumo','revisar','externo')) wrong_input,
 count(*) filter(where chunk_id is null or document_id is null or excerpt is null or review is null) incomplete,
 string_agg(distinct origin,', ') kinds
 from report;
