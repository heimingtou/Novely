// Only known messages and source locations; never SQL, parameters, arbitrary
// Error.message, stack headers, connection strings or authentication material.
export function databaseStartupDiagnostic(error){
  const chain=[],seen=new Set();
  for(let e=error;e&&chain.length<8&&!seen.has(e);e=e.cause){
    seen.add(e);
    const message=e.code==='28P01'?'postgres_authentication_rejected'
      :e.message==='Database admission deadline exceeded'?'admission_deadline'
      :e.message==='Database pool admission incomplete'?'pool_incomplete'
      :e.message==='timeout exceeded when trying to connect'?'pool_checkout_timeout'
      :/^Production admission rejected: [a-z-]+$/.test(e.message??'')?e.message
      :'details_redacted';
    const frames=String(e.stack??'').replaceAll('\\','/').split('\n').slice(1)
      .flatMap(line=>line.match(/backend\/(?:src\/database\/(?:prisma|admitted-pool|verify-production|verify-production-workflows|production-platform-trust|startup-diagnostic)\.js|node_modules\/(?:pg-pool\/index\.js|pg\/lib\/(?:client|connection)\.js|pg-protocol\/dist\/(?:parser|index)\.js|@prisma\/adapter-pg\/dist\/index\.(?:js|mjs))):\d{1,6}:\d{1,6}/g)??[]).slice(0,8);
    chain.push({code:/^(?:[0-9A-Z]{5}|DATABASE_[A-Z_]+|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE)$/.test(e.code??'')?e.code:null,message,frames,
      admissionElapsedMs:Number.isFinite(e.admissionElapsedMs)?e.admissionElapsedMs:null});
  }
  return {phase:['pool-admission','prisma-construction'].includes(error?.databasePhase)?error.databasePhase:null,chain};
}
