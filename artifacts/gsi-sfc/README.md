# artifacts/gsi-sfc/ の構成

GSIベクトルタイル提供実験（experimental_bvmap）から生成したSFCゲーム用マップの作業場。
Keio PDFは使用していない（形状抽出・トレースなし）。

## 原本（変更禁止・git管理外）

- `raw/*.pbf` … 公式エンドポイント `https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/{z}/{x}/{y}.pbf` から取得した原本（z16、54タイル）。
  取得スクリプト： `node scripts/gsi-tiled/fetch-sfc-tiles.mjs`
- `work/*.geojson` … ogr2ogrで結合・再投影（EPSG:6677）した中間成果。再生成可能。

## 成果物（コミット対象）

- `manifest.json` … 取得元・タイル一覧・処理記録
- `public/maps/sfc_gsi_tiled.json` … ゲーム用Tiled JSON（実行時fetch・オンデマンド。legacyバンドル外）
- `diff-report.json` … 既存グリッドとの構造比較・品質チェック結果

## 利用条件

- 本ディレクトリのデータは国土地理院コンテンツ利用規約に従い、出典明示して利用する。
- 出典文言（加工あり）：「国土地理院ベクトルタイル提供実験を加工して作成」
- 基本測量成果ではないため、測量法29条・30条の承認申請は不要（公式の位置づけによる）。
- ゲームへの組込（Scene配線）は、受け入れテスト完了まで行わない。既定はlegacyのまま。

## レイヤ設計の根拠

- tilelayerはGID単層（ground=1/road=2/water=3/building=4）で保持する。タイルID自体が種別であり（Tiledの流儀）、描画順序は ground→水→道路→建物で1パス描画する。分離レイヤと視覚的に等価で、容量と一貫性（collision一致）に優れる。
- collisionはグリッド行ランから生成し、tilelayerと完全一致させる（テストで保証）。地物のbbox方式は使わない（L字欠けの過剰ブロック・隣接タイル重複を避けるため）。
- spawn_questはスポーン点のみ（クエスト拡張用に予約）。labelsは枠内のみ収録。
