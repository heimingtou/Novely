import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";

export async function listGenres() {
  return authUserRequest("/genres", { session: false });
}
