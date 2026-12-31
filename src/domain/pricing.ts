type PricingInput = {
  department: "trading-card" | "game" | "hobby" | "book" | "magazine" | "cd" | "stationery" | "goods";
  condition: "new" | "used";
  sellerIsSampleWholesaleA: boolean;
};

export const canChangePrice = (input: PricingInput): boolean =>
  input.sellerIsSampleWholesaleA &&
  ((input.department === "trading-card" || input.department === "game") && input.condition === "used" ||
    input.department === "hobby");
