import { randomBytes } from "node:crypto";
import { ApiError } from "../../shared/errors/api-error.js";
import { mapDatabaseError } from "../../shared/errors/database-error.js";
import { buildGoogleUsername, createGoogleVerifier } from "./google.js";
import { hashPassword, verifyPassword } from "./password.js";
import { REMEMBER_TTL_SECONDS, SESSION_TTL_SECONDS } from "./token.js";

const dto = (user, expiresAt) => ({
  id: user.userId, username: user.username, role: user.role,
  avatar: user.profile?.avatar ?? null, expiresAt,
});

// Only structured, whitelisted constraint metadata; never inspect SQL/error.message.
export function duplicateField(error) {
  const cause = error?.meta?.driverAdapterError?.cause;
  if (error?.code !== "P2002" && !(error?.code === "P2010"
    && [error.meta?.code, cause?.originalCode].includes("23505"))) return null;
  const target = error.meta?.target;
  const constraint = error.meta?.driverAdapterError?.cause?.constraint;
  const candidates = [target, constraint?.fields, constraint?.index];
  for (const value of candidates) {
    for (const field of ["email", "username"]) {
      if (Array.isArray(value) && value.length === 1 && value[0] === field) return field;
      if ([field, `uq_users_${field}`, `users_${field}_key`].includes(value)) return field;
    }
  }
  return null;
}

function operationError(error, message) {
  const mapped = mapDatabaseError(error);
  return new ApiError(mapped?.status === 503 ? 503 : 500,
    mapped?.status === 503 ? "DATABASE_UNAVAILABLE" : "INTERNAL_ERROR", message);
}

export function createAuthService({ repository, tokens, google = createGoogleVerifier() }) {
  async function sessionFor(user, ttl) {
    const signed = await tokens.sign({ userId: user.userId, role: user.role }, ttl);
    return { user: dto(user, signed.expiresAt), token: signed.token, ttl };
  }
  async function googleSessionForExisting(user) {
    if (user.role === "admin") {
      throw new ApiError(403, "GOOGLE_ADMIN_FORBIDDEN", "Tài khoản quản trị viên phải đăng nhập bằng mật khẩu.");
    }
    return { session: await sessionFor(user, SESSION_TTL_SECONDS), created: false };
  }
  return Object.freeze({
    async login({ identifier, password, rememberMe }) {
      let user;
      try { user = await repository.findCredentials(identifier); }
      catch (error) { throw operationError(error, "Không thể đăng nhập lúc này, vui lòng thử lại."); }
      if (!(await verifyPassword(password, user?.passwordHash))) {
        throw new ApiError(401, "UNAUTHORIZED", "Email/tên đăng nhập hoặc mật khẩu không đúng.");
      }
      return sessionFor(user, rememberMe ? REMEMBER_TTL_SECONDS : SESSION_TTL_SECONDS);
    },
    async register({ username, email, password }) {
      tokens.assertConfigured();
      const passwordHash = await hashPassword(password); // Outside the short DB transaction.
      try {
        return await repository.register({ username, email, passwordHash }, (user) => sessionFor(user, SESSION_TTL_SECONDS));
      } catch (error) {
        const field = duplicateField(error);
        if (field) throw new ApiError(409, field === "email" ? "EMAIL_EXISTS" : "USERNAME_EXISTS",
          field === "email" ? "Email này đã được đăng ký." : "Tên đăng nhập đã có người dùng.");
        throw operationError(error, "Không thể tạo tài khoản lúc này, vui lòng thử lại.");
      }
    },
    async googleLogin({ idToken }) {
      tokens.assertConfigured();
      const { email } = await google.verifyIdToken(idToken);
      let existing;
      try { existing = await repository.findByEmail(email); }
      catch (error) { throw operationError(error, "Không thể đăng nhập bằng Google lúc này, vui lòng thử lại."); }
      if (existing) return googleSessionForExisting(existing);

      // shortcut: Google accounts store a random unusable bcrypt hash and match by verified email;
      // add a dedicated oauth_accounts table when account unlinking or email-change decoupling is needed.
      const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
      for (let attempt = 0; attempt < 5; attempt++) {
        const suffix = attempt === 0 ? "" : `_${randomBytes(3).toString("hex")}`;
        const username = buildGoogleUsername(email, suffix);
        try {
          const session = await repository.register({ username, email, passwordHash }, (user) => sessionFor(user, SESSION_TTL_SECONDS));
          return { session, created: true };
        } catch (error) {
          const field = duplicateField(error);
          if (field === "username" && attempt < 4) continue;
          if (field === "email") {
            let raced;
            try { raced = await repository.findByEmail(email); }
            catch (readError) { throw operationError(readError, "Không thể đăng nhập bằng Google lúc này, vui lòng thử lại."); }
            if (raced) return googleSessionForExisting(raced);
          }
          throw operationError(error, "Không thể tạo tài khoản Google lúc này, vui lòng thử lại.");
        }
      }
      throw new ApiError(500, "INTERNAL_ERROR", "Không thể tạo tài khoản Google lúc này, vui lòng thử lại.");
    },
    async me(token) {
      const session = await tokens.verify(token);
      if (!session) return null;
      const user = await repository.findSessionUser(session.userId);
      // JWT role is deliberately never used for authorization or the response.
      return user ? dto(user, session.expiresAt) : null;
    },
  });
}
