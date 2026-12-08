import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {productionPlan,assertProductionPlan,verifyProductionConnection} from '../src/database/verify-production.js';
import {BE07_FORUM_FUNCTIONS} from '../src/database/verify-production-workflows.js';
import {parseDatabaseConfig} from '../src/config/database.js';
import {platformFixture,platformReview,ownerReview} from './platform-trust.fixture.js';
import {productionApprovalBinding} from '../src/database/production-approval.js';
import {EventEmitter} from 'node:events';
import pg from 'pg';
import {createAdmittedPool} from '../src/database/admitted-pool.js';
import {databaseStartupDiagnostic} from '../src/database/startup-diagnostic.js';

// Explicit synthetic catalog for unit coverage of the NEW verifier only.
// Never injected into the application runtime or a real connection. The
// controlled-latency test below uses an explicitly synthetic pg transport.
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function fixture(change=(stage,rows)=>rows){
  const plan=structuredClone(productionPlan),target=plan.target;
  // Explicit synthetic candidate; do not inherit the real operational failure.
  delete plan.activation;
  plan.review={...plan.review,status:'APPROVED_INDEPENDENT_REVIEW',reviewer:'SYNTHETIC UNIT FIXTURE',receiptSha256:digest('review')};
  plan.connectionBudget={...plan.connectionBudget,status:'APPROVED_REVIEWED_RENDER_PILOT',backendInstances:1};
  plan.platformEventTriggers=Array.from({length:6},(_,i)=>({name:'synthetic_platform_'+i,definition_sha256:digest(i)}));
  plan.preservedSecuritySha256=digest('preserved');
  const platform=platformFixture();plan.platformTrust=platformReview(platform);
  // Candidate SQL bytes are unapproved in the checked-in runtime plan. Only
  // this explicit synthetic plan tests the updated verifier traversal.
  for(const path of Object.keys(plan.sqlSha256))plan.sqlSha256[path]=createHash('sha256').update(readFileSync(path)).digest('hex');
  const definitions=new Map(plan.reviewedPublicFunctions.map(f=>[f.name,`SYNTHETIC UNIT DEFINITION ${f.name}`]));
  for(const f of plan.reviewedPublicFunctions)f.definitionSha256=createHash('sha256').update(definitions.get(f.name)).digest('hex');
  const catalog={tables:plan.transitionTables.map(name=>({name})),columns:[],constraints:[],indexes:[],triggers:[],sequences:plan.sequenceNames.map(sequencename=>({sequencename}))};
  for(const key of Object.keys(plan.schemaHashes))plan.schemaHashes[key]=digest(catalog[key]);
  const ca=JSON.parse(readFileSync(new URL('./public-ca.fixture.json',import.meta.url))).pem;
  const config=parseDatabaseConfig({DATABASE_PROFILE:plan.mode,SUPABASE_PROJECT_REF:target.projectRef,SUPABASE_DB_ROLE:target.role,
    SUPABASE_DB_HOST:target.host,DATABASE_CA_FILE:resolve('synthetic-ca.pem'),
    DATABASE_URL:`postgresql://${target.role}.${target.projectRef}:synthetic@${target.host}:5432/postgres?schema=public`},{readCa:()=>ca});
  const calls=[];
  const client={connection:{stream:{encrypted:true,authorized:true}},async query(sql,args=[]){
    let stage,rows;
    if(sql.includes('production_workflow_snapshot')){
      stage='workflow-snapshot';
      const expected=[{...plan.promotion,signature:plan.promotion.signature,returnType:'integer',owner:'postgres',
        names:['p_title','p_slug','p_description','p_status','p_cover_url'],settings:['search_path=pg_catalog']},
        ...plan.aggregateFunctions.map(f=>({...f,signature:`public.${f.name}(integer)`,names:['p_novel_id'],settings:['search_path=pg_catalog']})),
        ...plan.socialFunctions.map(f=>({...f,settings:['search_path=pg_catalog, public, pg_temp']}))];
      rows=expected.map(f=>({signature:f.signature,owner:f.owner,definer:true,type:f.returnType,hash:f.definitionSha256,
        settings:f.settings,names:f.names,executable:true,unexpected:false,
        acl:[{role:target.role,privilege:'EXECUTE',grantable:false},{role:'postgres',privilege:'EXECUTE',grantable:true}]}));
    }
    else if(sql.includes('net_new_policies(table_name,policy_name)')){stage='preserved';rows=[{fingerprint:plan.preservedSecuritySha256}];}
    else if(sql.includes('AS production_trust')){stage='trust';rows=[{production_trust:structuredClone(platform)}];}
    else if(sql.includes('current_setting(\'default_transaction_read_only\')')){
      stage='identity';rows=[{db:'postgres',role:target.role,version:170012,project_ref:null,path:'pg_catalog,public,pg_temp',ro:'off',timezone:'UTC',timeout:'15s',
        database_connect:true,database_create:false,
        rolcanlogin:true,rolconnlimit:2,temp:true,public_temp:true,public_connect:true,rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolinherit:false,membership:false,incoming_memberships:1,ownership:false}];
    }else if(sql.includes('AS delegated')){stage='grant-options';rows=[{delegated:false}];}
    else if(sql.includes('SELECT nspname,has_schema_privilege')){stage='schemas';rows=[{nspname:'public',usage:true,create:false}];}
    else if(sql.includes('SELECT tablename FROM pg_tables')){stage='tables';rows=plan.transitionTables.map(tablename=>({tablename}));}
    else if(sql.includes('AS "SELECT"')){
      stage='columns';rows=[];
      for(const table of plan.transitionTables){
        const grants=plan.columns[table]??{};
        const names=new Set(Object.values(grants).flat());if(table==='genres')names.add('description');
        for(const column of names)rows.push({schema:'public',table,column,SELECT:grants.SELECT?.includes(column)??false,
          INSERT:grants.INSERT?.includes(column)??false,UPDATE:grants.UPDATE?.includes(column)??false,refs:false});
      }
    }else if(sql.includes('AS del,')){stage='rights';rows=plan.transitionTables.map(table=>({schema:'public',table,del:plan.deleteTables.includes(table),broad:false,extra:false}));}
    else if(sql.includes('has_sequence_privilege')){stage='sequences';rows=[{extra:false}];}
    else if(sql.includes('p.proname AS name,pg_get_function_identity_arguments')){stage='functions';rows=plan.reviewedPublicFunctions.map(f=>({...f,definition:definitions.get(f.name)}));}
    else if(sql.includes('FROM pg_event_trigger')){stage='events';rows=structuredClone(plan.platformEventTriggers);}
    else if(sql.includes('SELECT relname,relrowsecurity')){stage='rls';rows=['users','profiles','follows','novels','reviews'].map(relname=>({relname,relrowsecurity:true}));}
    else if(sql.includes('FROM pg_policies WHERE')){stage='policies';rows=JSON.parse(readFileSync('backend/src/database/production-policies.json'));}
    else if(sql.includes('jsonb_build_object')){stage='catalog';rows=[{catalog:structuredClone(catalog)}];}
    else if(sql.includes('AS executable')){stage='promotion';rows=[{executable:true,settings:['search_path=pg_catalog'],names:['p_title','p_slug','p_description','p_status','p_cover_url']}];}
    else if(sql.includes('AS grantee,')){stage='promotion-acl';rows=[{grantee:target.role,privilege:'EXECUTE',grantable:false},{grantee:'postgres',privilege:'EXECUTE',grantable:true}];}
    else if(sql.includes('AS unexpected')){stage='promotion-leak';rows=[{unexpected:false}];}
    else if(sql.includes('AS bad')){stage='function-leak';rows=[{bad:false}];}
    else if(sql.includes('AS role,')){stage='function-acl';rows=[{role:target.role,privilege:'EXECUTE',grantable:false},{role:'postgres',privilege:'EXECUTE',grantable:true}];}
    else if(sql.includes('AS definer')){
      const f=[...plan.aggregateFunctions.map(f=>({...f,signature:`public.${f.name}(integer)`,names:['p_novel_id'],settings:['search_path=pg_catalog']})),
        ...plan.socialFunctions.map(f=>({...f,settings:['search_path=pg_catalog, public, pg_temp']}))].find(f=>f.signature===args[0]);
      assert.ok(f,args[0]);stage='workflow-definition';rows=[{owner:f.owner,definer:true,settings:f.settings,names:f.names,type:f.returnType,hash:f.definitionSha256}];
    }else throw Error('Unrecognized synthetic query');
    calls.push(stage);return {rows:change(stage,structuredClone(rows))};
  }};
  return {plan,config,client,calls};
}
test('new verifier traverses complete synthetic receipt without using real DB/TLS/admission',async()=>{
  const f=fixture();assertProductionPlan(f.plan);await verifyProductionConnection(f.client,f.config,{plan:f.plan});
  for(const stage of ['identity','columns','policies','functions','events','catalog','preserved','workflow-snapshot','trust'])assert.ok(f.calls.includes(stage),stage);
});
test('default PostgreSQL port is 5432 consistently in config and admission',async()=>{
  const f=fixture();
  f.config={...f.config,pool:{...f.config.pool,connectionString:f.config.pool.connectionString.replace(':5432','')}};
  await verifyProductionConnection(f.client,f.config,{plan:f.plan});
  assert.ok(f.calls.includes('trust'));
});
for(const stage of ['identity','schemas','tables','columns','rights','grant-options','sequences','functions','events','rls','policies','catalog','preserved',
  'workflow-snapshot','trust']){
  test(`new verifier rejects synthetic drift: ${stage}`,async()=>{
    const f=fixture((at,rows)=>{
      if(at!==stage)return rows;
      if(stage==='identity')rows[0].role='postgres';
      else if(stage==='schemas')rows[0].create=true;
      else if(stage==='columns')rows[0].refs=true;
      else if(stage==='rights')rows[0].broad=true;
      else if(stage==='grant-options')rows[0].delegated=true;
      else if(stage==='sequences')rows[0].extra=true;
      else if(stage==='catalog')rows[0].catalog.columns.push({name:'unreviewed'});
      else if(stage==='preserved')rows[0].fingerprint=digest('drift');
      else if(stage==='promotion-leak')rows[0].unexpected=true;
      else if(stage==='function-leak')rows[0].bad=true;
      else if(stage==='trust')rows[0].production_trust.schema.public_create=true;
      else if(stage==='promotion')rows[0].executable=false;
      else if(stage==='workflow-definition')rows[0].settings=['search_path=public'];
      else rows=[];
      return rows;
    });
    await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/admission rejected/);
  });
}
test('new verifier rejects TLS/endpoint/role/CA before metadata',async()=>{
  for(const change of [f=>f.client.connection.stream.authorized=false,f=>f.client.connection.stream.encrypted=false,
    f=>f.config={...f.config,expectedIdentity:{projectRef:f.plan.target.projectRef,role:'postgres'}},
    f=>f.config={...f.config,pool:{...f.config.pool,connectionString:f.config.pool.connectionString.replace(':5432',':6543')}},
    f=>f.config={...f.config,pool:{...f.config.pool,ssl:{...f.config.pool.ssl,ca:'wrong'}}}]){
    const f=fixture();change(f);await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/identity/);assert.equal(f.calls.length,0);
  }
});
test('new verifier rejects database CREATE, missing CONNECT proof or role membership',async()=>{
  for(const change of [r=>r.database_create=true,r=>r.database_connect=false,r=>delete r.database_create,r=>r.membership=true,
    r=>delete r.rolsuper,r=>delete r.ownership,r=>delete r.membership]){
    const f=fixture((stage,rows)=>{if(stage==='identity')change(rows[0]);return rows;});
    await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/identity/);
    assert.deepEqual(f.calls,['identity']);
  }
});

