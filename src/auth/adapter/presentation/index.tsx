import { useState } from "react";
import type { FormEvent } from "react";
import { Alert } from "../../../components/ui/alert";
import { Button } from "../../../components/ui/button";
import { Card, CardContent, CardHeader } from "../../../components/ui/card";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";

type LoginFormProps = {
  onSubmit: (userId: string, password: string) => void;
  errorMessage: string | null;
  submitting: boolean;
};

export function LoginForm({ onSubmit, errorMessage, submitting }: LoginFormProps) {
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(userId, password);
  };

  return <main className="flex min-h-screen items-center justify-center bg-background p-4"><Card className="w-full max-w-sm overflow-hidden"><CardHeader className="border-b border-border px-6 py-4"><h1 className="text-lg font-semibold">在庫アラート</h1></CardHeader><CardContent className="p-6"><form onSubmit={submit} className="grid gap-4"><div className="grid gap-1.5"><Label htmlFor="user-id" className="text-sm font-medium">ID</Label><Input id="user-id" className="w-full" value={userId} onChange={event => setUserId(event.target.value)} autoComplete="username" /></div><div className="grid gap-1.5"><Label htmlFor="password" className="text-sm font-medium">パスワード</Label><Input id="password" className="w-full" type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" /></div>{errorMessage && <Alert className="mt-0" role="alert">{errorMessage}</Alert>}<Button type="submit" className="w-full" disabled={submitting}>ログイン</Button></form></CardContent></Card></main>;
}

export default LoginForm;
