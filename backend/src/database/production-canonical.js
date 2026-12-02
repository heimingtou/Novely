import {createHash} from 'node:crypto';

const legacy=new Set(['recalc_counters','set_updated_at','trg_chapter_likes_count',
  'trg_comments_count','trg_follows_count','trg_novel_likes_count']);
const sha=value=>createHash('sha256').update(value).digest('hex');

// Production only: PC02.3A proved the six backup bodies match Production raw
// hashes and the reviewed LF hashes after replacing CRLF body separators only.
// Return both hashes; never rewrite raw evidence or normalize arbitrary SQL.
export function productionFunctionEvidence(actual,expected){
  const reject=()=>{throw Error('Production admission rejected: function canonicalization');};
  if(!actual||!expected||typeof actual.definition!=='string'
    ||sha(actual.definition)!==actual.definitionSha256)reject();
  const {definition,...descriptor}=actual;
  if(actual.definitionSha256===expected.definitionSha256)
    return {descriptor,rawSha256:actual.definitionSha256,canonicalSha256:actual.definitionSha256,mode:'EXACT'};
  const type=actual.name==='recalc_counters'?'void':'trigger';
  const prefix=`CREATE OR REPLACE FUNCTION public.${actual.name}()\n RETURNS ${type}\n LANGUAGE plpgsql\nAS $function$`;
  const suffix='$function$\n';
  if(!legacy.has(actual.name)||actual.args!==''||actual.owner!=='postgres'||actual.securityDefiner!==false
    ||actual.returnType!==type||!definition.startsWith(prefix)||!definition.endsWith(suffix))reject();
  const body=definition.slice(prefix.length,-suffix.length);
  // These six source-reviewed bodies contain no nested dollar literals or
  // multiline SQL string literals. A newline inside a literal is data, not EOL.
  if(body.includes('$')||[...body.matchAll(/'(?:''|[^'])*'/g)].some(m=>/[\r\n]/.test(m[0])))reject();
  const canonical=prefix+body.replaceAll('\r\n','\n')+suffix;
  if(canonical.includes('\r')||sha(canonical)!==expected.definitionSha256)reject();
  return {descriptor:{...descriptor,definitionSha256:expected.definitionSha256},
    rawSha256:actual.definitionSha256,canonicalSha256:expected.definitionSha256,mode:'LEGACY_BODY_CRLF_TO_LF'};
}