test('Production approval contract requires platform review and denies an unapproved copy',()=>{
  const pending=structuredClone(productionPlan);pending.review={status:'PENDING_OWNER_REVIEW'};
  assert.throws(()=>assertProductionPlan(pending),/review pending/);
  const f=fixture();delete f.plan.platformTrust;
  assert.throws(()=>assertProductionPlan(f.plan),/review pending/);
});


test('Render budget rejects pool2, missing overlap bound, excess processes and old role limit',async()=>{
  for(const change of [{maxPool:2},{roleConnectionLimit:1},{roleConnectionLimit:5},
    {maxConcurrentInstances:undefined},{maxConcurrentInstances:3},{nodeProcessesPerInstance:2},
    {aggregatePoolMax:1},{aggregatePoolMax:5},{status:'APPROVED_MEASURED_SINGLE_INSTANCE'}]){
    const f=fixture();Object.assign(f.plan.connectionBudget,change);
    assert.throws(()=>assertProductionPlan(f.plan),/review pending/);
  }
  for(const limit of [1,5,undefined]){
    const f=fixture((stage,rows)=>{if(stage==='identity')rows[0].rolconnlimit=limit;return rows;});
    await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/identity/);
  }
  const f=fixture();f.config={...f.config,pool:{...f.config.pool,max:2,min:2}};
  await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/identity/);
});

