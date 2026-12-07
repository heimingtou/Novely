import { getPrisma } from "../../database/prisma.js";
import { createTransactionRunner } from "../../database/transaction.js";
import { setActorContext } from "../../database/actor-context.js";

const sessionSelection = {
  userId: true, username: true, role: true, profile: { select: { avatar: true } },
};
export function createAuthRepository({ getClient = getPrisma } = {}) {
  const withTransaction = createTransactionRunner({ getClient });
  return Object.freeze({
    async findCredentials(identifier) {
      const where = identifier.includes("@") ? { email: identifier.toLowerCase() } : { username: identifier };
      return (await getClient()).user.findUnique({ where, select: { ...sessionSelection, passwordHash: true } });
    },
    async findByEmail(email) {
      return (await getClient()).user.findUnique({ where: { email: email.toLowerCase() }, select: sessionSelection });
    },
    async findSessionUser(userId) {
      return (await getClient()).user.findUnique({ where: { userId }, select: sessionSelection });
    },
    register(data, createSession) {
      return withTransaction(async (tx) => {
        // Explicit whitelist; role remains the database reader default.
        // Prisma create materializes static PSL defaults into the INSERT column list.
        // Keep DB-owned role/counters out of both the statement and required grants.
        const [user] = await tx.$queryRaw`INSERT INTO public.users(username,email,password_hash)
          VALUES(${data.username},${data.email},${data.passwordHash})
          RETURNING user_id AS "userId",username,role`;
        await setActorContext(tx, user.userId);
        const profile = await tx.profile.create({ data: { userId: user.userId }, select: { avatar: true } });
        // Signing errors also abort registration. No cookie is sent until commit succeeds.
        return createSession({ ...user, profile });
      });
    },
  });
}
