# SFCキャンパス4点修正 設計書（パイプライン方式・リアル地形）

日付: 2026-12-13
方式: B（パイプライン修正）＋ 白空白は衛星写真通りリアルな田畑・森で再現
対象: `scripts/build-campus-grid.mjs` 系 → `src/lib/sfcCampusGrid.ts` 再生成 ＋ 描画クランプ最小限

## 意図と背景（why）

スマホRPG全体マップで4点の破綻が出ている。赤丸指摘の通り、建物が道路に載る・屋根と壁が重なる・建物が欠ける・ラベル誤り・白い空白が残る。衛星写真（受領5,6枚目）と `artifacts/sfc-campus-source` の3資料（`52ee5c...pdf`＝ベクター正本、`682a1d...pdf`、`S__39493634.jpg`＝公式案内図。`sfcguide2026.pdf`は除外）を根拠に、使い捨てパッチではなく生成パイプラインを直して再発を防ぐ。ユーザーはB選択＋白空白はリアル再現を指示した。

現状把握:
- 地形・建物は `scripts/campus-plan/campus-plan.mjs`（`BUILDING_POLYGONS`＋PDFベクター）→ `neighborhood.mjs`（陸地・病院・寮）→ `passages.mjs`（道路刈り）→ `build-campus-grid.mjs validate()` → `src/lib/sfcCampusGrid.ts`（300x210）。
- 描画は `src/lib/sfcCampusArt.ts`、`sfcCampusLayout.ts`、`sfcCampusGridQuery.ts`、`sfcCampusMap.ts`。
- 公式案内図JPGで確認: 北東に大学グラウンド＋多目的グラウンド2面、中央に池・M/Θ/A、東南にH/β、南にテニス・セミナー、北方にΔ/τ/Ψ/Φ/Γ、南東丘に看護・病院・寮。衛星では東は森＋幹線道路、南西〜南は田畑・林、北は森に囲まれる。

## ゴール

- G1 中等部・高等部（C）が道路に載らない。南縁と道路の間に最低1マス緩衝。単一連結を保ち屋根/壁が正常に描かれる。
- G2 多目的グラウンドのラベル・地形参照を消す。Hヴィレッジ（H）/βヴィレッジ（B）周辺の白抜け（rows106-114 cols154-164付近の `' '`）を陸地化し、両建物を欠けなし矩形寄り完全形にする。屋根/壁重なりなし。
- G3 湘南慶育病院（1）を斜帯7点→矩形寄り完全形にする（100マス以上・1成分維持）。`看護医療学部島` 表記を `看護医療学部` に改名（エリアラベル・島道路参照含む）。
- G4 白空白（北縁・東帯 cols240-300・南西 rows140-210・南東）を自然化。衛星通り: 外周は `#` 森帯＋`.` 草地、田畑は `:` パッチ＋細道、既存キャンパス陸地と馴染む。外周1マス空白は維持。
- G5 再生成が `validate()` 全通過＋`npm run build`＋既存vitest全通過。運用（対象のみcommit・main push・Subagent駆動）を守る。

## 非ゴール

- `sfcguide2026.pdf` の参照・転記（ユーザ除外指示）。
- GSI/Tiled、`SFCマップ/sfcマップ` Godot、`public/` 画像の直接編集、3D配置・Blender作業。
- 新文字種の追加（田畑専用タイル等は作らない。`:`,`.`,`#`,`=`の組合せで表現）。
- ホットスポット文言・クエスト・移動速度等のゲームバランス変更。

## アンチゴール（動いても失敗）

- 道路が2成分以上に分裂、入口到達不能、建物が池・私道・テニス保護域を上書き。
- 小片建物が残り屋根が壁を突き抜けるギザギザ表示のまま。
- `多目的グラウンド` 文字がどこかに残る、`看護医療学部島` が残る。
- 白を単色`.`で埋めただけの不自然な平原、境界ギザギザ・外周空白破り。
- 再生成物を手で直してパイプラインと乖離させる。

## 制約

- `COLS=300 ROWS=210 CELL=8`、外周1マス空白、許可文字のみ、27種建物文字維持。
- `validate()`: 道路1連結、病院1成分100マス以上、寮110マス厳密、私道231-233/166-191道路維持、テニス緩衝、中高グラウンド等のbbox・セル数±25%、全入口到達可能、池・ spawn・並木・鴨池位置。
- `build-campus-grid.mjs` の検証を緩めない。緩和が必要なら設計差し戻し。
- 描画は `sfcCampusArt.ts` 最小クランプのみ。デザイン変更（色・フォント）はしない。
- `AGENTS.md`: 対象ファイルのみ `git add`、`npm run build`確認後 `main` push（許可不要）。`artifacts/index.json` 等の無関係更新なし。
- テスト: `sfcCampusGrid.test` `sfcCampusGridQuery.test` `sfcCampusLayout.test` `sfcCampusArt.test` `sfcCampusMap.test` 等を更新・通過させる。

## アプローチ検討

