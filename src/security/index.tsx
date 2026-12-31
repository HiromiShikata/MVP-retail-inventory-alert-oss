import { useEffect, useState } from "react";
import { api } from "../api/client";
import { SecurityPresentation } from "./adapter/presentation/SecurityPresentation";
export function SecurityScreen() {
  const [required, setRequired] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    api
      .getTwoFactorRequirement()
      .then((value) => {
        setRequired(value.required);
        setLoaded(true);
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "読み込めません"),
      );
  }, []);
  const change = async (next: boolean) => {
    setSubmitting(true);
    setError(null);
    try {
      const saved = await api.setTwoFactorRequirement(next);
      setRequired(saved.required);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "保存できません");
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <SecurityPresentation
      required={required}
      loaded={loaded}
      submitting={submitting}
      error={error}
      onChange={(next) => void change(next)}
    />
  );
}
