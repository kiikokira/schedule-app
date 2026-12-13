# SFCワールド風2.5D・歩ける別マップ 設計書（方式A・現行温存・2PDF完全模写）

日付: 2026-12-13
方式: A（ワールド風2.5D。真上2Dマップは作らない。現行2系統は無改変のまま3つ目を新規追加）
対象: 新規 `pdf-world` 屋外Scene一式＋切替UI。既存 `campus`（legacy）・`gsi-campus` には触らない

## 意図と背景（why）

志望校（SFC）へのやる気を上げ、受験勉強をはかどらせるため。
ユーザーは提示した2つのPDFを組み合わせた完全模写を、今のマップとは切り離した別マップとして新規作成することを指示した。
対象の2PDFはチャット添付の (1) 水彩全体図（SHONAN FUJISAWA・1-26凡例・弓道場・アクセス図あり）と (2) 詳細構内案内図（等角イラスト・施設の濃い説明パネル・AED・鴨池・テニス・駐輪場・門・バス停あり）である。
「あらゆるところを本当にまんま真似して」が要件であり、配置・形・色・名称・小物まで再描画で再現する。

現状把握:
- `src/components/SfcCampusRpg.tsx` は `?sfcmap=legacy` 時のみlegacy表示、既定は `SfcGsiRpg.tsx`（GSI実地形）に遅延切替する。
- 共通基盤は `src/lib/sfcScene.ts` の `Scene` 抽象（`mapW/mapH/drawBase/drawLabels/walk/interactables/labels/areaAt/cameraBounds`）＋ `SfcCampusCanvas` ＋ `SfcCampusFullMap`。
- `src/lib/sfcGsiScene.ts` が第三者Sceneの前例である（`SCENES` 登録なし・遅延fetch・`GSI_SCENE_ID='gsi-campus'`・独自セーブキー・`cameraBounds` で集中域制限）。
- `docs/superpowers/specs/2026-12-13-sfc-campus-pdf-mimic-design.md` 等の既存設計は現行グリッドの上書きであり、本件とは別物である。本件では既存を変更しない。

## ゴール

- G1 既存2マップを無改変のまま、3つ目の歩ける屋外マップ `pdf-campus` を追加する。切替は `?sfcmap=pdf` とHUD内ボタンで行い、既定表示（GSI）は変えない。
- G2 2PDF組み合わせの配置・色・池・道路・グラウンド2面・テニスコート・駐輪場・門・バス停・警備室・像・寮・看護・SFC-IV・弓道場・施設名（日英）をワールド風2.5Dで再現する。全体の相対配置は水彩全体図を正本、中央棟の正確な footprint・施設内訳・AED位置は詳細構内案内図を正本とし、矛盾時は詳細図を優先する。バリアフリー詳細平面は形状の補助に使う。
- G3 歩行・E調べ・クエスト（`sfcCampusQuests`）・全体マップ・セーブ復元が現行GSIと同等に動く。スマホ片手操作（左下D-pad・右下E・44px以上ボタン）を維持する。
- G4 `npm run build` 成功＋新規vitest全緑。運用（対象ファイルのみ `git add`・`main` push・Subagent駆動）を守る。

## 非ゴール

- 真上2Dマップの新規作成（本件はワールド風2.5Dのみ）・PDF画像のそのまま貼り付け（解像度・再利用のため再描画する）。
- 既存 `campus` / `gsi-campus`・屋内 `mu-*`・`sfcCampusGrid.ts`・`public/maps/sfc_gsi_tiled.json` の変更。
- `SFCマップ/sfcマップ` Godot・Blender・3D配置作業。
- ホットスポット文言の作り込み・新クエスト種の追加（位置追従のみ）。

## アンチゴール（動いても失敗）

- 既存マップの見た目・歩行・セーブが変わる。
- PDF画像をコピーして貼っただけの表示（拡大で破綻・帰属不明）。
- 道路が分断し入口に到達できない・外周から場外に出られる。
- legacyバンドルに新マップを含めて初回表示を重くする。

## 制約

