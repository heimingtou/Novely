import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {productionFunctionEvidence} from '../src/database/production-canonical.js';
import {assertProductionPlatformTrust,inspectProductionPlatformEvidence,productionPlatformIdentitySha256} from '../src/database/production-platform-trust.js';
import {verifySocialPrivileges} from '../src/database/verify-social-privileges.js';
import {platformFixture,platformReview} from './platform-trust.fixture.js';
const sha=text=>createHash('sha256').update(text).digest('hex');
function definitionFixture(name='set_updated_at',body="\nBEGIN\n RETURN NEW;\nEND;\n"){
  const type=name==='recalc_counters'?'void':'trigger';
  const definition=`CREATE OR REPLACE FUNCTION public.${name}()\n RETURNS ${type}\n LANGUAGE plpgsql\nAS $function$${body}$function$\n`;
  return {name,args:'',owner:'postgres',securityDefiner:false,returnType:type,definition,definitionSha256:sha(definition)};
}
for(const name of ['recalc_counters','set_updated_at','trg_chapter_likes_count','trg_comments_count','trg_follows_count','trg_novel_likes_count']){
  test(`${name}: exact LF and body CRLF both bind to reviewed LF; raw stays intact`,()=>{
    const lf=definitionFixture(name),raw={...lf,definition:lf.definition.replace('\nBEGIN\n RETURN NEW;\nEND;\n','\r\nBEGIN\r\n RETURN NEW;\r\nEND;\r\n')};
    raw.definitionSha256=sha(raw.definition);const before=JSON.stringify(raw);
    const evidence=productionFunctionEvidence(raw,lf);
    assert.equal(evidence.mode,'LEGACY_BODY_CRLF_TO_LF');assert.equal(evidence.rawSha256,raw.definitionSha256);
    assert.equal(evidence.canonicalSha256,lf.definitionSha256);assert.equal(JSON.stringify(raw),before);
    assert.equal(productionFunctionEvidence(lf,lf).mode,'EXACT');
  });
}
for(const [label,mutate]of Object.entries({semantic:f=>f.definition=f.definition.replace('RETURN NEW','RETURN OLD'),
  whitespace:f=>f.definition=f.definition.replace(' RETURN NEW','  RETURN NEW'),
  headerEol:f=>f.definition=f.definition.replace('()\n','()\r\n'),
  schema:f=>f.definition=f.definition.replace('public.','pg_temp.'),
  owner:f=>f.owner='attacker',definer:f=>f.securityDefiner=true,args:f=>f.args='actor integer',
  unknownName:f=>f.name='novely_be06_view'})){
  test(`canonicalization rejects ${label} drift`,()=>{
    const expected=definitionFixture(),actual=definitionFixture();
    actual.definition=actual.definition.replace('\nBEGIN\n RETURN NEW;\nEND;\n','\r\nBEGIN\r\n RETURN NEW;\r\nEND;\r\n');
    mutate(actual);actual.definitionSha256=sha(actual.definition);
    assert.throws(()=>productionFunctionEvidence(actual,expected),/rejected/);
  });
}
test('canonicalization never changes multiline string or nested dollar literal data',()=>{
  for(const body of ["\nBEGIN\n PERFORM 'a\nb';\n RETURN NEW;\nEND;\n",'\nBEGIN\n PERFORM $x$a$x$;\n RETURN NEW;\nEND;\n']){
    const expected=definitionFixture('set_updated_at',body),raw={...expected,definition:expected.definition.replace(body,body.replaceAll('\n','\r\n'))};
    raw.definitionSha256=sha(raw.definition);assert.throws(()=>productionFunctionEvidence(raw,expected),/rejected/);
  }
  const f=definitionFixture();assert.throws(()=>productionFunctionEvidence({...f,definitionSha256:'0'.repeat(64)},f),/rejected/);
});
test('Production platform baseline/candidate require distinct runtime inventory and independent provenance',()=>{
  for(const phase of ['baseline','candidate']){
    const s=platformFixture({baseline:phase==='baseline'}),review=platformReview(s);
    assert.equal(inspectProductionPlatformEvidence(s,{phase}).status,'STRUCTURAL_MATCH_PENDING_INDEPENDENT_REVIEW');
    assert.equal(assertProductionPlatformTrust(s,review,{phase}).status,'PASS');
    for(const r of [undefined,{...review,status:'PENDING'},{...review,identitySha256:'0'.repeat(64)},
      {...review,sourceGitSha:null},{...review,evidenceReceiptSha256:null},{...review,projectRef:'bcttdqldlvqtmepxhxwz'}])
      assert.throws(()=>assertProductionPlatformTrust(s,r,{phase}),/rejected/);
    assert.throws(()=>assertProductionPlatformTrust(s,review,{phase:phase==='candidate'?'baseline':'candidate'}),/rejected/);
  }
});
for(const [label,change]of Object.entries({publicCreate:s=>s.schema.public_create=true,
  cliSuper:s=>s.roles.find(r=>r.rolname==='cli_login_postgres').rolsuper=true,
  cliInherit:s=>s.roles.find(r=>r.rolname==='cli_login_postgres').rolinherit=true,
  cliCreateRole:s=>s.roles.find(r=>r.rolname==='cli_login_postgres').rolcreaterole=true,
  cliExpiryMissing:s=>s.roles.find(r=>r.rolname==='cli_login_postgres').rolvaliduntil=null,
  cliExpiryMalformed:s=>s.roles.find(r=>r.rolname==='cli_login_postgres').rolvaliduntil='unproven',
  cliGrantor:s=>s.memberships[0].grantor='postgres',cliAdmin:s=>s.memberships[0].admin_option=true,
  cliIncoming:s=>s.memberships.push({role:'cli_login_postgres',member:'anon',grantor:'supabase_admin',admin_option:false,inherit_option:false,set_option:true}),
  cliOwnership:s=>s.cliOwnership.push({kind:'relation',schema:'public',name:'synthetic'}),
  cliSettings:s=>s.roleSecuritySettings.push({rolname:'cli_login_postgres',settings:['role=postgres']}),
  runtimeInherit:s=>s.memberships[1].inherit_option=true,runtimeSet:s=>s.memberships[1].set_option=true,
  runtimeWrongGrantor:s=>s.memberships[1].grantor='postgres',runtimeMissingEdge:s=>s.memberships.pop(),
  runtimeOutgoing:s=>s.memberships.push({role:'postgres',member:'novely_runtime_prod',grantor:'supabase_admin',admin_option:false,inherit_option:false,set_option:true}),
  missingGraph:s=>s.capabilities.pop(),duplicatePair:s=>s.capabilities[1]={...s.capabilities[0]},
  missingField:s=>delete s.roles[0].rolbypassrls,unknownGrantor:s=>s.memberships[0].grantor='unobserved'})){
  test(`Production trust rejects ${label} even with recomputed synthetic attestation`,()=>{
    const s=platformFixture();change(s);
    const review={...platformReview(platformFixture()),identitySha256:productionPlatformIdentitySha256(s)};
    assert.throws(()=>assertProductionPlatformTrust(s,review),/rejected/);
  });
}
for(const permission of ['inherit','set_role','admin']){
  test(`untrusted ${permission} path to owner or CLI cannot use a platform exception`,()=>{
    for(const target of ['postgres','cli_login_postgres']){
      const s=platformFixture(),review=platformReview(s);
      s.capabilities.find(c=>c.source==='anon'&&c.target===target)[permission]=true;
      assert.throws(()=>assertProductionPlatformTrust(s,review),/rejected/);
    }
  });
}
test('mixed SET then ADMIN capability path is rejected; no name-only trust',()=>{
  const s=platformFixture(),review=platformReview(s);
  s.capabilities.find(c=>c.source==='anon'&&c.target==='authenticated').set_role=true;
  s.capabilities.find(c=>c.source==='authenticated'&&c.target==='postgres').admin=true;
  assert.throws(()=>assertProductionPlatformTrust(s,review),/rejected/);
});
test('malformed graph rows and missing evidence fail closed',()=>{
  const review=platformReview(platformFixture());
  for(const field of ['roles','memberships','capabilities','roleSecuritySettings','cliOwnership']){
    const missing=platformFixture();delete missing[field];
    assert.throws(()=>assertProductionPlatformTrust(missing,review),/rejected/);
    const malformed=platformFixture();malformed[field]=[null];
    assert.throws(()=>assertProductionPlatformTrust(malformed,review),/rejected/);
  }
});
test('Local/Staging Social schema trust still rejects CLI unsafe paths',async()=>{
  const client={async query(sql,parameters){
    assert.ok(sql.includes('WITH untrusted AS'));assert.ok(!parameters[1].includes('cli_login_postgres'));
    return {rows:[{runtime_exists:true,public_create:false,unsafe_path:true}]};}};
  await assert.rejects(()=>verifySocialPrivileges(client,[],'novely_auth_staging'),/rejected/);
});
