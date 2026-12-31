import type { Product } from "../../domain/entities";
export const isReturnable = (tradeTerm: Product["tradeTerm"], returnDeadline: string | null | undefined, asOfDate: string): boolean => tradeTerm === "新刊委託" && !!returnDeadline && returnDeadline >= asOfDate;