- `Scene` 互換（`SfcCampusCanvas`・`SfcCampusFullMap` を無改変で再利用）。
- 新規ファイルのみ。既存ファイルの編集は切替UIの最小配線（`SfcCampusRpg` の分岐＋HUDボタン）に限る。
- セーブキーは legacy・GSI と分離する（例 `sfc-pdf-save`）。`SAVE_THROTTLE_MS=2000`＋`pagehide` flushを踏襲する。
- 遅延読み込み（`React.lazy`）でlegacyバンドルを増やさない（GSI前例に倣う）。
- 著作：PDFのレイアウト・名称を参照して再描画する。画像ピクセルの複製はしない。
- `AGENTS.md`：対象のみ `git add`、`npm run build` 確認後 `main` push。実装は Subagent-driven（fresh implementer＋task review＋最終全体レビュー）。

## アプローチ検討

### A. 眺める案内図（不採用）
SVG再描画＋タップ説明のみ。PDF1に最も近いが歩けず、やる気 loop（勉強→EXP→探索）に直結しない。

### B. 歩けるRPGマップ（採用・ユーザー選択→Aに発展）
`Scene` を新造し2PDFの配置・色をワールド風2.5Dで再現。正確な形は詳細図・水彩・バリアフリー平面から取る。E調査・クエスト連動あり。既存改修最小でやる気目的に合う。ユーザーが「2DではなくPDFのようなワールド」を指示したため、真上2Dではなく2.5D描画に発展させて採用。

### C. ハイブリッド（不採用）
Bの上にイラスト層を重ねる。眺めと歩行の両立だが工数2倍・スマホで重くなりやすい。

## 設計（builderへの指示の骨子）

### M1 新Scene `pdf-campus`
- 新規 `src/lib/sfcPdfMapScene.ts`：`PDF_SCENE_ID='pdf-campus'`、`title='SFC案内図マップ'`、GSI前例と同様に `SCENES` 登録なし・`loadPdfMapScene()` で遅延取得。
- データ形式は `sfcTiledMap.ts` の `parseTiledScene` 互換JSON（`public/maps/sfc_pdf_tiled.json`）またはTS直書きのいずれかに統一する。どちらにするかはplan時に決める。既存パーサを壊さない。
- `spawn` は「慶応大学」バスロータリー／北門付近の歩行可能点。`cameraBounds` はキャンパス集中域に設定する。
- `interactables` は施設アンカーからのみ生成する（GSIの `toFacilityInteractables` 前例）。`labels` はキャンパスのみ出し周辺は出さない。

### M2 描画 `sfcPdfMapArt.ts`（ワールド風2.5D・2D真上は作らない）
- 新規 `drawPdfMapBase/drawPdfMapLabels/pdfMapAreaAt`。2PDF共通パレット（水彩の薄緑地・ベージュのグラウンド・青い鴨池・白灰の道路、詳細図の建物グレー／看護・SFC-IV茶系・H/βグレー屋根）を再描画する。建物は屋根＋側面＋影の2.5D表現、木は三角松の並木、池は鴨・池テラス付きでPDFの雰囲気を再現する。完全な3D回転はしない。
- 歩行判定は足元 footprint の矩形のまま（見た目の側面分は判定に含めない）。建物は水彩1-26凡例＋詳細図の26施設を完全再現する（α・Ω・Μ・κ・ε・ι・ο・λ・Θ・Δ・τ・Ψ・Φ・Γ・Σ・学生ラウンジ・看護・セミナー・ν・Ζ・β1-4/ドーム/工場/パビリオン/スタジオ・中高・弓道場・H5ハウス・寮・SFC-IV・福沢諭吉像・駐輪場・テニスコート・バス停・門・警備室・バスロータリー）。ID体系は現行を踏襲し増減しない。門・バス停・駐輪場・像・AEDは地形＋ラベルの装飾に留め、E調査の interactable は建物＋主要エリアのみとする。施設の長い説明文パネルはマップ上に重ねず、E後の説明カードに移す。

