import { ForbiddenError } from "../domain/errors";
import type { Deps } from "./ports";

export const importStoreRejectionReason = async (
  deps: Pick<Deps, "stores">,
  storeId: string,
): Promise<"店舗が未登録です" | "担当範囲外です"> => {
  try {
    return (await deps.stores.get(storeId)) ? "担当範囲外です" : "店舗が未登録です";
  } catch (error) {
    if (error instanceof ForbiddenError) return "担当範囲外です";
    throw error;
  }
};
