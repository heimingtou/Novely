import { setActorContext } from "../../database/actor-context.js";

// All methods receive the same Prisma transaction; no independent pool/query here.
export const usersWriteRepository = Object.freeze({
  async lockUsers(tx, actorId, targetId = actorId) {
    await setActorContext(tx, actorId);
    if (actorId !== targetId) {
      // UPDATE RLS also filters SELECT FOR UPDATE. Ordered advisory locks serialize
      // toggles without allowing direct UPDATE of another user's business columns.
      for (const id of [actorId, targetId].sort((a, b) => a - b)) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(3505,${id})::text`;
      }
      const own = await tx.$queryRaw`SELECT user_id FROM public.users WHERE user_id=${actorId} FOR UPDATE`;
      const target = await tx.user.findUnique({ where: { userId: targetId }, select: { userId: true } });
      return [...own, ...(target ? [{ user_id: target.userId }] : [])];
    }
    return tx.$queryRaw`SELECT user_id FROM public.users
      WHERE user_id IN (${actorId},${targetId}) ORDER BY user_id FOR UPDATE`;
  },
  currentAvatar(tx, userId) {
    return tx.profile.findUnique({ where: { userId }, select: { avatar: true } });
  },
  async updateProfile(tx, userId, input, avatar) {
    await tx.user.update({ where: { userId }, data: {
      username: input.username, email: input.email, updatedAt: new Date(),
    }, select: { userId: true } });
    const data = { bio: input.bio || null, birthday: input.birthday ? new Date(input.birthday + "T00:00:00Z") : null,
      gender: input.gender || null, phoneNumber: input.phone || null, fbLink: input.facebook || null, avatar };
    await tx.profile.upsert({ where: { userId }, create: { userId, ...data }, update: data, select: { userId: true } });
  },
  findFollow(tx, followerId, followId) {
    return tx.follow.findUnique({ where: { followerId_followId: { followerId, followId } }, select: { followerId: true } });
  },
  changeFollow(tx, followerId, followId, following) {
    return following
      ? tx.follow.delete({ where: { followerId_followId: { followerId, followId } }, select: { followerId: true } })
      : tx.follow.create({ data: { followerId, followId }, select: { followerId: true } });
  },
});
