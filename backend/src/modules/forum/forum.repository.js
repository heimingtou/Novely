// Fixed BE07 Forum workflow allowlist; all caller values are bound parameters.
export const forumRepository = {
  async call(tx, kind, args = []) {
    let rows;
    if (kind === "categories") {
      rows = await tx.$queryRaw`SELECT public.novely_be07_categories() AS data`;
    } else if (kind === "posts") {
      rows = await tx.$queryRaw`SELECT public.novely_be07_posts(
        ${args[0]}::text,
        ${args[1]}::bigint,
        ${args[2]}::text,
        ${args[3]}::integer,
        ${args[4]}::text,
        ${args[5]}::text,
        ${args[6]}::boolean,
        ${args[7]}::text,
        ${args[8]}::text,
        ${args[9]}::boolean,
        ${args[10]}::integer,
        ${args[11]}::integer
      ) AS data`;
    } else if (kind === "comments") {
      rows = await tx.$queryRaw`SELECT public.novely_be07_comments(
        ${args[0]}::text,
        ${args[1]}::bigint,
        ${args[2]}::text,
        ${args[3]}::bigint,
        ${args[4]}::boolean,
        ${args[5]}::integer,
        ${args[6]}::integer
      ) AS data`;
    } else if (kind === "reaction") {
      rows = await tx.$queryRaw`SELECT public.novely_be07_reaction(${args[0]}::bigint, ${args[1]}::text, ${args[2]}::text) AS data`;
    } else if (kind === "save") {
      rows = await tx.$queryRaw`SELECT public.novely_be07_save(${args[0]}::bigint, ${args[1]}::text) AS data`;
    } else if (kind === "view") {
      rows = await tx.$queryRaw`SELECT public.novely_be07_view(${args[0]}::bigint) AS data`;
    } else if (kind === "report") {
      rows = await tx.$queryRaw`SELECT public.novely_be07_report(${args[0]}::bigint, ${args[1]}::text) AS data`;
    } else if (kind === "userPosts") {
      rows = await tx.$queryRaw`SELECT public.novely_be07_user_posts(${args[0]}::integer, ${args[1]}::integer) AS data`;
    } else {
      throw new TypeError("Unknown forum workflow");
    }
    return rows[0].data;
  },
};
