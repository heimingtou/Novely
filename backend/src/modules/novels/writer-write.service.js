import { getPrisma } from "../../database/prisma.js";
import { createTransactionRunner } from "../../database/transaction.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { writerWriteRepository } from "./writer-write.repository.js";
import { prepareCover, unavailableCoverStorage } from "./cover-storage.js";
import { positiveId } from "./novel-input.js";

export function slugify(value){return value.replace(/đ/g,"d").replace(/Đ/g,"D").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,80)||"truyen";}
function conflict(error){
  const cause=error?.meta?.driverAdapterError?.cause;
  return error?.code==="P2034"||[error?.meta?.code,cause?.originalCode,error?.code].some(c=>["40P01","40001"].includes(c));
}
export function createWriterWriteService({getClient=getPrisma,coverStorage=unavailableCoverStorage,repository=writerWriteRepository,logger=console}={}){
  const transaction=createTransactionRunner({getClient});
  async function run(actor,work,{uploaded}={}){
    let callbackSucceeded=false;
    try{
      return await transaction(async tx=>{
        const fresh=await repository.actor(tx,actor.id),result=await work(tx,fresh);
        callbackSucceeded=true;return result;
      });
    }catch(error){
      if(callbackSucceeded)throw new ApiError(503,"COMMIT_OUTCOME_UNKNOWN","Chưa xác định được kết quả thao tác. Hãy tải lại trang trước khi thử lại.");
      // Callback rejected before Prisma can send COMMIT. No durable DB reference.
      if(uploaded){try{await coverStorage.removeOwned(uploaded,actor.id);}catch{logger.error("[covers] Cleanup pending; inspect owned object before deletion.");}}
      if(conflict(error))throw new ApiError(409,"WRITE_CONFLICT","Thao tác bị xung đột, hãy tải lại trang.");
      throw error;
    }
  }
  return {
    async saveChapter(actor,rawNovelId,rawChapterId,input){
      const novelId=positiveId(rawNovelId),chapterId=rawChapterId===null?null:positiveId(rawChapterId);
      return run(actor,async(tx,fresh)=>{
        await repository.lockNovel(tx,fresh,novelId);
        const old=chapterId===null?null:await repository.lockChapter(tx,novelId,chapterId);
        const publish=input.intent==="publish",publishedAt=publish?(old?.published_at??new Date()):null;
        const data={...input,status:publish?"published":"draft",wordCount:input.content.trim().split(/\s+/).filter(Boolean).length};
        const id=chapterId??await repository.createChapter(tx,novelId,await repository.nextNumber(tx,novelId),data,publishedAt);
        if(chapterId!==null)await repository.updateChapter(tx,chapterId,data,publishedAt);
        await repository.refresh(tx,novelId);
        return {ok:true,chapterId:id,updated:chapterId!==null,message:chapterId===null
          ?(publish?"Đã đăng chương. Bạn có thể viết chương tiếp theo.":"Đã lưu bản nháp. Bạn có thể viết chương tiếp theo.")
          :(publish?"Đã cập nhật chương.":"Đã lưu bản nháp.")};
      });
    },
    async deleteChapter(actor,rawNovelId,rawChapterId){
      const novelId=positiveId(rawNovelId),chapterId=positiveId(rawChapterId);
      return run(actor,async(tx,fresh)=>{
        await repository.lockNovel(tx,fresh,novelId);await repository.lockChapter(tx,novelId,chapterId);
        await repository.removeChapterRows(tx,[chapterId]);await repository.refresh(tx,novelId);
        return {ok:true};
      });
    },
    async deleteNovel(actor,rawNovelId){
      const novelId=positiveId(rawNovelId);
      return run(actor,async(tx,fresh)=>{
        await repository.lockNovel(tx,fresh,novelId);
        const rows=await repository.lockChapters(tx,novelId);
        await repository.removeChapterRows(tx,rows.map(c=>c.chapter_id));await repository.removeNovel(tx,novelId);
        return {ok:true};
      });
    },
    async saveNovel(actor,rawId,input){
      const id=rawId===null?null:positiveId(rawId),image=await prepareCover(input.coverFile,actor.id);
      let uploaded;
      if(image)uploaded=await coverStorage.upload(image);
      if(image && (typeof uploaded!=="string"||!uploaded))throw new ApiError(502,"UPLOAD_FAILED","Không tải được ảnh lên, vui lòng thử lại.");
      return run(actor,async(tx,fresh)=>{
        const old=id===null?null:await repository.lockNovel(tx,fresh,id);
        if(old){
          const legacy=await tx.$queryRaw`SELECT genre_id FROM public.novel_genres WHERE novel_id=${id} AND genre_id<=0`;
          if(legacy.length)throw new ApiError(409,"LEGACY_GENRE_REVIEW","Truyện đang liên kết thể loại legacy không hợp lệ. Cần rà soát dữ liệu trước khi cập nhật; liên kết hiện tại được giữ nguyên.");
        }
        await repository.checkGenres(tx,input.genreIds);
        const slug=old?.title===input.title
          ? (await tx.$queryRaw`SELECT slug FROM public.novels WHERE novel_id=${id}`)[0].slug
          : await repository.slug(tx,slugify(input.title),id);
        const novelId=id??await repository.createNovel(tx,input,slug,uploaded);
        if(id!==null)await repository.updateNovel(tx,id,input,slug,uploaded??old.cover_url);
        await repository.genres(tx,novelId,input.genreIds);
        return {ok:true,novelId,message:id===null?"Đã tạo truyện. Hãy thêm chương đầu tiên.":"Đã cập nhật thông tin truyện."};
      },{uploaded});
      // Old cover deletion intentionally disabled while legacy writers coexist.
    },
  };
}