### M3 切替UI
- `?sfcmap=pdf` で直接表示、HUDに「案内図／GSI／以前の地図」の3択またはトグルを追加する。既定はGSIのまま。`SfcCampusRpg` の分岐以外は既存に触らない。
- `SfcCampusFullMap` は `scene` をそのまま渡すだけで対応する（施設チップのジャンプあり・周辺トグルはGSI同様）。

### M4 セーブ・クエスト・テスト
- セーブは新キー（GSIの `sfcGsiSave` を複製した `sfcPdfMapSave`）。legacy/GSIキーに書かない。
- クエスト表示は `sfcCampusQuests` をそのまま使う（文言変更なし）。
- 新規テスト：scene構築（mapW/H・spawn歩行可能・道路1連結・全interactable到達可能）、labels/interactablesの重複なし、fetch失敗時のフォールバック。既存テストの期待値は変えない。

### 再生成・検証手順（builderは厳守）
1. 新規ファイルのみ追加し、`npx vitest run src/lib/sfcPdf* src/components/Sfc*` 全緑。
2. `npm run build` 成功。
3. 全体マップの縮小レンダーでPDF1との一致を目視し、画像名を記録する。
4. 対象のみ `git add`。

## 決めたこと・builderに残すこと

- 決めた: B方式、現行温存・別マップ新規、2PDF組み合わせ完全模写（水彩＝全体配置の正本・詳細図＝中央棟形状と施設内訳の正本）、画像貼付けなし再描画、真上2D（立体影なし）、27ID固定、既定GSI維持、遅延読み込み・別セーブキー。
- builderに残す: JSONかTS直書きか、パレットhex最終値、spawn・cameraBounds最終値、セーブキー文字列、切替ボタンの exact 文言・配置、日英併記の要否、池・木・像など装飾の範囲。検証を通す範囲で決めてよい。迷ったら歩行可能性と既存無改変を優先する。

## 検証観点

- 既存2マップの表示・歩行・セーブが変わらないこと（既存テスト全緑）。
- 新マップがPDF1の配置・名称通りであること（目視＋ラベル存在テスト）。
- `npm run build` 成功、対象のみコミット。

## ビルダーチェック反映（2026-12-13追記・設計者の裁定）

1. 資料の所在: 3PDFはチャット添付（リポジトリ外）。リポジトリ内の `artifacts/sfc-campus-source/` とは別物として扱う。抽出ツールは作らず、PDF1イラスト＋他2PDF詳細平面＋水彩全体図の目視トレースで転記する。`public/maps/sfc_pdf_tiled.json` を作る場合も手書き生成とし、パーサは既存 `parseTiledScene` を再利用する。
2. クエストの所在: `sfcCampusQuests.ts` は表示状態（slots/slotsDone）のみで座標を持たない。座標は `Scene.interactables` が持つ。学習進捗（slots）は `RankingScreen` 由来のグローバルのまま使い回す。`visitedIds` のみ新セーブキー（例 `sfc-pdf-save-v1`）で分離する。到達性テストは新Sceneの `walk` に対して行う。
3. 27IDの正本: legacyの正本は `src/lib/sfcCampusGrid.ts` の `CAMPUS_BUILDING_CHARS`（現行26件・テストで26固定）。新マップは同ID体系を踏襲した独自表 `PDF_BUILDING_IDS` を新ファイル内に持つ（増減なし）。門・バス停・駐輪場・像は interactable 化せず地形＋ラベルの装飾に留める。interactable は建物＋鴨池＋グラウンド等の主要エリアのみとする。
4. 歩行規則: 道路・広場・グラウンド・中庭は歩行可能、建物矩形・鴨池（水）・外周1マスはブロック、樹木は円ブロック（現行 `treeTrunkCircles` 相当は省略可）。道路1連結・全interactable到達可能をBFSテストで担保する。PDF1が測量図でないため見た目優先でずらしてよいが、検証を緩めない。
5. 取得失敗時UX: 明示エラー＋リトライ表示とし、GSIへ戻るボタンを併置する（無言フォールバックはしない）。テストはエラー文言＋リトライ＋GSI復帰を assert する。
