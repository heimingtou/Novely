"use server";
import { revalidatePath } from "next/cache";
import { assertUser } from "@/server/auth/dal";
import { ApiError } from "@/server/http";
import { authUserRequest } from "@/server/backend-auth-user";
const message=error=>error instanceof ApiError?error.message:"Không thể lưu hồ sơ lúc này, vui lòng thử lại.";
export async function updateProfile(_prevState, formData) {
  try {
    await assertUser();
    const body=new FormData();
    for(const field of ["username","email","bio","birthday","gender","phone","facebook"])body.set(field,formData.get(field)??"");
    const avatar=formData.get("avatar"); if(avatar && typeof avatar.arrayBuffer==="function" && avatar.size>0)body.set("avatar",avatar);
    const result=await authUserRequest("/users/me/profile",{method:"PUT",body});
    revalidatePath("/","layout");return result;
  }catch(error){return {error:message(error)};}
}
export async function toggleFollow(targetId) {
  try {
    const user=await assertUser(),target=Number(targetId);
    if(!Number.isInteger(target)||target<=0)return {error:"Người dùng không hợp lệ."};
    if(target===user.id)return {error:"Không thể tự theo dõi chính mình."};
    const result=await authUserRequest("/users/"+target+"/follow-toggle",{method:"POST"});
    revalidatePath("/users/"+target);return result;
  }catch(error){return {error:message(error)};}
}
