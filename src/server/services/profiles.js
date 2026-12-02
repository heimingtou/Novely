import "server-only";
import { cache } from "react";
import { ApiError } from "@/server/http";
import { authUserRequest } from "@/server/backend-auth-user";
export const getProfilePage=cache(async(idOrUsername,viewerId)=>{
  try { return await authUserRequest("/users/"+encodeURIComponent(decodeURIComponent(idOrUsername))+"/profile",{session:viewerId!=null}); }
  catch(error){if(error instanceof ApiError&&error.status===404)return null;throw error;}
});