function ownerFixture(change){
  const f=fixture(change);
  f.plan.review=ownerReview(productionApprovalBinding(f.plan));
  f.plan.platformTrust={...f.plan.platformTrust,...f.plan.review};
  return f;
}
test('Owner approval contract traverses complete verifier without bypassing technical checks',async()=>{
  const f=ownerFixture();assertProductionPlan(f.plan);
  await verifyProductionConnection(f.client,f.config,{plan:f.plan});
  assert.ok(f.calls.includes('trust'));assert.ok(f.calls.includes('preserved'));
});
test('Owner approval contract rejects changed candidate bindings and mixed authorities',()=>{
  for(const change of [p=>p.schemaHashes.constraints='c'.repeat(64),p=>p.sqlSha256[Object.keys(p.sqlSha256)[0]]='c'.repeat(64),
    p=>p.platformTrust.identitySha256='c'.repeat(64),p=>p.review.provenance.kind='model-generated',
    p=>p.platformTrust.receiptSha256='c'.repeat(64),p=>p.platformTrust.status='APPROVED_INDEPENDENT_REVIEW',
    p=>p.review.status='APPROVED_INDEPENDENT_REVIEW']){
    const f=ownerFixture();change(f.plan);assert.throws(()=>assertProductionPlan(f.plan),/review pending/);
  }
});
test('Owner approval contract still denies TLS, ACL, schema, function and capability drift',async()=>{
  for(const stage of ['identity','columns','catalog','functions','preserved','trust']){
    const f=ownerFixture((at,rows)=>{
      if(at!==stage)return rows;
      if(stage==='identity')rows[0].role='postgres';
      else if(stage==='columns')rows[0].UPDATE=true;
      else if(stage==='catalog')rows[0].catalog.columns.push({name:'drift'});
      else if(stage==='functions')rows[0].definitionSha256='c'.repeat(64);
      else if(stage==='preserved')rows[0].fingerprint='c'.repeat(64);
      else rows[0].production_trust.schema.public_create=true;
      return rows;
    });
    await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/admission rejected/);
  }
  const f=ownerFixture();f.client.connection.stream.authorized=false;
  await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/admission rejected/);
});
test('Owner approval contract cannot enable a known blocked activation',async()=>{
  const f=ownerFixture();f.plan.activation={status:'BLOCKED'};
  assert.throws(()=>assertProductionPlan(f.plan),/review pending/);
  await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/review pending/);
  assert.equal(f.calls.length,0);
});

