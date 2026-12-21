import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { UserStatus, Prisma } from "@prisma/client";
import { SignJWT } from "jose";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { getJwtSecret } from "../../config/env.js";
import {
  REFRESH_COOKIE,
  clearAuthCookies,
  setAuthCookies,
  setCsrfCookie,
} from "../../lib/auth-cookies.js";
import { asyncHandler } from "../../lib/async-handler.js";
import {
  assertEmailProviderConfigured,
  sendTransactionalEmail,
} from "../../lib/email.js";
import { brandedEmail, emailActionHtml, emailTextHtml } from "../../lib/email-template.js";
import { HttpError } from "../../lib/http-error.js";
import { hashOpaqueToken, createOpaqueToken } from "../../lib/auth-tokens.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import { authRateLimit } from "../../middleware/rate-limit.js";
import { authenticate } from "../../middleware/auth.js";
import { mobileAuthConfig, sendMobileOtp, verifyMobileOtp } from "./msg91.js";
import {
  resolveSocialProfile,
  socialAuthorizationUrl,
  socialProviderSchema,
  type SocialProvider,
} from "./social-provider.js";

export const authRouter = Router();
authRouter.use((_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const LOGIN_FAILURE_LIMIT = 10;
const EMAIL_SEND_LIMIT = 3;
const EMAIL_SEND_WINDOW_MS = 15 * 60 * 1000;
const GENERIC_AUTH_MESSAGE =
  "If the supplied details match an eligible account, further instructions will be sent.";
const INVALID_CREDENTIALS = "Email or password is incorrect.";
const DUMMY_PASSWORD_HASH = bcrypt.hash(randomUUID(), 12);

const passwordSchema = z
  .string()
  .min(12)
  .max(72)
  .refine((password) => Buffer.byteLength(password, "utf8") <= 72, {
    message: "Password must not exceed 72 UTF-8 bytes.",
  });
const credentialsSchema = z.object({
  email: z.string().trim().email().max(320),
  password: passwordSchema,
});
const registrationSchema = credentialsSchema.extend({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
});
const rawTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

type AccountSummary = {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
};

const mobileStartSchema = z.object({
  mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid Indian mobile number."),
});
const mobileVerifySchema = mobileStartSchema.extend({
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit verification code."),
});

function assertCustomerSession(request: Request) {
  if (
    !request.auth?.roles.includes("CUSTOMER") ||
    request.auth.roles.some((role) => role !== "CUSTOMER")
  ) {
    throw new HttpError(403, "CUSTOMER_REQUIRED", "Sign in with a customer account.");
  }
}

const socialCookie = "sheetal_social";
const socialCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/api/v1/auth/social",
};

async function startSocial(
  request: Request,
  response: Response,
  purpose: "login" | "link",
) {
  const provider = socialProviderSchema.parse(request.params.provider);
  const { returnTo } = z.object({
    returnTo: z.enum(["account", "checkout"]).default("account"),
  }).parse(request.body);
  const state = createOpaqueToken();
  const verifier = createOpaqueToken();
  const nonce = createOpaqueToken();
  const browser = createOpaqueToken();
  const url = await socialAuthorizationUrl(provider, state, verifier, nonce);
  await prisma.socialAuthAttempt.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.socialAuthAttempt.create({
    data: {
      stateHash: hashOpaqueToken(state),
      browserHash: hashOpaqueToken(browser),
      provider,
      verifier,
      nonce,
      purpose,
      returnTo: purpose === "link" ? "account" : returnTo,
      userId: purpose === "link" ? request.auth!.userId : null,
      sessionId: purpose === "link" ? request.auth!.sessionId : null,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    },
  });
  response.cookie(socialCookie, browser, { ...socialCookieOptions, maxAge: 10 * 60_000 });
  response.json({ data: { url } });
}

function socialResultUrl(
  target: "account" | "checkout" | "login",
  result?: string,
) {
  const base = process.env.STOREFRONT_URL ?? "http://localhost:3000";
  const url = new URL(`/${target}`, base);
  if (result) url.searchParams.set("social", result);
  return url.toString();
}

function isCustomerRole(roles: { role: { key: string } }[]) {
  return roles.some(({ role }) => role.key === "CUSTOMER") &&
    roles.every(({ role }) => role.key === "CUSTOMER");
}

function hasPendingStaffInvitation(user: { passwordHash: string | null; roles: { role: { key: string } }[] }) {
  return user.passwordHash === null && user.roles.some(({ role }) => role.key === "STAFF");
}

async function completeSocialLogin(
  request: Request,
  response: Response,
  provider: SocialProvider,
) {
  const parameters = new URL(request.originalUrl, "http://localhost").searchParams;
  const state = rawTokenSchema.parse(parameters.get("state"));
  const browser = rawTokenSchema.parse(
    (request.cookies as Record<string, string> | undefined)?.[socialCookie],
  );
  const now = new Date();
  const where = {
    stateHash: hashOpaqueToken(state),
    browserHash: hashOpaqueToken(browser),
    provider,
    consumedAt: null,
    expiresAt: { gt: now },
  };
  const attempt = await prisma.socialAuthAttempt.findFirst({ where });
  if (!attempt) throw new HttpError(400, "SOCIAL_INVALID", "Social sign-in expired. Please try again.");
  const consumed = await prisma.socialAuthAttempt.updateMany({
    where,
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) throw new HttpError(400, "SOCIAL_INVALID", "Social sign-in expired. Please try again.");
  response.locals.socialPurpose = attempt.purpose;
  response.locals.socialReturnTo = attempt.returnTo;
  if (parameters.has("error")) {
    throw new HttpError(400, "SOCIAL_CANCELLED", "Social sign-in was cancelled.");
  }
  const profile = await resolveSocialProfile(provider, parameters, state, attempt.verifier, attempt.nonce);
  if (attempt.purpose === "link") {
    if (!attempt.userId || !attempt.sessionId) throw new HttpError(401, "SOCIAL_INVALID", "Sign in again before linking.");
    await prisma.$transaction(async (transaction) => {
      const session = await transaction.authSession.findFirst({
        where: { id: attempt.sessionId!, userId: attempt.userId!, revokedAt: null, expiresAt: { gt: new Date() } },
        include: { user: { include: { roles: { include: { role: true } } } } },
      });
      if (!session || session.user.status !== UserStatus.ACTIVE || session.user.deletedAt ||
          (session.user.lockedUntil && session.user.lockedUntil > new Date()) ||
          !isCustomerRole(session.user.roles)) {
        throw new HttpError(401, "SOCIAL_INVALID", "Sign in again before linking.");
      }
      await transaction.socialIdentity.create({
        data: { provider, providerUserId: profile.id, userId: session.userId },
      });
      await writeAudit(transaction, request, response, "auth.customer.social_link", session.userId, session.userId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.redirect(303, socialResultUrl("account", "linked"));
    return;
  }
  if (attempt.purpose !== "login") throw new HttpError(400, "SOCIAL_INVALID", "Invalid sign-in request.");
  const refreshToken = createOpaqueToken();
  const result = await prisma.$transaction(async (transaction) => {
    const identity = await transaction.socialIdentity.findUnique({
      where: { provider_providerUserId: { provider, providerUserId: profile.id } },
      include: { user: { include: { roles: { include: { role: true } } } } },
    });
    let user: AccountSummary;
    if (identity) {
      const account = identity.user;
      if (
        account.status !== UserStatus.ACTIVE ||
        account.deletedAt ||
        (account.lockedUntil && account.lockedUntil > new Date()) ||
        !isCustomerRole(account.roles)
      ) {
        throw new HttpError(401, "SOCIAL_DENIED", "This account cannot sign in.");
      }
      user = account;
    } else {
      if (profile.email) {
        const existing = await transaction.user.findUnique({
          where: { email: profile.email.toLowerCase() },
          select: { id: true },
        });
        if (existing) throw new HttpError(409, "SOCIAL_ACCOUNT_EXISTS", "Sign in to your existing account and link this provider.");
      }
      const customer = await transaction.role.upsert({
        where: { key: "CUSTOMER" },
        update: {},
        create: { key: "CUSTOMER", name: "Customer", description: "Customer account.", isSystem: true },
      });
      user = await transaction.user.create({
        data: {
          firstName: profile.firstName,
          lastName: profile.lastName,
          roles: { create: { roleId: customer.id } },
          socialIdentities: { create: { provider, providerUserId: profile.id } },
        },
        select: { id: true, email: true, firstName: true, lastName: true },
      });
    }
    const session = await transaction.authSession.create({
      data: {
        userId: user.id,
        familyId: randomUUID(),
        customerOnly: true,
        refreshTokenHash: hashOpaqueToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });
    await writeAudit(transaction, request, response, "auth.customer.social_login", user.id, user.id);
    return { user, session };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  const token = await createAccessToken(result.user, result.session.id);
  setAuthCookies(response, token, refreshToken);
  response.redirect(303, socialResultUrl(attempt.returnTo === "checkout" ? "checkout" : "account"));
}

async function startMobileChallenge(request: Request, purpose: "login" | "link") {
  const { mobile } = mobileStartSchema.parse(request.body);
  mobileAuthConfig();
  const phone = `+91${mobile}`;
  const token = createOpaqueToken();
  const now = new Date();
  const windowMs = 15 * 60_000;
  await prisma.$transaction(
    async (transaction) => {
      const current = await transaction.mobileOtpChallenge.findUnique({ where: { phone } });
      if (current && now.getTime() - current.lastSentAt.getTime() < 60_000) {
        throw new HttpError(429, "OTP_RATE_LIMITED", "Please wait a minute before requesting another code.");
      }
      const inWindow = current && now.getTime() - current.windowStartedAt.getTime() < windowMs;
      if (inWindow && current.sendCount >= 3) {
        throw new HttpError(429, "OTP_RATE_LIMITED", "Too many codes requested. Please try again later.");
      }
      const data = {
        tokenHash: hashOpaqueToken(token),
        purpose,
        userId: purpose === "link" ? request.auth!.userId : null,
        attempts: 0,
        sendCount: inWindow ? current.sendCount + 1 : 1,
        windowStartedAt: inWindow ? current.windowStartedAt : now,
        lastSentAt: now,
        expiresAt: new Date(now.getTime() + 5 * 60_000),
        consumedAt: null,
      };
      await transaction.mobileOtpChallenge.upsert({
        where: { phone },
        create: { phone, ...data },
        update: data,
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  await sendMobileOtp(phone);
  return { challenge: token };
}

async function validateMobileChallenge(request: Request, purpose: "login" | "link") {
  const input = mobileVerifySchema.parse(request.body);
  const phone = `+91${input.mobile}`;
  const tokenHash = hashOpaqueToken(input.challenge);
  const now = new Date();
  const where = {
    phone,
    tokenHash,
    purpose,
    userId: purpose === "link" ? request.auth!.userId : null,
    consumedAt: null,
    expiresAt: { gt: now },
  };
  const attempt = await prisma.mobileOtpChallenge.updateMany({
    where: { ...where, attempts: { lt: 5 } },
    data: { attempts: { increment: 1 } },
  });
  if (attempt.count !== 1 || !(await verifyMobileOtp(phone, input.code))) {
    throw new HttpError(400, "OTP_INVALID", "The code is invalid or expired. Request a new code if needed.");
  }
  return { phone, where };
}

function publicAccount(user: AccountSummary) {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
  };
}

function requestId(request: Request, response: Response) {
  return (
    response.getHeader("X-Request-Id")?.toString() ??
    request.header("x-request-id") ??
    null
  );
}

async function createAccessToken(user: AccountSummary, sessionId: string) {
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuer("sheetal-api")
    .setAudience("sheetal-client")
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ACCESS_TTL_SECONDS)
    .sign(getJwtSecret());
}

async function writeAudit(
  transaction: Prisma.TransactionClient,
  request: Request,
  response: Response,
  action: string,
  userId: string | null,
  entityId: string,
) {
  await transaction.auditLog.create({
    data: {
      actorUserId: userId,
      action,
      entityType: "Authentication",
      entityId,
      requestId: requestId(request, response),
    },
  });
}

function startAuthEmailDelivery(
  request: Request,
  purpose: string,
  email: string,
  idempotencyKey: string,
  message: { subject: string; text: string; bodyHtml: string },
) {
  void (async () => {
    const template = await brandedEmail({ title: message.subject, bodyHtml: message.bodyHtml });
    await sendTransactionalEmail({ to: email, idempotencyKey, subject: message.subject, text: message.text, ...template });
  })().catch(
    (error: unknown) => {
      logger.error(
        { err: error, purpose, requestId: request.header("x-request-id") },
        "Authentication email delivery failed.",
      );
    },
  );
}

function makeVerificationMessage(token: string) {
  const url = new URL(
    `/verify-email#token=${token}`,
    process.env.STOREFRONT_URL ?? "http://localhost:3000",
  ).toString();
  return {
    subject: "Verify your Sheetal email address",
    text: `Use this link to verify your email address. It expires in one hour: ${url}`,
    bodyHtml: emailTextHtml("Use this link to verify your email address. It expires in one hour:") + emailActionHtml("Verify email", url),
  };
}

function makePasswordResetMessage(token: string) {
  const url = new URL(
    `/reset-password#token=${token}`,
    process.env.STOREFRONT_URL ?? "http://localhost:3000",
  ).toString();
  return {
    subject: "Reset your Sheetal password",
    text: `Use this link to reset your password. It expires in one hour: ${url}`,
    bodyHtml: emailTextHtml("Use this link to reset your password. It expires in one hour:") + emailActionHtml("Reset password", url),
  };
}

async function issueVerificationToken(userId: string) {
  const now = new Date();
  return prisma.$transaction(async (transaction) => {
    const recentCount = await transaction.emailVerificationToken.count({
      where: {
        userId,
        createdAt: { gt: new Date(now.getTime() - EMAIL_SEND_WINDOW_MS) },
      },
    });
    if (recentCount >= EMAIL_SEND_LIMIT) return null;

    await transaction.emailVerificationToken.updateMany({
      where: { userId, consumedAt: null },
      data: { consumedAt: now },
    });
    const token = createOpaqueToken();
    await transaction.emailVerificationToken.create({
      data: {
        userId,
        tokenHash: hashOpaqueToken(token),
        expiresAt: new Date(now.getTime() + ONE_HOUR_MS),
      },
    });
    return token;
  });
}

async function issuePasswordResetToken(userId: string) {
  const now = new Date();
  return prisma.$transaction(async (transaction) => {
    const recentCount = await transaction.passwordResetToken.count({
      where: {
        userId,
        createdAt: { gt: new Date(now.getTime() - EMAIL_SEND_WINDOW_MS) },
      },
    });
    if (recentCount >= EMAIL_SEND_LIMIT) return null;

    await transaction.passwordResetToken.updateMany({
      where: { userId, consumedAt: null },
      data: { consumedAt: now },
    });
    const token = createOpaqueToken();
    await transaction.passwordResetToken.create({
      data: {
        userId,
        tokenHash: hashOpaqueToken(token),
        expiresAt: new Date(now.getTime() + ONE_HOUR_MS),
      },
    });
    return token;
  });
}

async function loginHandler(
  request: Request,
  response: Response,
  requireAdmin: boolean,
) {
  const input = credentialsSchema.parse(request.body);
  const email = input.email.toLowerCase();
  const candidate = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      passwordHash: true,
      status: true,
      emailVerifiedAt: true,
      lockedUntil: true,
      deletedAt: true,
      failedLoginAttempts: true,
      roles: { select: { role: { select: { key: true } } } },
    },
  });
  const passwordHash = candidate?.passwordHash ?? (await DUMMY_PASSWORD_HASH);
  const passwordIsValid = await bcrypt.compare(input.password, passwordHash);
  const accountIsAvailable =
    candidate?.status === UserStatus.ACTIVE &&
    candidate.deletedAt === null &&
    candidate.emailVerifiedAt !== null &&
    (!candidate.lockedUntil || candidate.lockedUntil <= new Date());
  const hasLoginRole = requireAdmin
    ? candidate?.roles.some(({ role }) => role.key === "ADMIN") ||
      (candidate?.roles.some(({ role }) => role.key === "STAFF") &&
        !candidate?.roles.some(({ role }) => role.key === "CUSTOMER"))
    : candidate && isCustomerRole(candidate.roles);

  if (!candidate || !passwordIsValid || !accountIsAvailable || !hasLoginRole) {
    if (candidate && !passwordIsValid && accountIsAvailable && hasLoginRole) {
      await prisma.$transaction(async (transaction) => {
        const failedUser = await transaction.user.update({
          where: { id: candidate.id },
          data: { failedLoginAttempts: { increment: 1 } },
          select: { id: true, failedLoginAttempts: true },
        });
        if (failedUser.failedLoginAttempts >= LOGIN_FAILURE_LIMIT) {
          await transaction.user.update({
            where: { id: failedUser.id },
            data: { lockedUntil: new Date(Date.now() + 15 * 60 * 1000) },
          });
          await transaction.auditLog.create({
            data: {
              actorUserId: failedUser.id,
              action: "auth.login.locked",
              entityType: "User",
              entityId: failedUser.id,
              requestId: requestId(request, response),
            },
          });
        }
      });
    }
    logger.warn(
      { event: "auth.login.failed", requestId: requestId(request, response) },
      "Authentication attempt was rejected.",
    );
    throw new HttpError(401, "INVALID_CREDENTIALS", INVALID_CREDENTIALS);
  }

  const now = new Date();
  const refreshToken = createOpaqueToken();
  const newSession = await prisma.$transaction(
    async (transaction) => {
      const currentUser = await transaction.user.findFirst({
        where: {
          id: candidate.id,
          status: UserStatus.ACTIVE,
          deletedAt: null,
          emailVerifiedAt: { not: null },
          OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
          ...(requireAdmin ? { AND: [{ OR: [
            { roles: { some: { role: { key: "ADMIN" } } } },
            { roles: { some: { role: { key: "STAFF" } }, none: { role: { key: "CUSTOMER" } } } },
          ] }] } : { roles: { some: { role: { key: "CUSTOMER" } }, every: { role: { key: "CUSTOMER" } } } }),
        },
        select: { id: true, email: true, firstName: true, lastName: true },
      });
      if (!currentUser) {
        throw new HttpError(401, "INVALID_CREDENTIALS", INVALID_CREDENTIALS);
      }

      await transaction.user.update({
        where: { id: currentUser.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
      const session = await transaction.authSession.create({
        data: {
          userId: currentUser.id,
          familyId: randomUUID(),
          customerOnly: !requireAdmin,
          refreshTokenHash: hashOpaqueToken(refreshToken),
          expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
        },
      });
      await writeAudit(
        transaction,
        request,
        response,
        requireAdmin ? "auth.admin.login" : "auth.customer.login",
        currentUser.id,
        currentUser.id,
      );
      return { user: currentUser, session };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );

  const accessToken = await createAccessToken(newSession.user, newSession.session.id);
  const csrfToken = setAuthCookies(response, accessToken, refreshToken);
  response.json({
    data: {
      user: publicAccount(newSession.user),
      csrfToken,
      expiresIn: ACCESS_TTL_SECONDS,
    },
  });
}

authRouter.get("/csrf", (_request, response) => {
  const csrfToken = setCsrfCookie(response);
  response.json({ data: { csrfToken } });
});

authRouter.post(
  "/social/:provider/start",
  authRateLimit,
  asyncHandler(async (request, response) => startSocial(request, response, "login")),
);

authRouter.post(
  "/social/:provider/link/start",
  authRateLimit,
  authenticate,
  asyncHandler(async (request, response) => {
    assertCustomerSession(request);
    await startSocial(request, response, "link");
  }),
);

authRouter.get(
  "/social/:provider/callback",
  authRateLimit,
  asyncHandler(async (request, response) => {
    response.setHeader("Referrer-Policy", "no-referrer");
    response.clearCookie(socialCookie, socialCookieOptions);
    try {
      const provider = socialProviderSchema.parse(request.params.provider);
      await completeSocialLogin(request, response, provider);
    } catch (error) {
      const code = error instanceof HttpError ? error.code : "";
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      const result =
        code === "SOCIAL_ACCOUNT_EXISTS" ? "account_exists" :
          conflict ? "link_conflict" :
            code === "SOCIAL_CANCELLED" ? "cancelled" : "failed";
      logger.warn({ event: "auth.social.failure", reason: result }, "Social sign-in did not complete.");
      const purpose: unknown = response.locals.socialPurpose;
      const returnTo: unknown = response.locals.socialReturnTo;
      const url = new URL(socialResultUrl(purpose === "link" ? "account" : "login", result));
      if (purpose !== "link" && returnTo === "checkout") url.searchParams.set("next", "checkout");
      response.redirect(303, url.toString());
    }
  }),
);

authRouter.post(
  "/mobile/start",
  authRateLimit,
  asyncHandler(async (request, response) => {
    response.json({ data: await startMobileChallenge(request, "login") });
  }),
);

authRouter.post(
  "/mobile/verify",
  authRateLimit,
  asyncHandler(async (request, response) => {
    const { phone, where } = await validateMobileChallenge(request, "login");
    const now = new Date();
    const refreshToken = createOpaqueToken();
    const result = await prisma.$transaction(async (transaction) => {
      const consumed = await transaction.mobileOtpChallenge.updateMany({
        where: { ...where, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        throw new HttpError(400, "OTP_INVALID", "The code is invalid or expired.");
      }
      const identity = await transaction.mobileIdentity.findUnique({
        where: { phone },
        include: { user: { include: { roles: { include: { role: true } } } } },
      });
      let user: AccountSummary;
      if (identity) {
        const account = identity.user;
        if (
          account.status !== UserStatus.ACTIVE ||
          account.deletedAt ||
          (account.lockedUntil && account.lockedUntil > now) ||
          !isCustomerRole(account.roles)
        ) {
          throw new HttpError(401, "MOBILE_LOGIN_DENIED", "This account cannot sign in.");
        }
        user = account;
      } else {
        const customer = await transaction.role.upsert({
          where: { key: "CUSTOMER" },
          update: {},
          create: {
            key: "CUSTOMER",
            name: "Customer",
            description: "Customer account.",
            isSystem: true,
          },
        });
        user = await transaction.user.create({
          data: {
            phone,
            status: UserStatus.ACTIVE,
            roles: { create: { roleId: customer.id } },
            mobileIdentity: { create: { phone } },
          },
          select: { id: true, email: true, firstName: true, lastName: true },
        });
      }
      const session = await transaction.authSession.create({
        data: {
          userId: user.id,
          familyId: randomUUID(),
          refreshTokenHash: hashOpaqueToken(refreshToken),
          expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
        },
      });
      await writeAudit(transaction, request, response, "auth.customer.mobile_login", user.id, user.id);
      return { user, session };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const accessToken = await createAccessToken(result.user, result.session.id);
    const csrfToken = setAuthCookies(response, accessToken, refreshToken);
    response.json({ data: { user: publicAccount(result.user), csrfToken, expiresIn: ACCESS_TTL_SECONDS } });
  }),
);

authRouter.post(
  "/mobile/link/start",
  authRateLimit,
  authenticate,
  asyncHandler(async (request, response) => {
    assertCustomerSession(request);
    response.json({ data: await startMobileChallenge(request, "link") });
  }),
);

authRouter.post(
  "/mobile/link/verify",
  authRateLimit,
  authenticate,
  asyncHandler(async (request, response) => {
    assertCustomerSession(request);
    const { phone, where } = await validateMobileChallenge(request, "link");
    try {
      await prisma.$transaction(async (transaction) => {
        const consumed = await transaction.mobileOtpChallenge.updateMany({
          where: { ...where, expiresAt: { gt: new Date() } },
          data: { consumedAt: new Date() },
        });
        if (consumed.count !== 1) {
          throw new HttpError(400, "OTP_INVALID", "The code is invalid or expired.");
        }
        await transaction.mobileIdentity.create({ data: { phone, userId: request.auth!.userId } });
        await transaction.user.update({ where: { id: request.auth!.userId }, data: { phone } });
        await writeAudit(transaction, request, response, "auth.customer.mobile_link", request.auth!.userId, request.auth!.userId);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new HttpError(409, "MOBILE_LINK_CONFLICT", "This number or account is already linked.");
      }
      throw error;
    }
    response.json({ data: { message: "Mobile number linked." } });
  }),
);

authRouter.post(
  "/register",
  authRateLimit,
  asyncHandler(async (request, response) => {
    const input = registrationSchema.parse(request.body);
    assertEmailProviderConfigured();
    const email = input.email.toLowerCase();
    const existing = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        status: true,
        deletedAt: true,
        passwordHash: true,
        roles: { select: { role: { select: { key: true } } } },
      },
    });
    if (existing) {
      if (
        !existing.emailVerifiedAt &&
        !hasPendingStaffInvitation(existing) &&
        existing.status === UserStatus.ACTIVE &&
        !existing.deletedAt
      ) {
        const token = await issueVerificationToken(existing.id);
        if (token) {
          startAuthEmailDelivery(
            request,
            "email-verification",
            email,
            hashOpaqueToken(token),
            makeVerificationMessage(token),
          );
        }
      }
      response.status(202).json({ data: { message: GENERIC_AUTH_MESSAGE } });
      return;
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await prisma.$transaction(async (transaction) => {
      const customerRole = await transaction.role.upsert({
        where: { key: "CUSTOMER" },
        update: {},
        create: {
          key: "CUSTOMER",
          name: "Customer",
          description: "Customer account.",
          isSystem: true,
        },
      });
      const created = await transaction.user.create({
        data: {
          email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          status: UserStatus.ACTIVE,
          roles: { create: { roleId: customerRole.id } },
        },
        select: { id: true, email: true },
      });
      await writeAudit(
        transaction,
        request,
        response,
        "auth.customer.register",
        created.id,
        created.id,
      );
      return created;
    });

    const token = await issueVerificationToken(user.id);
    if (token) {
      startAuthEmailDelivery(
        request,
        "email-verification",
        email,
        hashOpaqueToken(token),
        makeVerificationMessage(token),
      );
    }
    response.status(202).json({ data: { message: GENERIC_AUTH_MESSAGE } });
  }),
);

authRouter.post(
  "/login",
  authRateLimit,
  asyncHandler(async (request, response) => loginHandler(request, response, false)),
);

authRouter.post(
  "/admin/login",
  authRateLimit,
  asyncHandler(async (request, response) => loginHandler(request, response, true)),
);

authRouter.post(
  "/refresh",
  (request, response, next) => {
    const refreshToken = (request.cookies as Record<string, string> | undefined)?.[
      REFRESH_COOKIE
    ];
    if (!refreshToken) {
      clearAuthCookies(response);
      next(new HttpError(401, "SESSION_INVALID", "Sign in again to continue."));
      return;
    }
    next();
  },
  authRateLimit,
  asyncHandler(async (request, response) => {
    const refreshToken = (request.cookies as Record<string, string> | undefined)?.[
      REFRESH_COOKIE
    ];
    if (!refreshToken) {
      throw new HttpError(401, "SESSION_INVALID", "Sign in again to continue.");
    }

    const now = new Date();
    const nextRefreshToken = createOpaqueToken();
    const rotation = await prisma.$transaction(
      async (transaction) => {
        const current = await transaction.authSession.findUnique({
          where: { refreshTokenHash: hashOpaqueToken(refreshToken) },
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                status: true,
                emailVerifiedAt: true,
                mobileIdentity: { select: { id: true } },
                socialIdentities: { select: { id: true }, take: 1 },
                roles: { select: { role: { select: { key: true } } } },
                deletedAt: true,
              },
            },
          },
        });
        if (!current) return { state: "invalid" as const };
        if (current.revokedAt) {
          await transaction.authSession.updateMany({
            where: { familyId: current.familyId, revokedAt: null },
            data: { revokedAt: now },
          });
          return { state: "reused" as const, userId: current.userId };
        }
        if (
          current.expiresAt <= now ||
          current.user.status !== UserStatus.ACTIVE ||
          current.user.deletedAt ||
          (current.customerOnly && !isCustomerRole(current.user.roles)) ||
          (!current.user.emailVerifiedAt &&
            ((!current.user.mobileIdentity && !current.user.socialIdentities.length) ||
              !isCustomerRole(current.user.roles)))
        ) {
          await transaction.authSession.updateMany({
            where: { familyId: current.familyId, revokedAt: null },
            data: { revokedAt: now },
          });
          return { state: "invalid" as const };
        }

        const revoked = await transaction.authSession.updateMany({
          where: { id: current.id, revokedAt: null, expiresAt: { gt: now } },
          data: { revokedAt: now, lastUsedAt: now },
        });
        if (revoked.count !== 1) {
          await transaction.authSession.updateMany({
            where: { familyId: current.familyId, revokedAt: null },
            data: { revokedAt: now },
          });
          return { state: "reused" as const, userId: current.userId };
        }

        const nextSession = await transaction.authSession.create({
          data: {
            userId: current.userId,
            familyId: current.familyId,
            customerOnly: current.customerOnly,
            refreshTokenHash: hashOpaqueToken(nextRefreshToken),
            expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
          },
        });
        await transaction.authSession.update({
          where: { id: current.id },
          data: { replacedById: nextSession.id },
        });
        await writeAudit(
          transaction,
          request,
          response,
          "auth.session.refresh",
          current.userId,
          current.id,
        );
        return { state: "rotated" as const, user: current.user, session: nextSession };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (rotation.state !== "rotated") {
      clearAuthCookies(response);
      if (rotation.state === "reused") {
        logger.warn(
          { event: "auth.refresh.reuse", requestId: requestId(request, response) },
          "A rotated refresh token was reused.",
        );
      }
      throw new HttpError(401, "SESSION_INVALID", "Sign in again to continue.");
    }

    const accessToken = await createAccessToken(rotation.user, rotation.session.id);
    const csrfToken = setAuthCookies(response, accessToken, nextRefreshToken);
    response.json({
      data: {
        user: publicAccount(rotation.user),
        csrfToken,
        expiresIn: ACCESS_TTL_SECONDS,
      },
    });
  }),
);

authRouter.post(
  "/logout",
  asyncHandler(async (request, response) => {
    const refreshToken = (request.cookies as Record<string, string> | undefined)?.[
      REFRESH_COOKIE
    ];
    if (refreshToken) {
      const session = await prisma.authSession.findUnique({
        where: { refreshTokenHash: hashOpaqueToken(refreshToken) },
        select: { id: true, familyId: true, userId: true },
      });
      if (session) {
        await prisma.$transaction(async (transaction) => {
          await transaction.authSession.updateMany({
            where: { familyId: session.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          await writeAudit(
            transaction,
            request,
            response,
            "auth.session.logout",
            session.userId,
            session.id,
          );
        });
      }
    }
    clearAuthCookies(response);
    response.status(204).end();
  }),
);

authRouter.post(
  "/logout-all",
  authenticate,
  asyncHandler(async (request, response) => {
    await prisma.$transaction(async (transaction) => {
      await transaction.authSession.updateMany({
        where: { userId: request.auth!.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAudit(
        transaction,
        request,
        response,
        "auth.session.logout_all",
        request.auth!.userId,
        request.auth!.userId,
      );
    });
    clearAuthCookies(response);
    response.status(204).end();
  }),
);

authRouter.get(
  "/sessions",
  authenticate,
  asyncHandler(async (request, response) => {
    const sessions = await prisma.authSession.findMany({
      where: {
        userId: request.auth!.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, createdAt: true, lastUsedAt: true, expiresAt: true },
      orderBy: { lastUsedAt: "desc" },
    });
    response.json({ data: sessions });
  }),
);

authRouter.delete(
  "/sessions/:id",
  authenticate,
  asyncHandler(async (request, response) => {
    const sessionId = z.string().uuid().parse(request.params.id);
    const session = await prisma.authSession.findFirst({
      where: { id: sessionId, userId: request.auth!.userId, revokedAt: null },
      select: { id: true, familyId: true },
    });
    if (!session) {
      throw new HttpError(404, "SESSION_NOT_FOUND", "The session was not found.");
    }
    await prisma.$transaction(async (transaction) => {
      await transaction.authSession.updateMany({
        where: { familyId: session.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await writeAudit(
        transaction,
        request,
        response,
        "auth.session.revoke",
        request.auth!.userId,
        session.id,
      );
    });
    if (request.auth!.sessionId === session.id) clearAuthCookies(response);
    response.status(204).end();
  }),
);

authRouter.post(
  "/email/verification/resend",
  authRateLimit,
  asyncHandler(async (request, response) => {
    const input = z
      .object({ email: z.string().trim().email().max(320) })
      .parse(request.body);
    assertEmailProviderConfigured();
    const user = await prisma.user.findUnique({
      where: { email: input.email.toLowerCase() },
      select: {
        id: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        deletedAt: true,
        passwordHash: true,
        roles: { select: { role: { select: { key: true } } } },
      },
    });
    if (
      user &&
      !user.emailVerifiedAt &&
      !hasPendingStaffInvitation(user) &&
      user.status === UserStatus.ACTIVE &&
      !user.deletedAt
    ) {
      const token = await issueVerificationToken(user.id);
      if (token) {
        startAuthEmailDelivery(
          request,
          "email-verification",
          input.email.toLowerCase(),
          hashOpaqueToken(token),
          makeVerificationMessage(token),
        );
      }
    }
    response.status(202).json({ data: { message: GENERIC_AUTH_MESSAGE } });
  }),
);

authRouter.post(
  "/email/verify",
  authRateLimit,
  asyncHandler(async (request, response) => {
    const input = z.object({ token: rawTokenSchema }).parse(request.body);
    const tokenHash = hashOpaqueToken(input.token);
    const now = new Date();
    const token = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, expiresAt: true, consumedAt: true },
    });
    if (!token || token.consumedAt || token.expiresAt <= now) {
      throw new HttpError(
        400,
        "INVALID_VERIFICATION_TOKEN",
        "The verification link is invalid or expired.",
      );
    }
    await prisma.$transaction(
      async (transaction) => {
        const consumed = await transaction.emailVerificationToken.updateMany({
          where: { id: token.id, consumedAt: null, expiresAt: { gt: now } },
          data: { consumedAt: now },
        });
        if (consumed.count !== 1) {
          throw new HttpError(
            400,
            "INVALID_VERIFICATION_TOKEN",
            "The verification link is invalid or expired.",
          );
        }
        const verified = await transaction.user.updateMany({
          where: { id: token.userId, status: UserStatus.ACTIVE, deletedAt: null,
            NOT: { passwordHash: null, roles: { some: { role: { key: "STAFF" } } } } },
          data: { emailVerifiedAt: now },
        });
        if (verified.count !== 1) {
          throw new HttpError(
            400,
            "INVALID_VERIFICATION_TOKEN",
            "The verification link is invalid or expired.",
          );
        }
        await transaction.emailVerificationToken.updateMany({
          where: { userId: token.userId, id: { not: token.id }, consumedAt: null },
          data: { consumedAt: now },
        });
        await writeAudit(
          transaction,
          request,
          response,
          "auth.email.verify",
          token.userId,
          token.userId,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.json({
      data: { message: "Email address verified. You can now sign in." },
    });
  }),
);

authRouter.post(
  "/staff/accept-invitation",
  authRateLimit,
  asyncHandler(async (request, response) => {
    const input = z.object({ token: rawTokenSchema, password: passwordSchema }).strict().parse(request.body);
    const now = new Date();
    const invitation = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashOpaqueToken(input.token) },
      select: { id: true, userId: true, expiresAt: true, consumedAt: true },
    });
    if (!invitation || invitation.consumedAt || invitation.expiresAt <= now) {
      throw new HttpError(400, "INVALID_INVITATION", "The invitation is invalid or expired.");
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    const checkedAt = new Date();
    await prisma.$transaction(async (transaction) => {
      const consumed = await transaction.passwordResetToken.updateMany({
        where: { id: invitation.id, consumedAt: null, expiresAt: { gt: checkedAt } },
        data: { consumedAt: checkedAt },
      });
      if (consumed.count !== 1) throw new HttpError(400, "INVALID_INVITATION", "The invitation is invalid or expired.");
      const updated = await transaction.user.updateMany({
        where: {
          id: invitation.userId, status: UserStatus.ACTIVE, deletedAt: null, emailVerifiedAt: null, passwordHash: null,
          roles: { some: { role: { key: "STAFF" } }, none: { role: { key: "CUSTOMER" } } },
        },
        data: { passwordHash, emailVerifiedAt: checkedAt, failedLoginAttempts: 0, lockedUntil: null },
      });
      if (updated.count !== 1) throw new HttpError(400, "INVALID_INVITATION", "The invitation is invalid or expired.");
      await transaction.passwordResetToken.updateMany({
        where: { userId: invitation.userId, id: { not: invitation.id }, consumedAt: null },
        data: { consumedAt: checkedAt },
      });
      await writeAudit(transaction, request, response, "auth.staff.invitation.accept", invitation.userId, invitation.userId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    clearAuthCookies(response);
    response.json({ data: { message: "Account activated. Sign in to the admin dashboard." } });
  }),
);

authRouter.post(
  "/password/forgot",
  authRateLimit,
  asyncHandler(async (request, response) => {
    const input = z
      .object({ email: z.string().trim().email().max(320) })
      .parse(request.body);
    assertEmailProviderConfigured();
    const user = await prisma.user.findFirst({
      where: {
        email: input.email.toLowerCase(),
        status: UserStatus.ACTIVE,
        emailVerifiedAt: { not: null },
        deletedAt: null,
      },
      select: { id: true, email: true },
    });
    if (user) {
      const token = await issuePasswordResetToken(user.id);
      if (token) {
        startAuthEmailDelivery(
          request,
          "password-reset",
          input.email.toLowerCase(),
          hashOpaqueToken(token),
          makePasswordResetMessage(token),
        );
      }
    }
    response.status(202).json({ data: { message: GENERIC_AUTH_MESSAGE } });
  }),
);

authRouter.post(
  "/password/reset",
  authRateLimit,
  asyncHandler(async (request, response) => {
    const input = z
      .object({ token: rawTokenSchema, password: passwordSchema })
      .parse(request.body);
    const tokenHash = hashOpaqueToken(input.token);
    const now = new Date();
    const token = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, expiresAt: true, consumedAt: true },
    });
    if (!token || token.consumedAt || token.expiresAt <= now) {
      throw new HttpError(
        400,
        "INVALID_RESET_TOKEN",
        "The password reset link is invalid or expired.",
      );
    }
    const passwordHash = await bcrypt.hash(input.password, 12);
    await prisma.$transaction(
      async (transaction) => {
        const consumed = await transaction.passwordResetToken.updateMany({
          where: { id: token.id, consumedAt: null, expiresAt: { gt: now } },
          data: { consumedAt: now },
        });
        if (consumed.count !== 1) {
          throw new HttpError(
            400,
            "INVALID_RESET_TOKEN",
            "The password reset link is invalid or expired.",
          );
        }
        const updated = await transaction.user.updateMany({
          where: { id: token.userId, status: UserStatus.ACTIVE, deletedAt: null, emailVerifiedAt: { not: null } },
          data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
        });
        if (updated.count !== 1) {
          throw new HttpError(400, "INVALID_RESET_TOKEN", "The password reset link is invalid or expired.");
        }
        await transaction.authSession.updateMany({
          where: { userId: token.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await transaction.passwordResetToken.updateMany({
          where: { userId: token.userId, id: { not: token.id }, consumedAt: null },
          data: { consumedAt: now },
        });
        await writeAudit(
          transaction,
          request,
          response,
          "auth.password.reset",
          token.userId,
          token.userId,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    clearAuthCookies(response);
    response.json({
      data: { message: "Password updated. Sign in with your new password." },
    });
  }),
);

authRouter.get(
  "/me",
  authenticate,
  asyncHandler(async (request, response) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: request.auth!.userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        status: true,
        emailVerifiedAt: true,
        createdAt: true,
        roles: {
          select: { role: { select: { key: true, name: true } } },
        },
      },
    });
    response.json({ data: user });
  }),
);
