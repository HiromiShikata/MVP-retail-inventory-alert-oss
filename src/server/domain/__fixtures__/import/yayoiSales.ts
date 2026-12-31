const yayoiSalesColumns = Array.from({ length: 58 }, () => "");
yayoiSalesColumns[3] = "20261220";
yayoiSalesColumns[4] = "VOUCHER-001";
yayoiSalesColumns[13] = "1";
yayoiSalesColumns[15] = "4900000000001";
yayoiSalesColumns[17] = "テスト商品";
yayoiSalesColumns[22] = "STORE-A";
yayoiSalesColumns[23] = "3";
yayoiSalesColumns[24] = "500";
yayoiSalesColumns[39] = "テスト取引先";

export const yayoiSalesCsv = yayoiSalesColumns.join(",");
