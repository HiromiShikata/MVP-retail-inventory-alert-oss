const yayoiPurchaseColumns = Array.from({ length: 52 }, () => "");
yayoiPurchaseColumns[3] = "20261219";
yayoiPurchaseColumns[4] = "VOUCHER-002";
yayoiPurchaseColumns[13] = "1";
yayoiPurchaseColumns[15] = "4900000000001";
yayoiPurchaseColumns[17] = "テスト商品";
yayoiPurchaseColumns[22] = "STORE-A";
yayoiPurchaseColumns[23] = "5";
yayoiPurchaseColumns[24] = "400";
yayoiPurchaseColumns[39] = "テスト取引先";

export const yayoiPurchaseCsv = yayoiPurchaseColumns.join(",");
