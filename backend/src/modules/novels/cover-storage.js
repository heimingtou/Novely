import { randomUUID } from "node:crypto";
import { ApiError } from "../../shared/errors/api-error.js";
import { sniffAvatarType } from "../users/avatar.js";
import { PRODUCTION_PROFILE, PRODUCTION_TARGET } from '../../config/production.js';

export const COVER_MAX_BYTES=750*1024;
const extensions={"image/png":"png","image/jpeg":"jpg","image/webp":"webp"};
const keyPattern=/^([1-9]\d*)\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.(png|jpg|webp)$/;
const validActor=id=>Number.isInteger(id)&&id>0&&id<=2147483647;
export const unavailableCoverStorage=Object.freeze({deleteOldAfterCommit:false,
  async upload(){throw new ApiError(503,"STORAGE_UNAVAILABLE","Storage chưa được cấu hình cho backend.");},async removeOwned(){}});
export async function prepareCover(file,actorId) {
  if(!file)return null;
  if(!validActor(actorId))throw new ApiError(400,"BAD_FILE","Dữ liệu ảnh bìa không hợp lệ.");
  if(file.size>COVER_MAX_BYTES)throw new ApiError(400,"FILE_TOO_LARGE","Ảnh không được lớn hơn 750 KB.");
  const bytes=new Uint8Array(await file.arrayBuffer()),contentType=sniffAvatarType(bytes);
  if(!contentType)throw new ApiError(400,"BAD_FILE","Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.");
  return {bucket:"covers",key:`${actorId}/${randomUUID()}.${extensions[contentType]}`,bytes,contentType};
}
export function createSupabaseCoverStorage(settings={}, {fetchImpl=fetch,timeoutMs=10000}={}) {
  const {projectRef,url,secretKey}=settings;
  if(!projectRef||!url||!secretKey)return unavailableCoverStorage;
  if(!/^[a-z]{20}$/.test(projectRef)||(settings.mode===PRODUCTION_PROFILE
    ? projectRef!==PRODUCTION_TARGET.projectRef : projectRef===PRODUCTION_TARGET.projectRef)||url!==`https://${projectRef}.supabase.co`
    ||!/^sb_secret_[A-Za-z0-9_-]{20,}$/.test(secretKey)||process.env.NODE_TLS_REJECT_UNAUTHORIZED==="0")throw new Error("Cấu hình covers yêu cầu origin Staging canonical và server key hợp lệ.");
  const prefix=`${url}/storage/v1/object/public/covers/`;
  async function send(path,method,body,contentType,upload=false){
    try{
      const response=await fetchImpl(`${url}/storage/v1/${path}`,{method,headers:{apikey:secretKey,"Content-Type":contentType,
        ...(upload?{"x-upsert":"false","cache-control":"max-age=3600"}:{})},body,redirect:"error",signal:AbortSignal.timeout(timeoutMs)});
      await response.body?.cancel();if(!response.ok)throw new Error();
    }catch{throw new ApiError(502,upload?"UPLOAD_FAILED":"STORAGE_CLEANUP_FAILED",upload?"Không tải được ảnh lên, vui lòng thử lại.":"Chưa dọn được ảnh, cần đối soát Storage.");}
  }
  return Object.freeze({deleteOldAfterCommit:false,
    async upload({bucket,key,bytes,contentType}){
      const match=keyPattern.exec(key??"");
      if(bucket!=="covers"||!match||!validActor(Number(match[1]))||!(bytes instanceof Uint8Array)||!bytes.length
        ||bytes.length>COVER_MAX_BYTES||extensions[contentType]!==match[3]||sniffAvatarType(bytes)!==contentType)throw new ApiError(400,"BAD_FILE","Dữ liệu ảnh bìa không hợp lệ.");
      await send(`object/covers/${key}`,"POST",bytes,contentType,true);return prefix+key;
    },
    async removeOwned(publicUrl,actorId){
      if(!validActor(actorId)||typeof publicUrl!=="string"||!publicUrl.startsWith(prefix))return;
      const key=publicUrl.slice(prefix.length),match=keyPattern.exec(key);
      if(!match||Number(match[1])!==actorId||String(actorId)!==match[1])return;
      await send("object/covers","DELETE",JSON.stringify({prefixes:[key]}),"application/json");
    },
  });
}