test('Production startup: measured-RTT replay must finish full admission inside unchanged deadline',{timeout:15000},async t=>{
  const f=fixture();
  class SyntheticTransport extends EventEmitter{
    constructor(){super();this.connection=f.client.connection;this._queryable=true;this._ending=false;}
    connect(cb){queueMicrotask(()=>cb(null));}
    async query(...args){
      await new Promise(resolve=>setTimeout(resolve,231));
      if(this._ending)throw Error('Synthetic transport closed');
      return f.client.query(...args);
    }
    end(cb){this._ending=true;this.emit('end');queueMicrotask(()=>cb?.());}
  }
  const state=createAdmittedPool(pg.Pool,{max:1,Client:SyntheticTransport,connectionTimeoutMillis:5000},
    c=>verifyProductionConnection(c,f.config,{plan:f.plan}));
  state.pool.on('error',()=>{});const start=performance.now();
  try{
    await state.initialize();assert.equal(state.ready(),true);
    assert.ok(f.calls.length<=20,'Bound Production metadata round trips');
    t.diagnostic(JSON.stringify({kind:'LOCAL_SYNTHETIC_RTT_REPLAY',roundTrips:f.calls.length,elapsedMs:Math.round(performance.now()-start)}));
  }catch(error){
    t.diagnostic(JSON.stringify({kind:'LOCAL_SYNTHETIC_RTT_REPLAY',diagnostic:databaseStartupDiagnostic(error),roundTrips:f.calls.length}));
    throw error;
  }finally{await state.pool.end();}
});

