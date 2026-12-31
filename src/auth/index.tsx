import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api, type AuthUser } from "../api/client";
import { parseRoute } from "../domain/route";
import { Skeleton } from "../components/ui/skeleton";
import { Card, CardContent } from "../components/ui/card";
import LoginForm from "./adapter/presentation";
import { TwoFactorVerifyForm } from "./adapter/presentation/TwoFactorVerifyForm";
import { TwoFactorEnrollForm } from "./adapter/presentation/TwoFactorEnrollForm";
import { RecoveryCodesPanel } from "./adapter/presentation/RecoveryCodesPanel";
type LoginChallengeState = { kind: "verify"; challengeToken: string } | { kind: "enroll"; challengeToken: string; secret: string; otpauthUri: string };

function AuthCard({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm overflow-hidden">
        <CardContent className="p-6">{children}</CardContent>
      </Card>
    </main>
  );
}

export function AuthGate({ children }: { children: (logout: () => void, authUser: AuthUser | null) => ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [challenge, setChallenge] = useState<LoginChallengeState | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const clearAuthTransientState = () => {
    setChallenge(null);
    setRecoveryCodes(null);
    setError(null);
  };
  const loadCurrentUser = async () => {
    try {
      setAuthUser(await api.me());
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "ユーザー情報を取得できません");
      return false;
    }
  };
  useEffect(() => {
    const handleSessionExpired = () => { setAuthUser(null); setChecking(false); clearAuthTransientState(); };
    window.addEventListener("session-expired", handleSessionExpired);
    const route = parseRoute(location.hash);
    const storeId = "storeId" in route ? "" : (route.filters?.store ?? "");
    api.prefetchScreen?.(route.screen, storeId);
    api.me().then(setAuthUser).catch(() => setAuthUser(null)).finally(() => setChecking(false));
    return () => window.removeEventListener("session-expired", handleSessionExpired);
  }, []);
  const login = async (userId: string, password: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const result = await api.login(userId, password);
      if ("twoFactor" in result && result.twoFactor === "verify") setChallenge({ kind: "verify", challengeToken: result.challengeToken });
      else if ("twoFactor" in result && result.twoFactor === "enroll") setChallenge({ kind: "enroll", challengeToken: result.challengeToken, secret: result.secret, otpauthUri: result.otpauthUri });
      else if (!("twoFactor" in result) && (await loadCurrentUser())) clearAuthTransientState();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "ログインできません");
    } finally {
      setSubmitting(false);
    }
  };
  const verify = async (code: string) => {
    if (!challenge) return;
    setSubmitting(true);
    setError(null);
    try {
      if (challenge.kind === "verify") {
        await api.verifyLogin(challenge.challengeToken, code);
        if (await loadCurrentUser()) clearAuthTransientState();
      } else {
        const result = await api.enrollLogin(challenge.challengeToken, code);
        setChallenge(null);
        setError(null);
        setRecoveryCodes(result.recoveryCodes);
      }
    } catch (reason) {
      const status = (reason as { status?: number }).status;
      if (status === 410) {
        setChallenge(null);
        setError("ログインをやり直してください");
      } else setError(reason instanceof Error ? reason.message : "認証できません");
    } finally {
      setSubmitting(false);
    }
  };
  const logout = async () => { await api.logout(); setAuthUser(null); clearAuthTransientState(); };
  const completeRecoveryCodes = async () => { if (await loadCurrentUser()) clearAuthTransientState(); };
  if (checking) return <Skeleton role="status" className="m-5 min-h-24 md:m-6 animate-pulse rounded-md bg-muted">読み込み中</Skeleton>;
  if (authUser) return <>{children(logout, authUser)}</>;
  if (recoveryCodes)
    return (
      <AuthCard>
        <RecoveryCodesPanel codes={recoveryCodes} onDone={completeRecoveryCodes} errorMessage={error} />
      </AuthCard>
    );
  if (challenge?.kind === "verify")
    return (
      <AuthCard>
        <TwoFactorVerifyForm onSubmit={verify} onCancel={() => setChallenge(null)} errorMessage={error} submitting={submitting} />
      </AuthCard>
    );
  if (challenge?.kind === "enroll")
    return (
      <AuthCard>
        <TwoFactorEnrollForm
          secret={challenge.secret}
          otpauthUri={challenge.otpauthUri}
          onSubmit={verify}
          onCancel={() => setChallenge(null)}
          errorMessage={error}
          submitting={submitting}
        />
      </AuthCard>
    );
  return <LoginForm onSubmit={login} errorMessage={error} submitting={submitting} />;
}