### A. グリッド直修正（速いが捨てる）
`src/lib/sfcCampusGrid.ts` の該当マスだけ手編集＋artクランプ。すぐ直る。ただし次回再生成で消える、検証外、衛星根拠が残らない。却下。

### B. パイプライン修正（採用・ユーザ選択）
`campus-plan.mjs` の `BUILDING_POLYGONS` 矩形化・`neighborhood.mjs` 陸地拡張・`AREA_KINDS/ANCHORS` 削除改名→再生成。検証付で再発防止、資料根拠が残る。工数大だが正統。採用。

### C. ハイブリッド（B＋art）
Bに加え屋根クランプ等を入れる。実質Bの完成形。小片が残る限りart対策は必須なので、B実行時はC相当になる。今回のBはこの意味でCを含む。

選定理由: ユーザがB指名。白空白リアル化は手編集では面積が大きく破綻するため、land拡張ポリゴンとしてコード化する必要がある。

## 設計（builderへの指示の骨子）

### T1 中等部・高等部はみ出し＋屋根壁重なり
- 原因: `paintBuildingsFromPolygons` が `=` 上にも描画可（`cur !== '.' && ':' && '='` を素通り）＋ `widenRoads` で南道路が建物際に張り出す＋Cポリゴン南端（box row12 h42→rows12-53）が道路rows56-61に近すぎる＋櫛形細廊で分裂→小片で `roofH=max(30,h*0.62)` が `h` を超え `wallH` 負。
- 変更:
  - `campus-plan.mjs paintBuildingsFromPolygons`: 描画許可を `.` `:` のみにし `=` を除外（道路保存）。テスト `paints over pavement...` の舗装上書き期待を更新（U/alphaの舗装期待を芝前提に）。
  - `BUILDING_POLYGONS.junior-high`: box `h42→39`・南端点群 `y=1.0,0.9524...` を `0.93` 以下に圧縮しrows50-53を空ける。北・西は現状維持。廊幅が1マスになる箇所は2マス以上に太らせる（分裂防止）。
  - `widenRoads`: 据え置き（nearBuilding除外が効く）。再生成後に南縁-道路間が1マス以上 `.`/`=` であることを目視ダンプで確認。
- 受入: Cが単一成分（または主成分のみ描画）、南に道路重なりなし、`buildingById('junior-high')` bboxが期待内、描画で屋根>壁の反転なし。

### T2 多目的グラウンド削除＋H/β完全化
- 原因: `AREA_KINDS.多目的グラウンド='.'`＋`ANCHORS` があるためラベルだけ存在し地形は単なる草。H/B間 rows106-114 はPDF緑外で `' '` のまま。H/Bポリゴンは切れ込みが深く分裂し小片屋根事故。
- 変更:
  - `campus-plan.mjs`: `ANCHORS.多目的グラウンド` と `AREA_KINDS.多目的グラウンド` を削除。`CAMPUS_AREA_CELLS` から消えることを `build-campus-grid` 出力で確認。`sfcCampusGrid.test` 等の参照があれば更新。
  - 跡地（cols210-240 rows20-50）は東森林帯として `#` 外縁＋`.`＋植樹に任せる（T5で一括）。
  - `BUILDING_POLYGONS.h-village/beta`: 切れ込みを浅くし外接矩形の充填率を上げる。H box161,85,31,19・beta box161,100,26,30は維持しpointsの `0.19-0.54` 段差を `0.05` 刻み以下に緩和。両者間の道路1列は確保（BH接触許容は維持）。
  - 白抜け `cols154-164 rows106-114` を `neighborhood.mjs` の小埋立ポリゴンで `.` 化（T5に含めても可だが欠け修正として必須）。
- 受入: マップに文字なし、H/Bが欠けなし矩形寄り、`BH` 以外の異字接触なし、入口到達可能。

### T3 病院完全化＋改名
- 原因: `HOSPITAL_POLYGON` 7点斜帯（box220,150,19,15）が薄く欠ける＋ `hospital` の描画小片で屋根事故。名称 `看護医療学部島` は島地形の名残。
- 変更:
  - `neighborhood.mjs HOSPITAL_POLYGON/HOSPITAL_BOX`: 衛星の病院棟（南東の塊）に合わせ矩形寄りに。例 `box{col219,row149,w21,h16}`・pointsをL字浅め8-10点で充填率0.7以上に。`HOSPITAL_CLEARING` は維持。`paintPolygon` 条件（建物優先）は維持。
  - `campus-plan.mjs ANCHORS/AREA_KINDS`、`sfcCampusMap.ts ISLAND_ROAD`、`sfcCampusGrid.ts` 出力を `看護医療学部` に改名。`sfcCampusGrid.ts` の `CAMPUS_AREA_CELLS` キー、`sfcCampusMap.ts` コメント・キー、`sfcCampusFacilities` 等の表示名に波及があれば更新。旧名の残存grepゼロ。
- 受入: 病院150マス前後・1成分・矩形欠けなし、ラベル `看護医療学部` のみ。

