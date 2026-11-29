import { z } from "zod";
import { finished } from "node:stream/promises";
import { MIMEType } from "node:util";
import { ApiError } from "../../shared/errors/api-error.js";

export const NOVEL_MAX_BYTES=3*1024*1024,CHAPTER_MAX_BYTES=512*1024;
const novelSchema=z.object({
  title:z.string().trim().min(1,"Vui lòng nhập tiêu đề truyện.").max(120,"Tiêu đề truyện tối đa 120 ký tự."),
  description:z.string().trim().min(1,"Vui lòng nhập phần giới thiệu truyện.").max(3000,"Giới thiệu tối đa 3.000 ký tự."),
  status:z.enum(["ongoing","completed"]).default("ongoing"),
  genreIds:z.array(z.coerce.number({error:"Thể loại không hợp lệ."}).int({error:"Thể loại không hợp lệ."}).positive({error:"Thể loại không hợp lệ."})).min(1,"Vui lòng chọn ít nhất một thể loại.").max(10,"Chọn tối đa 10 thể loại."),
});
const chapterSchema=z.object({
  title:z.string().trim().min(1,"Vui lòng nhập tên chương.").max(150,"Tên chương tối đa 150 ký tự."),
  content:z.string().trim().min(1,"Vui lòng nhập nội dung chương.").max(50000,"Nội dung chương tối đa 50.000 ký tự."),
  intent:z.enum(["draft","publish"]).default("publish"),
}).strict();
function parsed(schema,input) {
  const result=schema.safeParse(input);
  if(!result.success)throw new ApiError(400,"VALIDATION_ERROR",result.error.issues[0].message);
  return result.data;
}
async function boundedBody(request,limit) {
  if(request.headers["content-encoding"] && request.headers["content-encoding"]!=="identity")throw new ApiError(415,"UNSUPPORTED_ENCODING","Kiểu mã hóa nội dung không được hỗ trợ.");
  const rejectLarge=async()=>{
    const end=finished(request,{cleanup:true});request.resume();try{await end;}catch{/* no retained upload */}
    throw new ApiError(413,"PAYLOAD_TOO_LARGE","Nội dung yêu cầu vượt quá giới hạn cho phép.");
  };
  if(Number(request.headers["content-length"])>limit)return rejectLarge();
  const chunks=[];let size=0;
  try {
    for await(const chunk of request.iterator({destroyOnReturn:false})){
      size+=chunk.length;if(size>limit)break;chunks.push(chunk);
    }
  }catch{throw new ApiError(400,"REQUEST_ABORTED","Yêu cầu đã bị ngắt.");}
  if(size>limit)return rejectLarge();
  return Buffer.concat(chunks,size);
}
export async function readNovelInput(request,{create=false}={}) {
  const type=request.headers["content-type"]??"";
  if(!/^multipart\/form-data(?:;|$)/i.test(type))throw new ApiError(415,"UNSUPPORTED_MEDIA_TYPE","Chỉ hỗ trợ multipart/form-data.");
  const bytes=await boundedBody(request,NOVEL_MAX_BYTES);let form;
  try{form=await new Request("http://localhost/",{method:"POST",headers:{"content-type":type},body:bytes}).formData();}
  catch{throw new ApiError(400,"INVALID_MULTIPART","Dữ liệu tải lên không hợp lệ.");}
  for(const key of new Set(form.keys())){
    if(!["title","description","status","genre","cover"].includes(key) || (key!=="genre" && form.getAll(key).length!==1))throw new ApiError(400,"VALIDATION_ERROR","Trường dữ liệu không hợp lệ hoặc bị trùng.");
  }
  const input=parsed(novelSchema,{title:form.get("title")??"",description:form.get("description")??"",status:form.get("status")||undefined,genreIds:form.getAll("genre")});
  if(new Set(input.genreIds).size!==input.genreIds.length)throw new ApiError(400,"BAD_GENRE","Thể loại không hợp lệ.");
  const cover=form.get("cover");
  if(cover!=null && cover!=="" && !(cover instanceof File))throw new ApiError(400,"BAD_FILE","Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.");
  input.coverFile=cover instanceof File && cover.size>0?cover:null;
  if(create && !input.coverFile)throw new ApiError(400,"VALIDATION_ERROR","Vui lòng chọn ảnh bìa PNG, JPG hoặc WebP (tối đa 750 KB).");
  return input;
}
export async function readChapterInput(request) {
  const type=request.headers["content-type"]??"";
  let media;
  try{media=new MIMEType(type);}catch{throw new ApiError(415,"UNSUPPORTED_MEDIA_TYPE","Chỉ hỗ trợ JSON.");}
  if(media.essence!=="application/json")throw new ApiError(415,"UNSUPPORTED_MEDIA_TYPE","Chỉ hỗ trợ JSON.");
  if(media.params.has("charset")&&media.params.get("charset").toLowerCase()!=="utf-8")throw new ApiError(415,"UNSUPPORTED_CHARSET","Bảng mã nội dung không được hỗ trợ.");
  const bytes=await boundedBody(request,CHAPTER_MAX_BYTES);let input;
  try{input=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}
  catch{throw new ApiError(400,"INVALID_JSON","Nội dung JSON không hợp lệ.");}
  return parsed(chapterSchema,input);
}
