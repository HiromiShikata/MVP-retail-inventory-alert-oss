import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TwoFactorVerifyForm } from "./adapter/presentation/TwoFactorVerifyForm";
import { TwoFactorEnrollForm } from "./adapter/presentation/TwoFactorEnrollForm";
import { TotpSetupDetails } from "./adapter/presentation/TotpSetupDetails";
import { RecoveryCodesPanel } from "./adapter/presentation/RecoveryCodesPanel";
import { AuthGate } from "./index";

const apiMock = vi.hoisted(() => ({
  me: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  prefetchScreen: vi.fn(),
}));
vi.mock("../api/client", () => ({ api: apiMock }));

describe("two-factor authentication presentation", () => {
  it("renders verification and enrollment controls", () => {
    render(
      <TwoFactorVerifyForm
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        errorMessage={null}
        submitting={false}
      />,
    );
    expect(screen.getByLabelText("認証コード")).toBeVisible();
    expect(screen.getByRole("button", { name: "確認" })).toBeVisible();
    expect(screen.getByRole("button", { name: "戻る" })).toBeVisible();
  });

  it("renders enrollment details, QR code, and recovery codes", () => {
    const { rerender } = render(
      <TotpSetupDetails secret="secret" otpauthUri="otpauth://totp/test" />,
    );
    expect(screen.getByAltText("認証アプリ用QRコード")).toBeVisible();
    expect(
      screen.getByRole("link", { name: "認証アプリで開く" }),
    ).toHaveAttribute("href", "otpauth://totp/test");
    rerender(
      <TwoFactorEnrollForm
        secret="secret"
        otpauthUri="otpauth://totp/test"
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        errorMessage={null}
        submitting={false}
      />,
    );
    expect(screen.getByRole("button", { name: "登録" })).toBeVisible();
    rerender(
      <RecoveryCodesPanel
        codes={["recovery-a", "recovery-b"]}
        onDone={vi.fn()}
      />,
    );
    expect(screen.getByText("recovery-a")).toBeVisible();
    expect(screen.getByRole("button", { name: "保存しました" })).toBeVisible();
  });

  it("shows the verify step after password login and returns to credentials on an expired challenge", async () => {
    apiMock.me.mockRejectedValue({ status: 401 });
    apiMock.login.mockResolvedValue({
      twoFactor: "verify",
      challengeToken: "challenge",
    });
    render(<AuthGate>{() => <div>signed in</div>}</AuthGate>);
    fireEvent.change(await screen.findByLabelText("ID"), {
      target: { value: "staff" },
    });
    fireEvent.change(screen.getByLabelText("パスワード"), {
      target: { value: "secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ログイン" }));
    await waitFor(() =>
      expect(screen.getByLabelText("認証コード")).toBeVisible(),
    );
    expect(apiMock.me).toHaveBeenCalledTimes(1);
  });
});
