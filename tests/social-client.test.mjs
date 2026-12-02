import test from 'node:test';
import assert from 'node:assert/strict';
import {commentText,reviewInput,commentId,socialBoundary,socialResult} from '../src/lib/social-model.mjs';
import {createTranslator} from '../src/lib/i18n/messages.mjs';

test('Social labels retain Unicode and translate in both supported locales',()=>{
 const en=createTranslator('en'),vi=createTranslator('vi');
 for(const [source,translated]of [['Yêu thích truyện','Like novel'],['Yêu thích chương','Like chapter'],['Đánh giá truyện','Novel reviews'],['Sửa bình luận','Edit comment'],['Nội dung phản hồi','Reply content']]){
  assert.equal(en(source),translated);assert.equal(vi(source),source);
 }
});

test('Unicode boundaries match plaintext contracts, BigInt identifiers never lose precision',()=>{
 assert.equal(commentText(' 🌿 '.trim().repeat(1500)), '🌿'.repeat(1500));
 assert.throws(()=>commentText('🌿'.repeat(1501)),/1.500/);assert.throws(()=>commentText('  '));
 assert.equal(commentText('<script>safe text</script>'),'<script>safe text</script>');
 assert.equal(reviewInput({rating:1,content:'🌿'.repeat(3000)}).content.length,6000);
 assert.throws(()=>reviewInput({rating:5,content:'🌿'.repeat(3001)}),/3.000/);
 assert.deepEqual(reviewInput({rating:5,content:'  '}),{rating:5,content:null});
 for(const rating of [0,6,1.5,'5',NaN])assert.throws(()=>reviewInput({rating}));
 for(const id of ['9007199254740993','9223372036854775807'])assert.equal(commentId(id),id);
 for(const id of [9007199254740993,'9223372036854775808','01','1e0','-1','0'])assert.throws(()=>commentId(id));
});
test('double-submit lock is synchronous, invalidation suppresses stale reads and writes',async()=>{
 const boundary=socialBoundary(1,7);boundary.activate();let resolve,calls=0;
 const one=boundary.mutate(()=>{calls++;return new Promise(r=>resolve=r);});
 assert.equal(await boundary.mutate(()=>calls++),null);assert.equal(calls,1);
 boundary.invalidate();resolve({ok:true,data:{liked:true}});assert.equal(await one,null);
 boundary.activate();let complete;const read=boundary.read(()=>new Promise(r=>complete=r));boundary.invalidate();complete({ok:true});assert.equal(await read,null);
 assert.equal(await boundary.mutate(()=>calls++),null);assert.equal(calls,1);
});
test('unknown outcomes are surfaced once, GET reconciliation never replays the mutation',async()=>{
 const boundary=socialBoundary(1,7);boundary.activate();let writes=0,reads=0;
 const result=await boundary.mutate(async()=>{
  const response=await socialResult(()=>{writes++;throw Error('secret SQL detail');});
  const current=await boundary.read(async()=>{reads++;return {liked:true};});
  return {response,current};
 });
 assert.equal(writes,1);assert.equal(reads,1);assert.equal(result.response.status,503);assert.equal(result.current.liked,true);
 assert.ok(!JSON.stringify(result).includes('secret'));
});
