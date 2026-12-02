// Source-reviewed target, never inferred from DATABASE_URL or a live snapshot.
export const PRODUCTION_PROFILE = 'supabase-social-production';
export const PRODUCTION_TARGET = Object.freeze({
  projectRef:'sctbtzvlzrhrhqveceln',host:'aws-0-ap-southeast-2.pooler.supabase.com',
  port:5432,database:'postgres',role:'novely_runtime_prod',postgresMajor:17,
  caSha256:'700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7',
});
export const PRODUCTION_WEB_ORIGIN = 'https://novely-two.vercel.app';

// Render Free: one process per instance; account for old/new deployment overlap.
export const PRODUCTION_POOL_MAX = 1;
export const PRODUCTION_MAX_CONCURRENT_INSTANCES = 2;
export const PRODUCTION_ROLE_LIMIT = 2;
