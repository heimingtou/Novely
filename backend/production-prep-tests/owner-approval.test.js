import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerReview,platformFixture} from './platform-trust.fixture.js';
import {isApprovedProductionReview} from '../src/database/production-approval.js';
import {assertProductionPlatformTrust,productionPlatformIdentitySha256} from '../src/database/production-platform-trust.js';

test('Owner approval contract records authority without inventing an independent reviewer',()=>{
  const r=ownerReview();assert.equal(isApprovedProductionReview(r),true);
  assert.equal(r.reviewer,null);assert.equal(r.independentReview,false);
  assert.equal(isApprovedProductionReview({status:'APPROVED_OWNER_REVIEW'}),false);
});
for(const key of ['authority','reviewer','independentReview','projectRef','sourceGitSha','receiptSha256',
  'candidateBindingSha256','provenance','acceptedLimitations','scopes']){
  test(`Owner approval contract fails closed without ${key}`,()=>{
    const r=ownerReview();delete r[key];assert.equal(isApprovedProductionReview(r),false);
  });
}
test('Owner approval contract rejects false provenance, fake reviewer and missing acknowledged limitations',()=>{
  for(const change of [r=>r.reviewer='anonymous independent reviewer',r=>r.independentReview=true,
    r=>r.authority='codex',r=>r.projectRef='bcttdqldlvqtmepxhxwz',r=>r.sourceGitSha='unknown',
    r=>r.receiptSha256='',r=>r.provenance.kind='inferred',r=>r.provenance.recordedAt='unknown',
    r=>r.provenance.authorizationSha256='',r=>r.scopes.pop(),r=>r.acceptedLimitations.pop()]){
    const r=ownerReview();change(r);assert.equal(isApprovedProductionReview(r),false);
  }
});
test('Owner approval contract retains exact platform evidence and rejects drift despite risk acceptance',()=>{
  const s=platformFixture(),r={...ownerReview(),evidenceReceiptSha256:'c'.repeat(64),identitySha256:productionPlatformIdentitySha256(s)};
  assert.equal(assertProductionPlatformTrust(s,r).status,'PASS');
  for(const change of [v=>v.schema.public_create=true,v=>v.roles.find(x=>x.rolname==='cli_login_postgres').rolsuper=true,
    v=>v.memberships.find(x=>x.role==='novely_runtime_prod').set_option=true,v=>v.capabilities.pop()]){
    const v=structuredClone(s);change(v);assert.throws(()=>assertProductionPlatformTrust(v,r),/platform trust/);
  }
});
