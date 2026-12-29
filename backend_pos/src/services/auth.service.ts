import { recordAuditEvent } from "./auditLog.service";
import { prisma } from "../config/prisma";
import { env } from "../config/env";
import { ApiError } from "../utils/errors";
import { comparePassword, hashPassword } from "../utils/password";
import { signToken } from "../utils/jwt";
import type { CreateWaiterInput, UpdateProfileInput } from "../validators/auth.validator";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
};

export const login = async (email: string, password: string, rememberDevice = false) => {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      name: true,
      email: true,
      password: true,
      role: true,
      failedLoginAttempts: true,
      lockedUntil: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!user) {
    throw new ApiError(401, "Invalid credentials");
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const minutesLeft = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000);
    throw new ApiError(
      403,
      `Account locked. Try again in ${minutesLeft} minute${minutesLeft === 1 ? "" : "s"}.`,
    );
  }

  const isValid = await comparePassword(password, user.password);
  if (!isValid) {
    const failedAttempts = user.failedLoginAttempts + 1;
    const isLocked = failedAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: failedAttempts,
        lockedUntil: isLocked ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null,
      },
    });

    if (isLocked) {
      throw new ApiError(
        403,
        `Account locked after ${MAX_FAILED_LOGIN_ATTEMPTS} failed login attempts. Try again in ${LOCKOUT_MINUTES} minutes.`,
      );
    }

    throw new ApiError(401, "Invalid credentials");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null },
  });

  const token = signToken(
    { sub: user.id, role: user.role },
    rememberDevice ? env.JWT_REMEMBER_EXPIRES_IN : undefined,
  );

  const {
    password: _password,
    failedLoginAttempts: _failedLoginAttempts,
    lockedUntil: _lockedUntil,
    ...safeUser
  } = user;
  return { token, user: safeUser };
};

export const getMe = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: userSelect,
  });

  if (!user) {
    throw new ApiError(404, "User not found");
  }

  return user;
};

export const createWaiter = async (actorId: string, input: CreateWaiterInput) => {
  const email = input.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new ApiError(409, "A user with this email already exists");
  }

  const password = await hashPassword(input.password);
  return prisma.$transaction(async (tx) => {
    const waiter = await tx.user.create({
      data: { name: input.name, email, password, role: "WAITER" },
      select: userSelect,
    });
    await recordAuditEvent(tx, actorId, waiter.id, {
      entityType: "User",
      action: "WAITER_CREATED",
    });
    return waiter;
  });
};

export const updateProfile = async (userId: string, input: UpdateProfileInput) => {
  const email = input.email.toLowerCase();
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user) {
    throw new ApiError(404, "User not found");
  }

  const isValid = await comparePassword(input.password, user.password);
  if (!isValid) {
    throw new ApiError(400, "Current password is incorrect");
  }

  if (email !== user.email) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.id !== userId) {
      throw new ApiError(409, "A user with this email already exists");
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: userId },
      data: { name: input.name, email },
      select: userSelect,
    });
    await recordAuditEvent(tx, userId, userId, { entityType: "User", action: "PROFILE_UPDATED" });
    return updated;
  });
};

export const changePassword = async (userId: string, oldPassword: string, newPassword: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user) {
    throw new ApiError(404, "User not found");
  }

  const isValid = await comparePassword(oldPassword, user.password);
  if (!isValid) {
    throw new ApiError(400, "Old password is incorrect");
  }

  const hashed = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { password: hashed } });
    await recordAuditEvent(tx, userId, userId, { entityType: "User", action: "PASSWORD_CHANGED" });
  });

  return true;
};
