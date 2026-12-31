import { useStoreProductStock } from "./adapter/repository/useStoreProductStock";
import StoreProductPresentation from "./adapter/presentation";
export default function StoreProduct({
  storeId,
  productId,
}: {
  storeId: string;
  productId: string;
}) {
  const state = useStoreProductStock(storeId, productId);
  return (
    <StoreProductPresentation
      {...state}
      storeId={storeId}
      productId={productId}
    />
  );
}
