import { Router } from "express";
import { createAuthRepository } from "../auth/auth.repository.js";
import { createAuthService } from "../auth/auth.service.js";
import { createSessionTokens } from "../auth/token.js";
import { sessionCookie } from "../auth/session.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { createWriterRepository } from "./writer.repository.js";
import { createWriterReadService } from "./writer-read.service.js";
import { createWriterWriteService } from "./writer-write.service.js";
import { readNovelInput,readChapterInput } from "./novel-write-input.js";

export function createWriterRouter({getClient,config={},coverStorage,logger}={}) {
  const router=Router(),auth=createAuthService({repository:createAuthRepository({getClient}),tokens:createSessionTokens({secret:config.authSecret})});
  const service=createWriterReadService({repository:createWriterRepository({getClient,libraryPrivacy:config.libraryPrivacy})});
  const write=createWriterWriteService({getClient,coverStorage,logger});
  router.use((_request,response,next)=>{response.set("Cache-Control","no-store");next();});
  async function actorFor(request) {
    if(request.method!=="GET"&&!config.corsOrigins?.includes(request.get("Origin")))throw new ApiError(403,"ORIGIN_DENIED","Origin không được phép truy cập API.");
    const actor=await auth.me(sessionCookie(request));
    if(!actor)throw new ApiError(401,"UNAUTHORIZED","Bạn cần đăng nhập để thực hiện thao tác này.");
    return actor;
  }
  router.post("/novels",async(request,response)=>{const actor=await actorFor(request);response.status(201).json({data:await write.saveNovel(actor,null,await readNovelInput(request,{create:true}))});});
  router.put("/novels/:novelId",async(request,response)=>{const actor=await actorFor(request);response.json({data:await write.saveNovel(actor,request.params.novelId,await readNovelInput(request))});});
  router.post("/novels/:novelId/chapters",async(request,response)=>{const actor=await actorFor(request);response.status(201).json({data:await write.saveChapter(actor,request.params.novelId,null,await readChapterInput(request))});});
  router.put("/novels/:novelId/chapters/:chapterId",async(request,response)=>{const actor=await actorFor(request);response.json({data:await write.saveChapter(actor,request.params.novelId,request.params.chapterId,await readChapterInput(request))});});
  router.delete("/novels/:novelId/chapters/:chapterId",async(request,response)=>response.json({data:await write.deleteChapter(await actorFor(request),request.params.novelId,request.params.chapterId)}));
  router.delete("/novels/:novelId",async(request,response)=>response.json({data:await write.deleteNovel(await actorFor(request),request.params.novelId)}));
  router.get("/novels",async(request,response)=>response.json({data:await service.list(await actorFor(request))}));
  router.get("/novels/:novelId",async(request,response)=>response.json({data:await service.detail(await actorFor(request),request.params.novelId)}));
  router.get("/novels/:novelId/chapters/:chapterId",async(request,response)=>response.json({data:await service.chapter(await actorFor(request),request.params.novelId,request.params.chapterId)}));
  router.get("/novels/:novelId/statistics",async(request,response)=>response.json({data:await service.statistics(await actorFor(request),request.params.novelId)}));
  return router;
}
