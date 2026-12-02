import { createTransactionRunner } from "../../database/transaction.js";
import { getPrisma } from '../../database/prisma.js';
import { admissionReady } from '../../database/admitted-pool.js';

export function createHealthRepository({ getClient } = {}) {
  return Object.freeze({
    async checkConnection() {
      let phase='client-acquisition';
      try {
        const client = await (getClient ?? getPrisma)();
        if (!admissionReady(client)) return false;
        const runTransaction = createTransactionRunner({ getClient: async () => client });
        phase='read-only-probe';
        const connected = await runTransaction(async (transaction) => {
          // These settings are local to this read-only transaction, not DDL/data.
          await transaction.$executeRaw`SET TRANSACTION READ ONLY`;
          await transaction.$executeRaw`SET LOCAL statement_timeout = '1000ms'`;
          const rows = await transaction.$queryRaw`SELECT 1::integer AS ok`;
          return rows.length === 1 && rows[0].ok === 1;
        }, { maxWait: 1_000, timeout: 1_500 });
        return connected && admissionReady(client);
      } catch(error){error.databasePhase??=phase;throw error;}
    },
  });
}
