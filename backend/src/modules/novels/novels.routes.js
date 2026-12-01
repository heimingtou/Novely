import { Router } from "express";
import { createNovelsRepository } from "./novels.repository.js";
import { createNovelsService } from "./novels.service.js";
import { listInput, positiveId } from "./novel-input.js";

export function createNovelReadRouter({ getClient, config = {} } = {}) {
  const router = Router(), service = createNovelsService({ repository: createNovelsRepository({ getClient, libraryPrivacy: config.libraryPrivacy }) });
  router.use((_request,response,next) => { response.set("Cache-Control","no-store"); next(); });
  router.get("/genres", async (_request,response) => response.json({ data: await service.genres() }));
  router.get("/novels", async (request,response) => response.json(await service.list(listInput(request.query))));
  router.get("/novels/:idOrSlug", async (request,response) => response.json({ data: await service.novel(request.params.idOrSlug) }));
  router.get("/novels/:idOrSlug/chapters", async (request,response) => response.json({ data: await service.chapters(request.params.idOrSlug) }));
  router.get("/novels/:idOrSlug/chapters/:chapterNumber", async (request,response) => response.json({ data: await service.chapter(request.params.idOrSlug,positiveId(request.params.chapterNumber,"chapterNumber")) }));
  router.get("/catalog/home", async (_request,response) => response.json({ data: await service.home() }));
  router.get("/catalog/novels/:idOrSlug", async (request,response) => response.json({ data: await service.detail(request.params.idOrSlug) }));
  return router;
}
