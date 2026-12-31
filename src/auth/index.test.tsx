import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ me: vi.fn(), login: vi.fn(), verifyLogin: vi.fn(), enrollLogin: vi.fn(), logout: vi.fn(), prefetchScreen: vi.fn() }));
vi.mock("../api/client", () => ({ api: apiMock }));
import { AuthGate } from "./index";

afterEach(() => vi.clearAllMocks());

describe("AuthGate", () => {
  it("renders a loading skeleton while checking the session", () => {
    apiMock.me.mockReturnValue(new Promise(() => undefined));
    render(<AuthGate>{() => <div>children</div>}</AuthGate>);
    expect(screen.queryByText("children")).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("shows the login form after a 401 and displays login errors as an alert", async () => {
    apiMock.me.mockRejectedValue({ status: 401 });
    apiMock.login.mockRejectedValue({ status: 401, error: "ログインできません" });
    render(<AuthGate>{() => <div>children</div>}</AuthGate>);
    expect(await screen.findByLabelText("ID")).toBeTruthy();
    expect(screen.getByLabelText("パスワード").getAttribute("type")).toBe("password");
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "staff" } });
    fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ログインできません");
  });

  it("renders children with logout and returns to login after logout", async () => {
    apiMock.me.mockResolvedValue({ userId: "staff", displayName: "担当者" });
    apiMock.logout.mockResolvedValue({});
    render(<AuthGate>{(logout) => <button onClick={logout}>inside logout</button>}</AuthGate>);
    expect(await screen.findByText("inside logout")).toBeTruthy();
    fireEvent.click(screen.getByText("inside logout"));
    await waitFor(() => expect(screen.getByLabelText("ID")).toBeTruthy());
    expect(apiMock.logout).toHaveBeenCalledTimes(1);
  });

  it("returns to login when the session expires", async () => {
    apiMock.me.mockResolvedValue({ userId: "staff", displayName: "担当者" });
    render(<AuthGate>{() => <div>children</div>}</AuthGate>);
    expect(await screen.findByText("children")).toBeTruthy();

    window.dispatchEvent(new Event("session-expired"));

    await waitFor(() => expect(screen.queryByText("children")).toBeNull());
    expect(screen.getByLabelText("ID")).toBeTruthy();
  });

  it("passes the signed-in user to its children and starts the first screen's reads while checking the session", async () => {
    const user = { userId: "taro.test", tenantName: "株式会社サンプル" };
    apiMock.me.mockResolvedValue(user);
    location.hash = "#/alerts?store=S-1";
    const seen = vi.fn();
    render(<AuthGate>{(_logout, authUser) => { seen(authUser); return <div>children</div>; }}</AuthGate>);
    expect(apiMock.prefetchScreen).toHaveBeenCalledWith("alerts", "S-1");
    expect(await screen.findByText("children")).toBeTruthy();
    expect(seen).toHaveBeenLastCalledWith(user);
    expect(apiMock.me).toHaveBeenCalledTimes(1);
  });

  it("keeps the user out of the app after the password step asks for TOTP", async () => {
    apiMock.me.mockRejectedValueOnce({ status: 401 });
    apiMock.login.mockResolvedValue({ twoFactor: "verify", challengeToken: "challenge" });
    render(<AuthGate>{() => <div>children</div>}</AuthGate>);
    await screen.findByLabelText("ID");
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "staff" } });
    fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    expect(await screen.findByLabelText("認証コード")).toBeVisible();
    expect(screen.queryByText("children")).toBeNull();
    expect(apiMock.me).toHaveBeenCalledOnce();
  });

  it("verifies a challenge and enters the app only after the second step", async () => {
    apiMock.me.mockRejectedValueOnce({ status: 401 }).mockResolvedValue({ userId: "staff", displayName: "担当者" });
    apiMock.login.mockResolvedValue({ twoFactor: "verify", challengeToken: "challenge" });
    apiMock.verifyLogin.mockResolvedValue({ userId: "staff", displayName: "担当者" });
    render(<AuthGate>{() => <div>children</div>}</AuthGate>);
    await screen.findByLabelText("ID");
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "staff" } });
    fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    fireEvent.change(await screen.findByLabelText("認証コード"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "確認" }));
    expect(await screen.findByText("children")).toBeVisible();
    expect(apiMock.verifyLogin).toHaveBeenCalledWith("challenge", "123456");
  });

  it.each([
    {
      name: "password login",
      loginResult: { userId: "staff", displayName: "担当者" },
      complete: async (): Promise<void> => undefined,
      setup: (): void => undefined,
    },
    {
      name: "verification-code login",
      loginResult: { twoFactor: "verify", challengeToken: "challenge" },
      complete: async (): Promise<void> => {
        fireEvent.change(await screen.findByLabelText("認証コード"), { target: { value: "123456" } });
        fireEvent.click(screen.getByRole("button", { name: "確認" }));
      },
      setup: (): void => {
        apiMock.verifyLogin.mockResolvedValue({ userId: "staff", displayName: "担当者" });
      },
    },
    {
      name: "enrollment login",
      loginResult: { twoFactor: "enroll", challengeToken: "challenge", secret: "secret", otpauthUri: "otpauth://totp/test" },
      complete: async (): Promise<void> => {
        fireEvent.change(await screen.findByLabelText("認証コード"), { target: { value: "123456" } });
        fireEvent.click(screen.getByRole("button", { name: "登録" }));
        fireEvent.click(await screen.findByRole("button", { name: "保存しました" }));
      },
      setup: (): void => {
        apiMock.enrollLogin.mockResolvedValue({ userId: "staff", displayName: "担当者", recoveryCodes: ["code-1"] });
      },
    },
  ])("loads the full current user after $name", async ({ loginResult, complete, setup }) => {
    const fullUser = {
      userId: "staff",
      displayName: "担当者",
      roleId: "manager",
      permissions: ["alerts:read", "orders:write"],
      tenantName: "株式会社サンプル",
      twoFactorAvailable: true,
    };
    apiMock.me.mockRejectedValueOnce({ status: 401 }).mockResolvedValue(fullUser);
    apiMock.login.mockResolvedValue(loginResult);
    setup();
    render(<AuthGate>{(_logout, authUser) => authUser && <div>{authUser.roleId} {authUser.permissions?.join(",")}</div>}</AuthGate>);
    await screen.findByLabelText("ID");
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "staff" } });
    fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    await complete();
    expect(await screen.findByText("manager alerts:read,orders:write")).toBeVisible();
    expect(apiMock.me).toHaveBeenCalledTimes(2);
  });

  it("shows an error when the full current user cannot be loaded after sign-in", async () => {
    apiMock.me.mockRejectedValueOnce({ status: 401 }).mockRejectedValueOnce(new Error("ユーザー情報を取得できません"));
    apiMock.login.mockResolvedValue({ userId: "staff", displayName: "担当者" });
    render(<AuthGate>{() => <div>children</div>}</AuthGate>);
    await screen.findByLabelText("ID");
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "staff" } });
    fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ユーザー情報を取得できません");
    expect(screen.queryByText("children")).toBeNull();
  });

  it("returns to the password form when a challenge has expired", async () => {
    apiMock.me.mockRejectedValueOnce({ status: 401 });
    apiMock.login.mockResolvedValue({ twoFactor: "verify", challengeToken: "challenge" });
    apiMock.verifyLogin.mockRejectedValue({ status: 410, error: "ログインをやり直してください" });
    render(<AuthGate>{() => <div>children</div>}</AuthGate>);
    await screen.findByLabelText("ID");
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "staff" } });
    fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    fireEvent.change(await screen.findByLabelText("認証コード"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "確認" }));
    expect(await screen.findByLabelText("ID")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("ログインをやり直してください");
  });

  it.each([
    { name: "verification-code login", action: "logout" },
    { name: "verification-code login", action: "session-expired" },
    { name: "enrollment login", action: "logout" },
    { name: "enrollment login", action: "session-expired" },
  ])("returns to the ID and password form after $name and $action", async ({ name, action }) => {
    let logout: (() => void) | undefined;
    apiMock.me.mockRejectedValueOnce({ status: 401 }).mockResolvedValue({ userId: "staff", displayName: "担当者" });
    apiMock.login.mockResolvedValue(
      name === "verification-code login"
        ? { twoFactor: "verify", challengeToken: "challenge" }
        : { twoFactor: "enroll", challengeToken: "challenge", secret: "secret", otpauthUri: "otpauth://totp/test" },
    );
    apiMock.verifyLogin.mockResolvedValue({ userId: "staff", displayName: "担当者" });
    apiMock.enrollLogin.mockResolvedValue({ userId: "staff", displayName: "担当者", recoveryCodes: ["code-1"] });
    render(
      <AuthGate>
        {(providedLogout) => {
          logout = providedLogout;
          return <div>children</div>;
        }}
      </AuthGate>,
    );
    await screen.findByLabelText("ID");
    fireEvent.change(screen.getByLabelText("ID"), { target: { value: "staff" } });
    fireEvent.change(screen.getByLabelText("パスワード"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    fireEvent.change(await screen.findByLabelText("認証コード"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: name === "verification-code login" ? "確認" : "登録" }));
    if (name === "enrollment login") fireEvent.click(await screen.findByRole("button", { name: "保存しました" }));
    await screen.findByText("children");

    if (action === "logout") {
      logout?.();
    } else {
      window.dispatchEvent(new Event("session-expired"));
    }

    await waitFor(() => expect(screen.getByLabelText("ID")).toBeVisible());
    expect(screen.getByLabelText("パスワード").getAttribute("type")).toBe("password");
    expect(screen.queryByLabelText("認証コード")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
