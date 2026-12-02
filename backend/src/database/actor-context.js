// IDs must come from a DB insert or a verified session reloaded from the database.
// Transaction-local context is reset on commit/rollback, never kept on a pool socket.
export async function setActorContext(tx, actorId) {
  if (!Number.isInteger(actorId) || actorId <= 0 || actorId > 2147483647) throw new TypeError("Invalid database actor.");
  await tx.$queryRaw`SELECT set_config('novely.actor_id',${String(actorId)},true)`;
}
