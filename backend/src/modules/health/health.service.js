export function getHealth() {
  return {
    status: "ok",
    service: "novely-backend",
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  };
}

export function createReadinessService({ repository, timeoutMs = 2_000, logger=console }) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new TypeError("Invalid readiness timeout.");
  let pending;
  let lastSignature,lastLoggedAt=0;
  const report=(stage,error)=>{
    const diagnostic={stage,...(error?databaseStartupDiagnostic(error):{}),probeTimeoutMs:timeoutMs};
    const signature=JSON.stringify(diagnostic);
    if(signature!==lastSignature||Date.now()-lastLoggedAt>=60000){
      lastSignature=signature;lastLoggedAt=Date.now();
      logger.error('[database] Readiness unavailable '+signature);
    }
  };
  return Object.freeze({
    async check() {
      // Coalesce simultaneous probes. A timed-out request never starts another
      // query while the previous one is still draining its driver/SQL timeout.
      pending ??= Promise.resolve().then(() => repository.checkConnection())
        .then((ready) => {if(ready!==true)report('probe_returned_false');return ready===true;},
          error=>{report('provider_error',error);return false;})
        .finally(() => { pending = undefined; });
      let timer;
      try {
        return await Promise.race([
          pending,
          new Promise((resolve) => { timer = setTimeout(() => {report('provider_pending');resolve(false);}, timeoutMs); }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
  });
}
import {databaseStartupDiagnostic} from '../../database/startup-diagnostic.js';
