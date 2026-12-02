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
      .flatMap(line=>line.match(/backend\/(?:src\/config\/database\.js|src\/database\/(?:prisma|admitted-pool|verify-production|verify-production-workflows|production-platform-trust|startup-diagnostic)\.js|node_modules\/(?:pg-pool\/index\.js|pg\/lib\/(?:client|connection)\.js|pg-protocol\/dist\/(?:parser|index)\.js|@prisma\/adapter-pg\/dist\/index\.(?:js|mjs))):\d{1,6}:\d{1,6}/g)??[]).slice(0,8);
    const ca={};
    if(e.code==='DATABASE_CA_INVALID'){
      const source=e.caDiagnostic??{};
      if(['path_not_absolute','read_failed','invalid_certificate','not_ca','hash_mismatch','certificate_time_invalid'].includes(source.reason))ca.reason=source.reason;
      for(const key of ['observedSha256','expectedSha256'])if(/^[a-f0-9]{64}$/.test(source[key]??''))ca[key]=source[key];
      for(const key of ['crlf','bom','lfOnlyWouldMatch','trimAndLfWouldMatch'])if(typeof source[key]==='boolean')ca[key]=source[key];
    }
    chain.push({code:/^(?:[0-9A-Z]{5}|DATABASE_[A-Z_]+|ENOENT|EACCES|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|ERR_DLOPEN_FAILED|CERT_HAS_EXPIRED|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|ERR_TLS_CERT_ALTNAME_INVALID)$/.test(e.code??'')?e.code:null,message,frames,
      ...(Object.keys(ca).length?{ca}:{}),
      admissionElapsedMs:Number.isFinite(e.admissionElapsedMs)?e.admissionElapsedMs:null});
  }
  return {phase:['configuration','client-acquisition','read-only-probe','pool-admission','prisma-construction'].includes(error?.databasePhase)?error.databasePhase:null,chain};
}
