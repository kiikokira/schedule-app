# SFC キャンパス写真ギャラリー 画像マニフェスト

- 生成元: `artifacts/sfc-campus-source/`（読み取り専用・未変更）
- 生成先: `public/images/sfc-campus/`
- 形式: WebP / quality=82 / method=6 / RGB（`ImageOps.exif_transpose` 後に変換）
- リサイズ: 幅最大 640px と幅最大 1280px（アスペクト維持、元画像が小さい場合は拡大しない）
- 設計書: `docs/superpowers/specs/2026-12-30-sfc-campus-gallery-design.md`

| 表示順 | 元ファイル | タイトル | 640px出力 | 寸法 | 容量(bytes) | large出力 | 寸法 | 容量(bytes) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `48A84D1C-5574-4E96-BBB1-810CC3DFD155.jpg` | 鴨池と円形校舎 | `01-kamoike-circular-building-640.webp` | 640x335 | 29580 | `01-kamoike-circular-building-large.webp` | 1280x669 | 89776 |
| 2 | `FCE44E77-C3AA-47ED-AAF0-B900C8883883.jpg` | 新緑と鴨池、そして円形校舎 | `02-fresh-green-kamoike-circular-building-640.webp` | 640x360 | 39178 | `02-fresh-green-kamoike-circular-building-large.webp` | 1280x720 | 130988 |
| 3 | `0A9A3537-5A15-440D-84F2-FB230F816FDB.jpg` | 桜並木と青空のキャンパス | `03-sakura-slope-blue-sky-640.webp` | 640x480 | 118390 | `03-sakura-slope-blue-sky-large.webp` | 1147x860 | 337004 |
| 4 | `3259D58D-0958-4CD0-9FFF-326B4F07196D.jpg` | 青空と緑のキャンパスロード | `04-green-campus-road-640.webp` | 640x240 | 48876 | `04-green-campus-road-large.webp` | 1280x480 | 197300 |
| 5 | `88ED13EF-B88D-47BB-9B62-81AF76BF2103.jpg` | 緑豊かなキャンパス全景 | `05-campus-aerial-day-640.webp` | 640x360 | 87510 | `05-campus-aerial-day-large.webp` | 1280x720 | 270566 |
| 6 | `F8FF2296-68F4-441C-903E-60BB3220E931.jpg` | 秋の鴨池とキャンパス全景 | `06-autumn-kamoike-aerial-640.webp` | 640x360 | 40970 | `06-autumn-kamoike-aerial-large.webp` | 1280x720 | 123844 |
| 7 | `1AEB023B-CC96-4113-BB23-DCF9316D0EBE.jpg` | 夕景に染まる秋のキャンパス | `07-autumn-sunset-aerial-640.webp` | 640x360 | 30488 | `07-autumn-sunset-aerial-large.webp` | 1280x720 | 91726 |
| 8 | `261D014E-9A64-4F27-82B1-6913F48D8EDC.jpg` | 紅葉の中を走るシャトルバス | `08-autumn-shuttle-bus-640.webp` | 640x427 | 105066 | `08-autumn-shuttle-bus-large.webp` | 724x483 | 133098 |
| 9 | `422E0AE1-D7FE-44A3-99FB-541D24414981.jpg` | 茜色の空に染まるキャンパス | `09-madder-sky-campus-640.webp` | 640x480 | 33716 | `09-madder-sky-campus-large.webp` | 1147x860 | 88994 |
| 10 | `3C86409A-B736-4B69-B591-BAB95392D98D.jpg` | 夕闇に浮かぶ灯りのキャンパス | `10-campus-lights-dusk-640.webp` | 640x427 | 28422 | `10-campus-lights-dusk-large.webp` | 1280x854 | 85554 |
| 11 | `7544ECB2-0196-49F9-9050-38717689B2E3.jpg` | 夜空に輝く花火とキャンパス | `11-fireworks-night-sky-640.webp` | 640x427 | 44142 | `11-fireworks-night-sky-large.webp` | 1280x853 | 142338 |
| 12 | `D507CABE-661D-43E9-BB3E-AC3DD02117B7.jpg` | 雪化粧の鴨池と円形校舎 | `12-snow-kamoike-circular-building-640.webp` | 640x480 | 46012 | `12-snow-kamoike-circular-building-large.webp` | 640x480 | 46012 |

- 出力ファイル数: 24
- 合計容量: 2389550 bytes（約 2.28 MiB）

## 備考

- `48A84D1C-...jpg` は拡張子が `.jpg` だが実体は WebP（1320×690）。Pillow で読み込んで変換した。
- 元画像が 640px 以下の `12-snow-kamoike-circular-building`（640×480）は、640px 版・large 版とも元寸法のまま（拡大なし）。srcSet は 640w の1エントリのみ。
- 元画像が 1280px 未満の `03-sakura-slope-blue-sky`（1147×860）、`08-autumn-shuttle-bus`（724×483）、`09-madder-sky-campus`（1147×860）は large 版も元幅のまま（拡大なし）。
- `04-green-campus-road` は 1440×540 のパノラマを 1280×480 に縮小した。
