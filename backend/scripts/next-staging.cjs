// Avoid forwarding --env-file through Next's worker NODE_OPTIONS on Node 24.
process.loadEnvFile('C:/Novely_Backups/novely-next-staging.env');
if(process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://bcttdqldlvqtmepxhxwz.supabase.co'
 || process.env.NOVELY_BACKEND_URL!=='http://127.0.0.1:4000')throw Error('Staging target mismatch');
process.env.NODE_ENV=process.argv[2]==='dev'?'development':'production';
const cli=require.resolve('next/dist/bin/next');
process.argv=[process.argv[0],cli,...process.argv.slice(2)];
require(cli);
