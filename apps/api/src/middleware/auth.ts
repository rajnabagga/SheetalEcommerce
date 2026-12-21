import type { NextFunction, Request, Response } from "express";
import { jwtVerify } from "jose";
import { HttpError } from "../lib/http-error.js";
import { prisma } from "../lib/prisma.js";
import { getJwtSecret } from "../config/env.js";
import { ACCESS_COOKIE } from "../lib/auth-cookies.js";

export type AuthContext = {
  userId: string;
  email: string | null;
  sessionId: string;
  roles: string[];
  permissions: string[];
};

declare module "express-serve-static-core" {
  interface Request {
    auth?: AuthContext;
  }
}

export async function authenticate(
  request: Request,
  _response: Response,
  next: NextFunction,
) {
  try {
    const cookieToken = (request.cookies as Record<string, string> | undefined)?.[
      ACCESS_COOKIE
    ];
    if (!cookieToken) {
      throw new HttpError(401, "UNAUTHENTICATED", "Authentication is required.");
    }

    let subject: string;
    let sessionId: string;
    try {
      const verified = await jwtVerify(cookieToken, getJwtSecret(), {
        algorithms: ["HS256"],
        issuer: "sheetal-api",
        audience: "sheetal-client",
        requiredClaims: ["sub", "sid", "exp", "iat"],
      });
      subject = verified.payload.sub ?? "";
      sessionId = typeof verified.payload.sid === "string" ? verified.payload.sid : "";
    } catch {
      throw new HttpError(
        401,
        "INVALID_TOKEN",
        "The access token is invalid or expired.",
      );
    }

    if (!subject || !sessionId) {
      throw new HttpError(401, "INVALID_TOKEN", "The access token has no subject.");
    }

    const now = new Date();
    const user = await prisma.user.findFirst({
      where: {
        id: subject,
        status: "ACTIVE",
        OR: [
          { emailVerifiedAt: { not: null } },
          {
            OR: [
              { mobileIdentity: { isNot: null } },
              { socialIdentities: { some: {} } },
            ],
            roles: {
              some: { role: { key: "CUSTOMER" } },
              every: { role: { key: "CUSTOMER" } },
            },
          },
        ],
        deletedAt: null,
        authSessions: {
          some: {
            id: sessionId,
            revokedAt: null,
            expiresAt: { gt: now },
            OR: [
              { customerOnly: false },
              {
                customerOnly: true,
                user: {
                  roles: {
                    some: { role: { key: "CUSTOMER" } },
                    every: { role: { key: "CUSTOMER" } },
                  },
                },
              },
            ],
          },
        },
      },
      select: {
        id: true,
        email: true,
        roles: {
          select: {
            role: {
              select: {
                key: true,
                permissions: {
                  select: { permission: { select: { key: true } } },
                },
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new HttpError(
        401,
        "INVALID_TOKEN",
        "The account is inactive or no longer exists.",
      );
    }

    request.auth = {
      userId: user.id,
      email: user.email,
      sessionId,
      roles: user.roles.map(({ role }) => role.key),
      permissions: user.roles.flatMap(({ role }) =>
        role.permissions.map(({ permission }) => permission.key),
      ),
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requirePermission(...permissions: string[]) {
  return (request: Request, _response: Response, next: NextFunction) => {
    if (!request.auth) {
      next(new HttpError(401, "UNAUTHENTICATED", "Authentication is required."));
      return;
    }
    if (!hasAllPermissions(request.auth.permissions, permissions)) {
      next(
        new HttpError(
          403,
          "FORBIDDEN",
          "You do not have permission to perform this action.",
        ),
      );
      return;
    }
    next();
  };
}

export function hasAllPermissions(
  grantedPermissions: readonly string[],
  requiredPermissions: readonly string[],
) {
  return requiredPermissions.every((permission) =>
    grantedPermissions.includes(permission),
  );
}
