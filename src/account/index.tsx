import { useEffect, useState } from "react";
import { api } from "../api/client";
import { AccountPresentation } from "./adapter/presentation/AccountPresentation";
export function AccountScreen() {
  const [status, setStatus] = useState<{
    enabled: boolean;
    recoveryCodesRemaining: number;
    tenantRequired: boolean;
  } | null>(null);
  const [setup, setSetup] = useState<{
    secret: string;
    otpauthUri: string;
  } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const load = () =>
    api
      .twoFactorStatus()
      .then((value) => {
        setStatus(value);
        setError(null);
      })
      .catch((reason) => {
        setStatus({
          enabled: false,
          recoveryCodesRemaining: 0,
          tenantRequired: false,
        });
        setError(reason instanceof Error ? reason.message : "読み込めません");
      });
  useEffect(() => {
    void load();
  }, []);
  const run = async (action: () => Promise<void>) => {
    setSubmitting(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作できません");
    } finally {
      setSubmitting(false);
    }
  };
  if (!status) return <p role="status">読み込み中</p>;
  return (
    <AccountPresentation
      status={status}
      setup={setup}
      codes={codes}
      password={password}
      code={code}
      error={error}
      submitting={submitting}
      onPassword={setPassword}
      onCode={setCode}
      onBegin={() =>
        void run(async () => {
          setSetup(await api.setupTwoFactor(password));
          setPassword("");
          setCode("");
        })
      }
      onEnable={() =>
        void run(async () => {
          setCodes((await api.enableTwoFactor(code)).recoveryCodes);
          setCode("");
        })
      }
      onRegenerate={() =>
        void run(async () => {
          setCodes((await api.regenerateRecoveryCodes(password)).recoveryCodes);
          setPassword("");
        })
      }
      onDisable={() =>
        void run(async () => {
          await api.disableTwoFactor(password);
          setPassword("");
          setSetup(null);
          setCode("");
          await load();
        })
      }
      onDone={() => {
        setCodes(null);
        setSetup(null);
        setCode("");
        void load();
      }}
    />
  );
}