### T4 白空白のリアル地面化（衛星通り）
- 範囲: 北縁rows8-18・東帯cols235-299 rows15-170・南西rows135-209 cols0-210・南東rows185-195。外周1マスは触らない。
- 変更（`neighborhood.mjs` に追加）:
  - `EAST_FOREST_BELT`: 大学グラウンド東〜病院北を `#` 帯＋`.` 混じりで森化。幹線（衛星の南北道路）は描かない（道路1連結を壊すため）。森の縁に植樹が乗るよう `.` を残す。
  - `SOUTH_FIELDS`: 南西〜南に `:` 田畑パッチ（例 20x12を3-4枚、間に1マス `.` 畦）を配置。既存テニス・セミナー・寮・私道・北門道路を上書きしない（`'.'` のみに描く）。
  - `NORTH_RIM/WEST_RIM`: 北・西の `' '` を1-2列だけ `.`→`#` 混じりで縁取りし切り立たせない。`LAND_EXTENSION` と統合し `addedLand` ログに出す。
  - `placeTrees` は `.` のみなので `#` 化しすぎない（森は `#`＋周囲`.` に木が生える設計）。
- 受入: `' '` がキャンパス内周に残らない（外周除く）、道路1連結・全入口到達維持、衛星の「東は森・南は田畑・北は森縁」に対応。

### T5 屋根/壁クランプ（最小art修正）
- `sfcCampusArt.ts drawBuildingBody`: `roofH = Math.max(30, round(h*0.62))` → `roofH = Math.min(h-6, Math.max(12, round(h*0.55)))` ただし `h<18` は壁なし平屋根（壁・窓・庇を描かない）。`wallH = h-roofH` が6未満なら壁省略。これで小片が残っても重ならない。
- `footprintRects` 据え置き。`drawEntrance` は `doorBottom` が footprint南端を出ないことを維持。
- 受入: 全 `CAMPUS_LAYOUT.buildings` で `roofH<h`・`wallH>=0`、目視で重なりゼロ。

### 再生成・検証手順（builderは厳守）
1. `node scripts/build-campus-grid.mjs` で `src/lib/sfcCampusGrid.ts` 再生成。失敗したらポリゴンを戻して調整（検証を緩めない）。
2. `npm run build`＋`npx vitest run src/lib/sfcCampus* src/components/Sfc*` 全緑。
3. 白・建物の目視ダンプ（行スライス）を残す。
4. 対象のみ `git add`（生成物＋plan系＋art＋map＋test）。`artifacts/index.json` 等は触らない。

## 決めたこと・ builderに残すこと
- 決めた: B方式、衛星通りリアル（田畑は `:` パッチ、森は `#` 帯＋植樹）、`sfcguide2026.pdf` 除外、旧名・旧ラベルは残さない、外周1マスは空白のまま。
- builderに残す: 各ポリゴンの最終座標・田畑パッチの枚数配置・屋根係数（0.55/12/6等）の微調整・テスト期待bbox更新値。ただし検証を通す範囲で決めてよい。迷ったら衛星（森は東・田は南）を優先し、道路1連結を壊さない方を選ぶ。

## 検証観点
- `node scripts/build-campus-grid.mjs` 成功ログ（陸地追加・病院・寮・道路刈り・建物27件・比率）。
- 目視: 1枚目中高南縁・2枚目H/β・3枚目病院・4枚目白空白の4赤丸が解消。多目的文字なし・看護医療学部表記。
- `npm run build` 成功、`vitest` 関連全緑、残存grep（多目的・学部島）ゼロ。

## ビルダーチェック反映（2026-12-13追記・設計者の裁定）

1. 赤丸4枚・衛星5,6枚の所在: チャット受領画像でリポジトリ外。実装は本文の行列座標（G2 rows106-114 cols154-164・T4 cols235-299等）＋ `S__39493634.jpg` ＋再生成後の行ダンプで検証する。画像の取込・commitはしない。
2. 改名範囲: `ANCHORS`/`AREA_KINDS`/`CAMPUS_AREA_CELLS` キー＋ `sfcCampusMap.ts ISLAND_ROAD` 参照・コメントのみ。ホットスポット題名（看護医療学部校舎・イノベーション等）・クエスト文言は変更しない。残存grepゼロは `src/scripts` の現行コードを指し、過去設計docsの履歴は除外。
3. `=`除外はグローバル（設計者の裁定）: `paintBuildingsFromPolygons` の許可を `.`/ `:` のみに全建物で統一。舗装上書きテストのU/alpha期待は芝前提に更新する。`validate()` が壊れたらCのみ適用に縮小するフォールバック付き。
4. 検証・期待値の更新可否: ルール緩和は禁止だが、新ポリゴンに合わせた `GOOGLE_BUILDING_EXPECTATIONS` bbox・セル数・probe・ `sfcCampus*.test` 期待の更新は許可（緩和ではなく新仕様への追従）。道路1連結・外周空白・入口到達・私道・緩衝の判定式自体は変えない。
5. T4陸地の道路不分裂ルール: 新規は `=` を描かない（`.`/`:`/`#`のみ）。既存 `=` に接した `.`/ `:` は `widenRoads` で拡幅される想定内で許容し、孤立 `=` パッチを作らない。田畑の畦は1マス `.` とする。

