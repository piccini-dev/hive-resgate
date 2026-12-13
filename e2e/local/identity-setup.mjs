// #141: PostgreSQL em memória, sem rede, dados reais ou dependência adicionada ao app.
// HIVE_SETUP_RUNTIME=/tmp/... (diretório com @electric-sql/pglite) node e2e/local/identity-setup.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
const require = createRequire(path.join(process.env.HIVE_SETUP_RUNTIME ?? '/tmp/hive141-validation', 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const db = new PGlite();
const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
const names = ['setup_sessions','communication_profiles','brands','emitters','business_fronts','audiences','bee_products','communication_profile_versions','bee_editorials','campaigns','contents','user_posts','context_snapshots','ai_learnings','content_piece_plans'];
await db.exec(`CREATE SCHEMA auth; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.user_id',true)::uuid $$;
CREATE FUNCTION public.is_brand_member(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;`);
for (const name of names) {
  const ddl = schema.match(new RegExp('CREATE TABLE public\\."'+name+'" [^;]+;'))?.[0];
  assert.ok(ddl, `Tabela do baseline: ${name}`); await db.exec(ddl);
  for (const ddl of schema.matchAll(new RegExp('ALTER TABLE (?:ONLY )?public\\."'+name+'" ALTER COLUMN [^;]+ SET DEFAULT [^;]+;', 'g'))) {
    if (!ddl[0].includes('nextval(')) await db.exec(ddl[0]);
  }
}
const original = await readFile(new URL('../../supabase/migrations/20261017000001_minha_identidade.sql', import.meta.url), 'utf8');
for (const name of ['profile_composition','_setup_ref','_setup_arr']) {
  const start = original.indexOf('CREATE OR REPLACE FUNCTION public.'+name+'(');
  const end = original.indexOf('$$;', start)+3;
  await db.exec(original.slice(start, end));
}
const migration = await readFile(new URL('../../supabase/migrations/20261213000001_setup_editorial_calibration.sql', import.meta.url), 'utf8');
await db.exec(migration); await db.exec(migration);
let passed = 1; console.log('OK: migration compila e pode ser reaplicada em PostgreSQL.');
async function insert(table, row) {
  const { rows } = await db.query(`SELECT column_name,data_type,udt_name,column_default,is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=$1`, [table]);
  for (const c of rows) {
    if (c.column_name in row || c.column_default || c.is_nullable === 'YES') continue;
    row[c.column_name] = c.data_type === 'uuid' ? randomUUID() : c.data_type === 'boolean' ? false : c.data_type === 'jsonb' ? {} : c.data_type === 'ARRAY' ? [] : /int|numeric/.test(c.data_type) ? 0 : /timestamp/.test(c.data_type) ? new Date().toISOString() : '';
  }
  const fields = Object.keys(row), values = fields.map(k => typeof row[k] === 'object' && row[k] !== null && !Array.isArray(row[k]) ? JSON.stringify(row[k]) : row[k]);
  await db.query(`INSERT INTO public."${table}" (${fields.map(k=>'"'+k+'"').join(',')}) VALUES (${fields.map((_,i)=>'$'+(i+1)).join(',')})`, values);
}
const uid=randomUUID(), brand=randomUUID(), person=randomUUID(), institution=randomUUID(), front=randomUUID(), otherFront=randomUUID(), main=randomUUID(), duplicate=randomUUID(), academy=randomUUID(), shared=randomUUID(), sid=randomUUID();
await db.query("SELECT set_config('test.user_id',$1,false)",[uid]);
await insert('brands',{id:brand,name:'Marca sintética'});
await insert('emitters',{id:person,brand_id:brand,name:'Pessoa',kind:'person',status:'active',first_person:true});
await insert('emitters',{id:institution,brand_id:brand,name:'Instituição',kind:'institutional',status:'active',first_person:false});
await insert('business_fronts',{id:front,brand_id:brand,name:'Consultoria',slug:'consultoria'});
await insert('business_fronts',{id:otherFront,brand_id:brand,name:'Escola',slug:'escola'});
for (const [id,emitter,fr,status,isDefault] of [[main,person,front,'active',false],[duplicate,institution,front,'draft',false],[academy,person,otherFront,'active',true]]) {
  await insert('communication_profiles',{id,brand_id:brand,name:id,emitter_id:emitter,front_id:fr,status,is_default:isDefault,version:1,secondary_audience_ids:[],offer_ids:[],cta_policy:'by_intent'});
  await insert('communication_profile_versions',{id:randomUUID(),profile_id:id,version:1,status:'active',data:{},created_by:uid});
}
await insert('bee_editorials',{id:shared,brand_id:brand,name:'Casos originais',slug:'casos-originais',is_active:true,is_system:false,curation_status:'approved',fazer:['Fatos confirmados']});
const proposals={profiles:{status:'accepted',items:[{ref:main,action:'update',name:'Consultoria',emitter_ref:institution,narration_policy:{authorial_emitter_ref:person,authorial_editorial_refs:[]}},{ref:duplicate,action:'archive',consolidate_into:main}]},editorials:{status:'accepted',contract_version:2,items:[{ref:'new:case',source_ref:shared,action:'create',name:'Casos corporativos',slug:'casos-corporativos',objetivo:'Ler situações',front_ref:front,selected:true,authorial:true,fazer:['Usar evidências'],evitar:['Inventar'],audience:{quem:'RH'}}]}};
await insert('setup_sessions',{id:sid,user_id:uid,brand_id:brand,mode:'recalibrate',status:'calibrating',step:'calibration',targets:['publico'],target_profile_ids:[main],base_versions:{[main]:1},proposals,answers:[{answer:'preservada'}],sources:[],calibrations:[],reviews:[]});
const revision=(await db.query('SELECT _setup_revision(proposals,base_versions,target_profile_ids) r FROM setup_sessions WHERE id=$1',[sid])).rows[0].r;
const activate=()=>db.query('SELECT activate_setup_session($1,$2) result',[sid,'future']);
async function rejects(label, run, pattern) { await assert.rejects(run,pattern); passed++;console.log('OK: '+label); }
await rejects('ativação exige feedback da revisão atual',activate,/Avalie uma amostra/);
const legacy={profile_ref:main,editorial_slug:'casos-originais',feedback:{learn:true,lesson:'Não promover legado'}};
await db.query('UPDATE setup_sessions SET calibrations=$1 WHERE id=$2',[JSON.stringify([legacy]),sid]);
await rejects('amostra antiga sem revisão não aprova novo contexto',activate,/Avalie uma amostra/);
const sample={profile_ref:main,editorial_slug:'casos-corporativos',context_revision:revision,feedback:{learn:true,lesson:'Lição atual'}};
await db.query('UPDATE setup_sessions SET calibrations=$1 WHERE id=$2',[JSON.stringify([legacy,sample]),sid]);
const [beforeAcademy,beforeEmitter,beforeEditorial]=await Promise.all([db.query('SELECT to_jsonb(p) r FROM communication_profiles p WHERE id=$1',[academy]),db.query('SELECT to_jsonb(e) r FROM emitters e WHERE id=$1',[person]),db.query('SELECT to_jsonb(e) r FROM bee_editorials e WHERE id=$1',[shared])]);
const result=(await activate()).rows[0].result;
assert.equal(result.learnings,1);
assert.deepEqual((await db.query('SELECT texto FROM ai_learnings')).rows.map(r=>r.texto),['Lição atual']);passed++;console.log('OK: só o feedback da revisão atual vira aprendizado.');
const profile=(await db.query('SELECT * FROM communication_profiles WHERE id=$1',[main])).rows[0];
assert.equal(profile.emitter_id,institution);assert.equal(profile.version,2);assert.equal(profile.name,'Consultoria');
const ed=(await db.query("SELECT * FROM bee_editorials WHERE slug='casos-corporativos'")).rows[0];
assert.deepEqual(profile.narration_policy.authorial_editorial_refs,[ed.id]);assert.deepEqual(profile.narration_policy.editorial_refs,[ed.id]);assert.deepEqual(ed.fazer,['Usar evidências']);passed++;console.log('OK: perfil único mantém id e resolve editoria nova na política autoral.');
assert.equal((await db.query('SELECT status FROM communication_profiles WHERE id=$1',[duplicate])).rows[0].status,'archived');
assert.equal((await db.query('SELECT count(*) n FROM communication_profile_versions WHERE profile_id=$1',[duplicate])).rows[0].n,2);passed++;console.log('OK: rascunho redundante arquivado com versões preservadas.');
assert.deepEqual((await db.query('SELECT to_jsonb(p) r FROM communication_profiles p WHERE id=$1',[academy])).rows,beforeAcademy.rows);
assert.deepEqual((await db.query('SELECT to_jsonb(e) r FROM emitters e WHERE id=$1',[person])).rows,beforeEmitter.rows);
assert.deepEqual((await db.query('SELECT to_jsonb(e) r FROM bee_editorials e WHERE id=$1',[shared])).rows,beforeEditorial.rows);passed++;console.log('OK: Academy, emissor compartilhado e editoria original intactos.');
assert.deepEqual((await activate()).rows[0].result,result);passed++;console.log('OK: repetir ativação não duplica editorias ou versões.');
const frozenPerson=(await db.query('SELECT to_jsonb(e) r FROM emitters e WHERE id=$1',[person])).rows[0].r;
const frozenInstitution=(await db.query('SELECT to_jsonb(e) r FROM emitters e WHERE id=$1',[institution])).rows[0].r;
const snap=randomUUID();
await insert('context_snapshots',{id:snap,user_id:uid,brand_id:brand,profile_id:main,profile_version:2,emitter_id:institution,front_id:front,audience_ids:[],fallback:false,summary:'Institucional',data:{brand:{id:brand},profile,emitter:frozenInstitution,front:{id:front,name:'Consultoria'},audience:null,authorial_emitter:frozenPerson}});
await db.query("UPDATE emitters SET name='Nome posterior' WHERE id=$1",[person]);
const narration=(await db.query('SELECT _setup_piece_context($1,$2) id',[snap,'casos-corporativos'])).rows[0].id;
const chosen=(await db.query('SELECT * FROM context_snapshots WHERE id=$1',[narration])).rows[0];
assert.equal(chosen.emitter_id,person);assert.equal(chosen.profile_id,main);assert.equal(chosen.profile_version,2);assert.equal(chosen.data.emitter.name,'Pessoa');
assert.equal(chosen.data.narration.kind,'authorial');assert.equal(chosen.data.narration.editorial_id,ed.id);passed++;console.log('OK: atribuição por peça conserva perfil e usa emissor autoral congelado, mesmo após edição do cadastro.');
await rejects('editoria não aprovada não muda a atribuição da peça',()=>db.query('SELECT _setup_piece_context($1,$2)',[snap,'casos-originais']),/editoria aprovada/);
const plan=randomUUID();await insert('content_piece_plans',{id:plan,user_id:uid,context_snapshot_id:snap,profile_id:main,editorial_slug:'casos-corporativos'});
const planContext=(await db.query('SELECT context_snapshot_id FROM content_piece_plans WHERE id=$1',[plan])).rows[0].context_snapshot_id;
assert.notEqual(planContext,snap);assert.equal((await db.query('SELECT emitter_id FROM context_snapshots WHERE id=$1',[planContext])).rows[0].emitter_id,person);passed++;console.log('OK: plano de produção congela a atribuição no mesmo snapshot consumido por QA e visual.');
const legacySnap=randomUUID();await insert('context_snapshots',{id:legacySnap,user_id:uid,brand_id:brand,profile_id:academy,profile_version:1,emitter_id:person,front_id:otherFront,audience_ids:[],fallback:false,summary:'Legado',data:{profile:{id:academy},emitter:frozenPerson}});
assert.equal((await db.query('SELECT _setup_piece_context($1,$2) id',[legacySnap,'casos-originais'])).rows[0].id,legacySnap);passed++;console.log('OK: perfis e snapshots legados mantêm o comportamento anterior.');
const rollback=await readFile(new URL('../../supabase/rollback/20261213000001_setup_editorial_calibration.sql',import.meta.url),'utf8');
await db.exec(rollback);assert.ok((await db.query('SELECT narration_policy FROM communication_profiles WHERE id=$1',[main])).rows[0].narration_policy);passed++;console.log('OK: rollback restaura função anterior e preserva dados e política histórica.');
await db.close();console.log(`${passed} verificações PostgreSQL locais aprovadas; zero acessos à produção.`);
