export type RateLimitBinding = {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
};

export const TOO_MANY_ATTEMPTS_MESSAGE = "試行回数が多すぎます。しばらくしてから再度お試しください";

export type AuthRateLimits = {
  loginIpUser?: RateLimitBinding;
  loginIp?: RateLimitBinding;
  twoFactorPassword?: RateLimitBinding;
  disabledForLocalDevelopment?: boolean;
};

export class RateLimitUnavailableError extends Error {}

export const clientAddress = (request: Request): string =>
  request.headers.get("cf-connecting-ip") ?? "unknown";

const isAllowed = async (
  binding: RateLimitBinding | undefined,
  key: string,
  disabledForLocalDevelopment: boolean,
): Promise<boolean> => {
  if (binding === undefined) {
    if (disabledForLocalDevelopment) return true;
    throw new RateLimitUnavailableError();
  }
  return (await binding.limit({ key })).success;
};

export const allowLoginAttempt = async (
  limits: AuthRateLimits | undefined,
  request: Request,
  userId: string,
): Promise<boolean> => {
  const ip = clientAddress(request);
  const [ipAllowed, ipUserAllowed] = await Promise.all([
    isAllowed(limits?.loginIp, ip, limits?.disabledForLocalDevelopment === true),
    isAllowed(limits?.loginIpUser, JSON.stringify([ip, userId]), limits?.disabledForLocalDevelopment === true),
  ]);
  return ipAllowed && ipUserAllowed;
};

export const allowLoginIpAttempt = async (
  limits: AuthRateLimits | undefined,
  request: Request,
): Promise<boolean> =>
  isAllowed(
    limits?.loginIp,
    clientAddress(request),
    limits?.disabledForLocalDevelopment === true,
  );

export const allowTwoFactorPassword = (
  binding: RateLimitBinding | undefined,
  userId: string,
  disabledForLocalDevelopment = false,
): Promise<boolean> => isAllowed(binding, userId, disabledForLocalDevelopment);
