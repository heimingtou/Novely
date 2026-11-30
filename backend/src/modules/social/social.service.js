import { createTransactionRunner } from '../../database/transaction.js';
import { setActorContext } from '../../database/actor-context.js';
import { ApiError } from '../../shared/errors/api-error.js';
import {socialRepository} from './social.repository.js';
const codes = { UNAUTHORIZED:401, FORBIDDEN:403, NOT_FOUND:404, VALIDATION_ERROR:400, PARENT_DELETED:409, REPLY_DEPTH_UNSUPPORTED:409 };
export function createSocialService({getClient}) {
  const transaction=createTransactionRunner({getClient});
  return async function social(actor,kind,args,mutate=false) {
    let completed=false;
    try { return await transaction(async tx=>{
      if(actor) await setActorContext(tx,actor.id);
      const data=await socialRepository.call(tx,kind,args);
      completed=true;return data;
    }); }catch(error){
      if(completed&&mutate)throw new ApiError(503,'COMMIT_OUTCOME_UNKNOWN','Chưa xác định được kết quả thao tác. Hãy tải lại trang trước khi thử lại.');
      const cause=error?.meta?.driverAdapterError?.cause;
      const message=cause?.originalMessage??error?.meta?.message??error?.message??'';
      const code=Object.keys(codes).find(c=>new RegExp(`\\b${c}\\b`).test(message));
      if(code)throw new ApiError(codes[code],code,code==='UNAUTHORIZED'?'Bạn cần đăng nhập.':code==='VALIDATION_ERROR'?'Dữ liệu tương tác không hợp lệ.':code==='NOT_FOUND'?'Không tìm thấy truyện, chương hoặc tương tác.':'Bạn không có quyền thực hiện thao tác này hoặc tương tác đã thay đổi.');
      if(['40P01','40001','23503','22003'].includes(cause?.originalCode??error?.code))throw new ApiError(409,'WRITE_CONFLICT','Thao tác bị xung đột, hãy tải lại trang.');
      throw error;
    }
  };
}
