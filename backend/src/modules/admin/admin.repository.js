// Fixed BE08 Admin & Analytics workflow allowlist; all caller values are bound parameters.
export const adminRepository = {
  async call(tx, kind, args = []) {
    let rows;
    if (kind === "overview") {
      rows = await tx.$queryRaw`SELECT public.novely_be08_analytics_overview(${args[0]}::integer) AS data`;
    } else if (kind === "usersList") {
      rows = await tx.$queryRaw`SELECT public.novely_be08_users_list(
        ${args[0]}::text,
        ${args[1]}::text,
        ${args[2]}::integer,
        ${args[3]}::integer
      ) AS data`;
    } else if (kind === "userRole") {
      rows = await tx.$queryRaw`SELECT public.novely_be08_user_role(
        ${args[0]}::integer,
        ${args[1]}::text
      ) AS data`;
    } else if (kind === "novelsList") {
      rows = await tx.$queryRaw`SELECT public.novely_be08_novels_list(
        ${args[0]}::text,
        ${args[1]}::text,
        ${args[2]}::integer,
        ${args[3]}::integer
      ) AS data`;
    } else if (kind === "novelModeration") {
      rows = await tx.$queryRaw`SELECT public.novely_be08_novel_moderation(
        ${args[0]}::integer,
        ${args[1]}::text
      ) AS data`;
    } else if (kind === "reports") {
      rows = await tx.$queryRaw`SELECT public.novely_be08_reports(
        ${args[0]}::text,
        ${args[1]}::bigint,
        ${args[2]}::text,
        ${args[3]}::boolean,
        ${args[4]}::integer,
        ${args[5]}::integer
      ) AS data`;
    } else {
      throw new TypeError("Unknown admin workflow");
    }
    return rows[0].data;
  },
};
