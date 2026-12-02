import { ApiError } from "../../shared/errors/api-error.js";
import { positiveId } from "./novel-input.js";
import { FALLBACK_COVER, formatDate, number } from "./novel-presenters.js";

export function assertOwner(actor,novel) {
  if (!novel) throw new ApiError(404,"NOT_FOUND","Không tìm thấy truyện");
  if (novel.author_id!==actor.id && actor.role!=="admin") throw new ApiError(403,"FORBIDDEN","Bạn không có quyền chỉnh sửa truyện này.");
  return novel;
}
const percents=(entries)=>{
  const total=entries.reduce((sum,[,count])=>sum+count,0);
  return total?entries.filter(([,count])=>count>0).map(([label,count])=>[label,Math.round(count/total*1000)/10]):[];
};
export function createWriterReadService({repository,now=()=>Date.now()}) {
  const owned=async(actor,id)=>assertOwner(actor,await repository.novel(positiveId(id)));
  return {
    async list(actor) {
      return (await repository.list(actor.id)).map(n=>({id:n.novel_id,slug:n.slug,href:n.published?`/novels/${n.slug}`:`/Writer/novels/${n.novel_id}`,
        img:n.cover_url||FALLBACK_COVER,title:n.title,status:n.status,published:n.published,publish_date:n.updated_at,
        views:number(n.views??0),likes:n.count_like,comments:n.chapters.reduce((sum,c)=>sum+c.count_comment,0),current_chapters:n.count_chapter,
        chapters:n.chapters.map(({count_comment:_count,...chapter})=>chapter)}));
    },
    async detail(actor,id) {
      const n=await owned(actor,id),[chapters,genres]=await Promise.all([repository.chapters(n.novel_id),repository.genres(n.novel_id)]);
      return {id:n.novel_id,slug:n.slug,title:n.title,description:n.description??"",coverImage:n.cover_url||FALLBACK_COVER,
        status:n.status,published:n.published,genreIds:genres.map(g=>g.genre_id),genres:genres.map(g=>g.name),
        chapters:chapters.map(c=>({id:c.chapter_id,number:c.chapter_number,title:c.title,status:c.status,date:formatDate(c.published_at),wordCount:c.word_count}))};
    },
    async chapter(actor,id,chapterId) {
      const n=await owned(actor,id),c=await repository.chapter(n.novel_id,positiveId(chapterId));
      if(!c)throw new ApiError(404,"NOT_FOUND","Không tìm thấy chương");
      return {id:c.chapter_id,number:c.chapter_number,title:c.title,status:c.status,content:c.content};
    },
    async statistics(actor,id) {
      const n=await owned(actor,id),days=Array.from({length:7},(_,i)=>new Date(now()-(6-i)*864e5).toISOString().slice(0,10));
      const {chapters,stats,daily,readers,comments}=await repository.statistics(n.novel_id,days[0],actor.id);
      const byDay=new Map(daily.map(d=>[d.day,d])),counts=new Map();
      for(const row of comments){const day=row.created_at.toISOString().slice(0,10);counts.set(day,(counts.get(day)??0)+1);}
      return {title:n.title,img:n.cover_url||FALLBACK_COVER,readers,views:number(stats.view??0),chapters:n.count_chapter,
        daily:{dates:days.map(d=>`${d.slice(8,10)}/${d.slice(5,7)}`),readers:days.map(d=>byDay.get(d)?.count_view??0),votes:days.map(d=>byDay.get(d)?.count_like??0),comments:days.map(d=>counts.get(d)??0)},
        chapterEngagement:{chapters:chapters.map(c=>`Chương ${c.chapter_number}`),reads:chapters.map(c=>c.count_view),votes:chapters.map(c=>c.count_like),comments:chapters.map(c=>c.count_comment)},
        demographics:{age:percents([["Dưới 18",stats.under_eighteen??0],["18–35",stats.eighteen_to_thirty_five??0],["Trên 35",stats.over_thirty_five??0],["Chưa rõ",stats.age_unknown??0]]),
          gender:percents([["Nam",stats.male??0],["Nữ",stats.female??0],["Khác / chưa rõ",stats.gender_other??0]])}};
    },
  };
}