test('Production workflow snapshot preserves every gate on all seven functions',async t=>{
  const changes={owner:r=>r.owner='attacker',definer:r=>r.definer=false,type:r=>r.type='text',body:r=>r.hash=digest('drift'),
    settings:r=>r.settings=['search_path=public'],arguments:r=>r.names=['actor_from_client'],execute:r=>r.executable=false,
    effectiveLeak:r=>r.unexpected=true,missingAcl:r=>r.acl=[],publicAcl:r=>r.acl.push({role:'PUBLIC',privilege:'EXECUTE',grantable:false}),
    grantOption:r=>r.acl[0].grantable=true,wrongPrivilege:r=>r.acl[0].privilege='CREATE'};
  for(const [name,change] of Object.entries(changes))await t.test(name,async()=>{
    for(let index=0;index<7;index++){
      const f=fixture((stage,rows)=>{if(stage==='workflow-snapshot')change(rows[index]);return rows;});
      await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/workflow-acl/);
    }
  });
  for(const mutation of [rows=>rows.slice(0,6),rows=>rows.map(()=>rows[0])]){
    const f=fixture((stage,rows)=>stage==='workflow-snapshot'?mutation(rows):rows);
    await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/workflow-acl/);
  }
});

function forumFixture(change=(_stage,rows)=>rows){
  const f=fixture((stage,rows)=>{
    if(stage==='tables'){
      const next=[...rows.map(r=>r.tablename),'forum_saved_post'].sort().map(tablename=>({tablename}));
      return change(stage,next);
    }
    if(stage==='rights'){
      return change(stage,[...rows,{schema:'public',table:'forum_saved_post',del:false,broad:false,extra:false}]);
    }
    if(stage==='functions'){
      const forumRows=BE07_FORUM_FUNCTIONS.map(fn=>({
        name:fn.name,args:fn.args,owner:fn.owner,securityDefiner:true,returnType:fn.returnType,
        definitionSha256:digest(fn.signature),definition:`SYNTHETIC FORUM ${fn.name}`,
      }));
      return change(stage,[...rows,...forumRows].sort((a,b)=>a.name.localeCompare(b.name)));
    }
    if(stage==='catalog'){
      const next=structuredClone(rows);
      next[0].catalog.tables=[...next[0].catalog.tables.map(t=>({...t,rls:true})),{name:'forum_saved_post',rls:true}]
        .sort((a,b)=>a.name.localeCompare(b.name));
      return change(stage,next);
    }
    if(stage==='preserved'){
      return change(stage,[{
        fingerprint:rows[0].fingerprint,
        metadata:{
          acls:[{kind:'r',name:'public.forum_saved_post',owner:'postgres',grantee:'postgres',privilege_type:'SELECT',is_grantable:false}],
          functions:BE07_FORUM_FUNCTIONS.map(fn=>({
            signature:fn.signature.replace(/^public\./,''),
            owner:fn.owner,
            prosecdef:true,
          })),
        },
      }]);
    }
    if(stage==='workflow-snapshot'){
      const forumRows=BE07_FORUM_FUNCTIONS.map(fn=>({
        signature:fn.signature,
        owner:fn.owner,
        definer:true,
        type:fn.returnType,
        hash:digest(fn.signature),
        settings:[...fn.settings],
        names:fn.names.length?[...fn.names]:null,
        executable:true,
        unexpected:false,
        acl:[
          {role:f.plan.target.role,privilege:'EXECUTE',grantable:false},
          {role:'postgres',privilege:'EXECUTE',grantable:true},
        ],
      }));
      return change(stage,[...rows,...forumRows]);
    }
    return change(stage,rows);
  });
  f.config={...f.config,forumEnabled:true};
  return f;
}

