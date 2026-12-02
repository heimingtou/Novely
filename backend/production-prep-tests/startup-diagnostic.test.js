import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseStartupDiagnostic} from '../src/database/startup-diagnostic.js';

test('startup diagnostics retain nested admission cause/frames while removing arbitrary messages and credentials',()=>{
  const secret='synthetic_password_never_log_this';
  const inner=new Error('Database admission deadline exceeded');inner.admissionElapsedMs=6001;
  inner.stack='Error: Database admission deadline exceeded\n at backend/src/database/admitted-pool.js:28:10';
  const middle=new Error('Database pool admission incomplete',{cause:inner});middle.code='DATABASE_ADMISSION_FAILED';
  const outer=new Error('postgresql://user:'+secret+'@host/db',{cause:middle});outer.databasePhase='pool-admission';
  outer.stack='Error: '+secret+'\n at https://user:'+secret+'@host/db\n at backend/src/database/prisma.js:42:10';
  const result=databaseStartupDiagnostic(outer),text=JSON.stringify(result);
  assert.equal(result.phase,'pool-admission');assert.equal(result.chain.length,3);
  assert.equal(result.chain[2].message,'admission_deadline');assert.equal(result.chain[2].admissionElapsedMs,6001);
  assert.ok(result.chain[0].frames.includes('backend/src/database/prisma.js:42:10'));
  assert.equal(text.includes(secret),false);assert.equal(text.includes('postgresql:'),false);
});
test('startup diagnostics bound cyclic causes and redact unknown codes/stack paths',()=>{
  const error=new Error('secret');error.cause=error;error.code='secret_token';
  error.stack='Error: secret\n at backend/src/leaked_secret.js:1:2';
  const result=databaseStartupDiagnostic(error);assert.equal(result.chain.length,1);
  assert.equal(result.chain[0].code,null);assert.deepEqual(result.chain[0].frames,[]);
});
test('startup diagnostics preserve pg-protocol authentication frames without a password message',()=>{
  const error=new Error('synthetic private credential must not appear');error.code='28P01';
  error.stack='Error: synthetic private credential must not appear\n at Parser.parseErrorMessage (C:\\Novely\\Novely\\backend\\node_modules\\pg-protocol\\dist\\parser.js:285:98)';
  const result=databaseStartupDiagnostic(error),text=JSON.stringify(result);
  assert.equal(result.chain[0].message,'postgres_authentication_rejected');
  assert.deepEqual(result.chain[0].frames,['backend/node_modules/pg-protocol/dist/parser.js:285:98']);
  assert.equal(text.includes('private credential'),false);
});
