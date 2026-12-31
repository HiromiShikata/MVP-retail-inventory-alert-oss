import type { Product } from "../domain/entities";

export function selectProduct(products: readonly Product[], selectedProductId: string | null): Product | undefined;
export function selectProduct<ProductWithId extends { id: string }>(products: readonly ProductWithId[], selectedProductId: string | null): ProductWithId | undefined;
export function selectProduct<ProductWithId extends { id: string }>(products: readonly ProductWithId[], selectedProductId: string | null): ProductWithId | undefined {
  return products.find(product => product.id === selectedProductId) ?? products[0];
}

export const productIdFromHash = (hash: string): string | null =>
  new URLSearchParams(hash.split("?")[1] ?? "").get("product");

export const hashWithProductId = (hash: string, productId: string): string => {
  const [path, query = ""] = hash.split("?");
  const params = new URLSearchParams(query);
  params.set("product", productId);
  return `${path}?${params}`;
};