test('parseDatabaseConfig enables forumEnabled only for explicit Production forum approval',()=>{
  const target=productionPlan.target;
  const ca=JSON.parse(readFileSync(new URL('./public-ca.fixture.json',import.meta.url))).pem;
  const baseEnv={
    DATABASE_PROFILE:productionPlan.mode,
    SUPABASE_PROJECT_REF:target.projectRef,
    SUPABASE_DB_ROLE:target.role,
    SUPABASE_DB_HOST:target.host,
    DATABASE_CA_FILE:resolve('synthetic-ca.pem'),
    DATABASE_URL:`postgresql://${target.role}.${target.projectRef}:synthetic@${target.host}:5432/postgres?schema=public`,
  };
  assert.equal(parseDatabaseConfig({...baseEnv,PRODUCTION_FORUM_ENABLED:'approved-production'},{readCa:()=>ca}).forumEnabled,true);
  for(const value of [undefined,'','true','approved']){
    assert.equal(parseDatabaseConfig({...baseEnv,PRODUCTION_FORUM_ENABLED:value},{readCa:()=>ca}).forumEnabled,false);
  }
  const localCfg=parseDatabaseConfig({DATABASE_PROFILE:'local',DATABASE_URL:'postgresql://u:p@127.0.0.1:5432/novely_reconcile_test?schema=public',PRODUCTION_FORUM_ENABLED:'approved-production'});
  assert.equal(localCfg.forumEnabled,false);
});

test('Production admission accepts verified BE07 Forum schema and 8 SECURITY DEFINER RPCs when forumEnabled is true',async()=>{
  const f=forumFixture();
  assertProductionPlan(f.plan);
  await verifyProductionConnection(f.client,f.config,{plan:f.plan});
  assert.ok(f.calls.includes('workflow-snapshot'));
  assert.ok(f.calls.includes('preserved'));
  assert.ok(f.calls.includes('trust'));
  assert.ok(f.calls.length<=20);
});

test('Production admission with forumEnabled rejects BE07 Forum drift and keeps BE01-BE06 gates intact',async()=>{
  const driftMutations=[
    (stage,rows)=>stage==='tables'?rows.filter(r=>r.tablename!=='forum_saved_post'):rows,
    (stage,rows)=>stage==='tables'?[...rows,{tablename:'z_unexpected_table'}]:rows,
    (stage,rows)=>{if(stage==='catalog')rows[0].catalog.tables.find(t=>t.name==='forum_saved_post').rls=false;return rows;},
    (stage,rows)=>{if(stage==='preserved')rows[0].metadata.acls.push({kind:'r',name:'public.forum_saved_post',owner:'postgres',grantee:'PUBLIC',privilege_type:'SELECT',is_grantable:false});return rows;},
    (stage,rows)=>{if(stage==='preserved')rows[0].metadata.acls=[];return rows;},
    (stage,rows)=>{if(stage==='preserved')rows[0].metadata.functions.push({signature:'novely_be07_rogue()',owner:'postgres',prosecdef:true});return rows;},
    (stage,rows)=>{if(stage==='preserved')rows[0].metadata.functions[0].prosecdef=false;return rows;},
    (stage,rows)=>stage==='functions'?rows.filter(r=>r.name!=='novely_be07_view'):rows,
    (stage,rows)=>stage==='functions'?[...rows,{name:'novely_be07_rogue',args:'',owner:'postgres',securityDefiner:true,returnType:'jsonb',definitionSha256:digest('x'),definition:'x'}]:rows,
    (stage,rows)=>{if(stage==='functions')rows.find(r=>r.name==='novely_be07_view').args='p_post_id text';return rows;},
    (stage,rows)=>{if(stage==='workflow-snapshot')rows.find(r=>r.signature==='public.novely_be07_categories()').settings=['search_path=public'];return rows;},
    (stage,rows)=>{if(stage==='workflow-snapshot')rows.find(r=>r.signature==='public.novely_be07_posts(text,bigint,text,integer,text,text,boolean,text,text,boolean,integer,integer)').acl.push({role:'PUBLIC',privilege:'EXECUTE',grantable:false});return rows;},
    (stage,rows)=>stage==='workflow-snapshot'?rows.slice(0,14):rows,
    (stage,rows)=>{if(stage==='identity')rows[0].role='postgres';return rows;},
    (stage,rows)=>{if(stage==='columns')rows[0].refs=true;return rows;},
    (stage,rows)=>stage==='policies'?[]:rows,
    (stage,rows)=>{if(stage==='trust')rows[0].production_trust.schema.public_create=true;return rows;},
  ];
  for(const mutate of driftMutations){
    const f=forumFixture(mutate);
    await assert.rejects(()=>verifyProductionConnection(f.client,f.config,{plan:f.plan}),/admission rejected/);
  }
});
