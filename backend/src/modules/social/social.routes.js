import {Router} from 'express';
import {z} from 'zod';
import {createAuthRepository} from '../auth/auth.repository.js';
import {createAuthService} from '../auth/auth.service.js';
import {createSessionTokens} from '../auth/token.js';
import {sessionCookie} from '../auth/session.js';
import {positiveId} from '../novels/novel-input.js';
import {ApiError} from '../../shared/errors/api-error.js';
import {createSocialService} from './social.service.js';
const text=(max)=>z.string().trim().refine(s=>[...s].length>=1&&[...s].length<=max,'Nội dung tương tác vượt giới hạn.');
const bigint=z.string().regex(/^[1-9]\d*$/).refine(s=>/^[1-9]\d*$/.test(s)&&s.length<=19&&BigInt(s)<=9223372036854775807n);
const empty=z.object({}).strict();
const parse=(schema,value)=>{const r=schema.safeParse(value);if(!r.success)throw new ApiError(400,'VALIDATION_ERROR',r.error.issues[0].message);return r.data;};
const paging=z.object({page:z.coerce.number().int().min(1).max(2147483647).default(1),limit:z.coerce.number().int().min(1).max(100).default(20),parentId:bigint.optional()}).strict();
export function createSocialRouter({getClient,config={}}={}){
 const router=Router(),service=createSocialService({getClient});
 const auth=createAuthService({repository:createAuthRepository({getClient}),tokens:createSessionTokens({secret:config.authSecret})});
 router.use(async(req,res,next)=>{
  res.set('Cache-Control','no-store');res.vary('Cookie');
  if(!config.socialEnabled)throw new ApiError(503,'SOCIAL_NOT_ENABLED','Social chưa được kích hoạt.');
  if(req.method!=='GET'&&!config.corsOrigins?.includes(req.get('Origin')))throw new ApiError(403,'ORIGIN_DENIED','Origin không được phép truy cập API.');
  const publicRead=req.method==='GET'&&!req.path.endsWith('/me');
  const guestView=req.method==='POST'&&/^\/chapters\/[^/]+\/views\/?$/.test(req.path);
  req.socialActor=publicRead?null:await auth.me(sessionCookie(req));
  if(!publicRead&&!guestView&&!req.socialActor)throw new ApiError(401,'UNAUTHORIZED','Bạn cần đăng nhập.');
  next();
 });
 for(const [path,kind]of [['novels','novel'],['chapters','chapter']]){
  for(const [method,suffix,action]of [['get','','count'],['get','/me','own'],['put','/me','put'],['delete','/me','delete']]){
   router[method](`/${path}/:id/likes${suffix}`,async(req,res)=>{
    if(method!=='get')parse(empty,req.body??{});
    parse(empty,req.query);res.json({data:await service(req.socialActor,'like',[kind,positiveId(req.params.id),action],method!=='get')});
   });
  }
 }
 router.get('/chapters/:id/comments',async(req,res)=>{const q=parse(paging,req.query);res.json(await service(null,'comments',['list',positiveId(req.params.id),null,q.parentId??null,q.page,q.limit]));});
 router.post('/chapters/:id/comments',async(req,res)=>{const b=parse(z.object({content:text(1500),parentId:bigint.nullable().optional()}).strict(),req.body);res.status(201).json({data:await service(req.socialActor,'comments',['create',positiveId(req.params.id),b.content,b.parentId??null,1,20],true)});});
 for(const [method,action]of [['patch','edit'],['delete','delete']])router[method]('/comments/:id',async(req,res)=>{const b=parse(method==='patch'?z.object({content:text(1500)}).strict():empty,req.body??{});res.json({data:await service(req.socialActor,'comments',[action,parse(bigint,req.params.id),b.content??null,null,1,20],true)});});
 for(const [method,suffix,action]of [['get','','list'],['get','/me','own'],['put','/me','put'],['delete','/me','delete']])router[method](`/novels/:id/reviews${suffix}`,async(req,res)=>{
  const q=parse(paging.omit({parentId:true}),req.query),b=method==='put'?parse(z.object({rating:z.number().int().min(1).max(5),content:z.string().trim().refine(s=>[...s].length<=3000).nullable().optional()}).strict(),req.body):parse(empty,req.body??{});
  const result=await service(req.socialActor,'reviews',[action,positiveId(req.params.id),b.rating??null,b.content??null,q.page,q.limit],method!=='get');res.json(action==='list'?result:{data:result});
 });
 router.post('/chapters/:id/views',async(req,res)=>{parse(empty,req.body??{});res.json({data:await service(req.socialActor,'view',[positiveId(req.params.id)],true)});});
 return router;
}
