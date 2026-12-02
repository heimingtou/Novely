import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";
export async function getPublicProfile(idOrUsername) {
  return authUserRequest("/users/"+encodeURIComponent(idOrUsername),{session:false});
}
