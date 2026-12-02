// Fixed workflow allowlist; all caller values are bound parameters.
export const socialRepository = {
 async call(tx,kind,args){
  let rows;
  if(kind==='like') rows=await tx.$queryRaw`SELECT public.novely_be06_like(${args[0]}::text,${args[1]}::integer,${args[2]}::text) AS data`;
  else if(kind==='comments') rows=await tx.$queryRaw`SELECT public.novely_be06_comments(${args[0]}::text,${args[1]}::bigint,${args[2]}::text,${args[3]}::bigint,${args[4]}::integer,${args[5]}::integer) AS data`;
  else if(kind==='reviews') rows=await tx.$queryRaw`SELECT public.novely_be06_reviews(${args[0]}::text,${args[1]}::integer,${args[2]}::integer,${args[3]}::text,${args[4]}::integer,${args[5]}::integer) AS data`;
  else if(kind==='view') rows=await tx.$queryRaw`SELECT public.novely_be06_view(${args[0]}::integer) AS data`;
  else throw new TypeError('Unknown social workflow');
  return rows[0].data;
 }
};
