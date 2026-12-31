# 日本の公的統計による月次販売額取込

## 目的

e-Stat の家計調査と経済産業省の商業動態統計から、月次の販売額を商品別に取り込む。

## 統計とファイル

- 家計調査（二人以上の世帯）：statInfId `000040270649`、`000040270650`、`000040270651`。CSV は `https://www.e-stat.go.jp/stat-search/file-download?statInfId={id}&fileKind=1`。
- 商業動態統計 商品別販売額：statInfId `000031387998`、`000031387997`、`000031387996`。XLSX は `https://www.e-stat.go.jp/stat-search/file-download?statInfId={id}&fileKind=0`。

家計調査では fileKind=0 が 404 になるため fileKind=1 を使う。e-Stat の利用規約は商用利用を許可している。

## 取込規則

家計調査は大分類 4 家具・家事用品、5 被服及び履物、6 保健医療、9 教養娯楽、10 その他の消費支出を対象にし、サービス項目と食料を除く。コードは符号、なければ中間計を使う。最下位の品目だけを商品にし、結合後に60か月以上連続する系列だけを取り込む。単位は1世帯1か月当たりの円。

商業動態統計は商品行だけを対象にし、合計、総数、食料品、飲食料品などを除く。`***`、`X`、`-`、空欄は欠測として扱う。単位は百万円である。

商業動態統計の商品名は、英語の販売額見出しの直上にある日本語見出しを表示名にする。英語見出しは商品コードと ID の導出に使う。「その他」は店舗種別を付けて表示する（例: `その他（ホームセンター）`）。家電大型専門店の月次表では、「その他」が 2 列ある。全体の「その他」（列 Q）は住宅設備家電（列 R）と、住宅設備家電を除いた「その他」（列 S）の合計で、列 Q は `その他（家電大型専門店）`、列 S は住宅設備家電の直後の「その他」として `その他（家電大型専門店・住宅設備家電を除く）` とする。列 Q = 列 R + 列 S は販売額の合計で確かめた。

商品 ID は `T-SAMPLE-SHOP-{HH|HI|DR|EL}-{sourceCode}`、商品コードは sourceCode とする。家計調査の商品部門は大分類名、商業動態統計の商品部門は店舗種別名を使う。

商品 ID が重複する場合、家計調査は商品名、商業動態統計は英語の sourceCode を suffix にして既存 ID を維持する。商品名だけを既存商品の ID に反映する場合は `--name-only` を指定すると UPDATE 文だけを標準出力し、データベースへ接続しない。

テナントは `T-SAMPLE-SHOP`（サンプル商店）、店舗は `S-T-SAMPLE-SHOP-ZENKOKU`（全国、コード `ZENKOKU`）、店舗組織単位は `OU-T-SAMPLE-SHOP-ZENKOKU` である。

## コマンド

`--source-dir` に6ファイルを置く。引数なしは dry-run で、件数と商品名を表示し、データベースへ書き込まない。

```sh
node scripts/load-japanese-public-statistics.ts --source-dir ./statistics
node scripts/load-japanese-public-statistics.ts --source-dir ./statistics --local
node scripts/load-japanese-public-statistics.ts --source-dir ./statistics --remote
```

`--local` と `--remote` は明示的な実行指定である。`--remote` は本番相当のデータベースを変更するため、必要な承認を得てから使う。
