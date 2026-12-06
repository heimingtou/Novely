// Fixed BE06.7 Notifications workflow allowlist; all caller values are bound parameters.
export const notificationsRepository = {
  async call(tx, kind, args = []) {
    let rows;
    if (kind === "list") {
      rows = await tx.$queryRaw`SELECT public.novely_be06_notifications_list(
        ${args[0]}::boolean,
        ${args[1]}::integer,
        ${args[2]}::integer
      ) AS data`;
    } else if (kind === "read") {
      rows = await tx.$queryRaw`SELECT public.novely_be06_notifications_read(
        ${args[0]}::text,
        ${args[1]}::bigint
      ) AS data`;
    } else if (kind === "create") {
      rows = await tx.$queryRaw`SELECT public.novely_be06_notifications_create(
        ${args[0]}::integer,
        ${args[1]}::text,
        ${args[2]}::text,
        ${args[3]}::text,
        ${args[4]}::text
      ) AS data`;
    } else {
      throw new TypeError("Unknown notifications workflow");
    }
    return rows[0].data;
  },
};
