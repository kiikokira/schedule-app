# 慶應SFC年間学習スケジュール 設計書（2026-12-31）

## 1. 意図と目的

2027年8月7日のSFC過去問演習開始に向け、準備用参考書13冊（メイン10・並行3）を1冊ずつ直列で完走できるよう、毎朝ホームを開くだけで「今日どの参考書を何ページ／何題進めるか」が分かる状態を作る。進捗記録に応じて目標を即時再計算し、LEAP・既存の学習記録・時間割・スケジュール・バックアップを壊さない。

## 2. ゴール・非ゴール

- ゴール
  - ホーム画面上部に「今日の学習目標」（メイン・並行・LEAP、過去問期は曜日別の英語／小論文）を表示。
  - ホームから開く新しい「年間計画」画面で、3フェーズ・参考書期間・並行参考書・予備日・過去問開始日・期限超過リスクを一覧／カレンダー表示。
  - 学習日（月〜土、時間割に通常学習の空き時間がある日）から残日数を計算し、残ページ／未完了問題数を割り付ける。
  - 元の登録期限（`book.deadline`）と計画日（`plannedStartDate` / `plannedEndDate`）を区別し、警告を出す。
  - 計画外2冊はDBから消さず、計画エンジンの対象外とする。
- 非ゴール
  - 既存 `dayplan.ts` / TodayPlanScreen の時間枠自動割当の変更。
  - 既存 `src/data/schedule.ts`（旧 `SCHEDULE`）と localStorage 日程の書き換え。
  - 既存 BookDetailScreen の記録UI・LEAP計算の変更。
  - 新しい依存パッケージ、Dexieスキーマ変更、availability の変更。
  - 過去問の収録年度調査（リポジトリから確認不能。画面は曜日タスクと手動回数記録のみ）。

## 3. アプローチ

- **A（採用）独立した年間計画モジュール＋専用ビュー**：新規の静的定義＋純関数エンジンを追加し、既存DBは読み取りのみ（進捗記録の書き込みは既存テーブルへ）。ホーム上部にカード、新ルート「年間計画」を追加。既存の自動割当・通知・リーグ・罰に触れないため回帰リスク最小。
- B 既存 PlanScreen / TodayPlanScreen / dayplan を作り替える：回帰リスク大のため不採用。
- C A＋既存自動割当の連動：変更範囲最大のため今回は不採用。

ユーザー選択：A、年間計画は新規画面（ホームから遷移）。

## 4. データ設計

### 4.1 静的計画定義 `src/data/annualPlan.ts`

1冊ごとに以下を持つ（対象15冊＋計画外2冊のID）。

- `id`（計画ID＝catalogId と同一）、`title`、`subject`、`role`: `'main' | 'parallel' | 'past-exam'`
- `plannedStartDate`, `plannedEndDate`
- `totalPages`（仕様値。catalog と一致）
- `tracking`: `'pages' | 'units'`
- `totalUnits`, `unitLabel?`（1題／1英文／1例題／1回分など）
- `workItems`（カードに出す作業チェックリスト）
- `reviewPattern?`: `{ new: 2, review: 1 }`（The Rules 1〜4 の 18学習日＝12新規＋6復習）
- `legacyDeadline?`（未登録参考書を新規作成するときの期限。旧SCHEDULEの既定値。ただし登録済みの本は常にDBの `book.deadline` を正とする）

`workItems` / `unitLabel` / 単位の定義（実装はこの値を使う）:

| id | tracking | totalUnits | unitLabel | workItems |
|---|---|---|---|---|
| eibunpo-polaris-2 | pages | - | ページ | 問題演習／解説確認／間違えた文法事項の復習 |
| the-rules-1〜4 | units | 12 | 題 | 問題を解く／解答・解説を確認する／間違えた部分の構文を確認する／音声で音読・復習 |
| final-mondai-nankan | units | 10 | 回 | テストを解く／解説を読む／間違えた問題を確認する／再度解き直す |
| yatteokitai-500 | units | 20 | 題 | 問題演習／解説・英文理解／音読・復習 |
| porepore | units | 50 | 例題 | 例題演習／構文解説の確認／自分で構文を説明できるまで復習 |
| yatteokitai-700 | units | 15 | 題 | 問題演習／解説・英文理解／音読・復習 |
| hyper-training-3 | units | 12 | 編 | 問題演習／構文図解の確認／音読／復習 |
| sokudoku-eijukugo | units | 74 | 英文 | 英文読解／熟語確認／音声・音読 |
| eiken-jun1-tanjukugo | pages | - | ページ | 7ページ演習／既習範囲の復習 |
| lingua-metallica | pages | - | ページ | 7ページ演習／英文の内容・テーマ・背景知識の確認 |
| sfc-eigo-kakomon | units（総数未確認） | 未設定 | 回 | 曜日タスクに従う（下記 §4.3） |
| sfc-shoronbun | units（総数未確認） | 未設定 | 回 | 曜日タスクに従う（下記 §4.3） |

定義値（仕様 §4 の確定日程）:

| role | id | 開始 | 終了 | tracking | 量 |
|---|---|---|---|---|---|
| main | eibunpo-polaris-2 | 2026-12-30 | 2027-01-02 | pages | 320P |
| main | the-rules-1 | 2027-01-04 | 2027-01-23 | units | 12題（reviewPattern） |
| main | the-rules-2 | 2027-01-25 | 2027-02-13 | units | 12題（reviewPattern） |
| main | final-mondai-nankan | 2027-02-15 | 2027-03-06 | units | 10回（テスト＋復習） |
| main | the-rules-3 | 2027-03-08 | 2027-03-27 | units | 12題（reviewPattern） |
| main | yatteokitai-500 | 2027-03-29 | 2027-04-24 | units | 20題 |
| main | the-rules-4 | 2027-04-26 | 2027-05-15 | units | 12題（reviewPattern） |
| main | porepore | 2027-05-17 | 2027-06-12 | units | 50例題 |
| main | yatteokitai-700 | 2027-06-14 | 2027-07-03 | units | 15題 |
| main | hyper-training-3 | 2027-07-05 | 2027-07-24 | units | 12編 |
| parallel | sokudoku-eijukugo | 2027-01-04 | 2027-03-30 | units | 74英文 |
| parallel | eiken-jun1-tanjukugo | 2027-03-31 | 2027-06-02 | pages | 384P |
| parallel | lingua-metallica | 2027-06-03 | 2027-08-06 | pages | 392P |
| past-exam | sfc-eigo-kakomon | 2027-08-07 | 2028-02-05 | units（回数・総数未確認） | 過去問演習 |
| past-exam | sfc-shoronbun | 2027-08-07 | 2028-02-05 | units（回数・総数未確認） | 過去問演習 |

- 除外（計画外・削除しない）: `nyumon-kaishaku-70`, `final-enshu-polaris-2`。
- フェーズ:
  - 準備フェーズ 2026-12-30〜2027-08-06（うち 2027-07-25〜08-06 は最終確認・遅れ回収）
  - 過去問フェーズ 2027-08-07〜2028-02-05
  - 最終確認 2028-02-01〜02-05（過去問フェーズ末尾の特別期間）
- 過去問フェーズの曜日タスク（仕様 §6 の表をそのまま定数化）と時期別目標（8〜9月／10〜11月／12月〜1月／2/1〜2/5）。
- 登録期限の扱い:
  - 既存 `book.deadline` を `originalDeadline` として読む。コード既定値で上書きしない。
  - 英文法ポラリス2 のみ、ユーザー明示指示により実期限を `2027-01-02` とする。起動時に一度だけ（localStorage キー `schedule-app-annual-plan-polaris2-migrated-v1` で既実行を記録）、該当本（catalogId=`eibunpo-polaris-2`）がDBにあり `deadline !== '2027-01-02'` なら `deadline` を `2027-01-02` に更新する。フラグが立った後はユーザーが後から期限を編集しても上書きしない。起動時に本が未登録だった場合は、本機能のクイック記録で新規作成するときの期限を `2027-01-02` にする。また計画エンジン上のポラリス2の実期限（早期警告用）は常に `2027-01-02` とする。他項目・他参考書は触らない。

### 4.3 過去問フェーズの定数（仕様 §6）

曜日タスク（月〜日）:

| 曜日 | 内容 |
|---|---|
| 月 | SFC英語・過去問演習（sfc-eigo-kakomon） |
| 火 | 小論文・設問分析（sfc-shoronbun） |
| 水 | SFC英語・解説と復習（sfc-eigo-kakomon） |
| 木 | 小論文・答案構成（sfc-shoronbun） |
| 金 | SFC英語・時間制限付き演習（sfc-eigo-kakomon） |
| 土 | 小論文・答案作成と見直し（sfc-shoronbun） |
| 日 | 原則休養・予備日（カードなし） |

時期別目標:
- 2027-08-01〜09-30: 過去問の出題傾向を把握／現時点の弱点を分析／小論文の設問分析と答案構成に慣れる
- 2027-10-01〜11-30: 英語の時間制限付き演習を増やす／小論文の答案を実際に書く／間違いの原因を記録する
- 2027-12-01〜2028-01-31: 本番を意識した演習／苦手分野の重点復習／英語と小論文の時間配分を改善する
- 2028-02-01〜02-05: 新しい参考書には手を出さない／既習範囲と過去問の間違いを確認する／無理な詰め込みを行わない
- 過去問教材2冊の登録上の最終期限は両方 `2028-02-05`（catalog・旧SCHEDULEと同じ）。開始は `2027-08-07` より前に表示しない。
- 過去問の1回分の記録: ホームの過去問カードに「1回分を記録」ボタンを置き、`cycleRecords` に `{unitFrom:1, unitTo:1, round:1, date:today}` を1行追加する。完了回数はその参考書の `cycleRecords` 行数（既存BookDetail経由の記録も含む全行）で数える。年間計画画面は閲覧のみ。

### 4.2 DBの読み書き（スキーマ変更なし）

- 読む: `db.books`, `db.records`, `db.cycleRecords`, `db.availability`。
- ページ型: 既存 `records.pages`（`calcTotalDone` と同じ集計。`initialDonePages` を含む）。
- 問題・英文型: 既存 `cycleRecords` の区間を「単位番号の集合」として集計（ラウンドは問わず、1〜totalUnits の重複を除いた個数）。書き込みも既存 `addCycleRecord` を使い、`round: 1`、`unitFrom/unitTo` に今日の番号を入れる。**新規テーブル・新規フィールドは作らない**（バックアップ・復元は既存のまま全対応）。
- 参考書がDBに未登録の場合:
  - 表示は catalog 情報で行い、進捗0・登録期限「未登録」として扱う。
  - カードからクイック記録するときだけ、その1冊を既存 `saveBook` で新規作成する。単位型は `studyMode: 'cycles'`, `totalUnits`, `targetRounds: 1`、ページ型は通常作成。`deadline` は既存と同じなら `legacyDeadline`、無ければ `plannedEndDate` を使う（既存レコードは一切変更しない）。
  - 既存の本が単位型計画なのにページモードで登録済みの場合も、`cycleRecords` を計画エンジンの正として読む（既存BookDetailの見た目・挙動は変えない）。
- LEAP: `isLeapBook()` で識別。計画・目標計算・参考書作成の対象外。カードでは既存データの進捗（周回・単語数）を読むだけで、目標計算は行わない（「既存のLEAP専用時間で継続」表示）。

## 5. 計算エンジン `src/lib/annualPlan.ts`（純関数）

すべて `today`（YYYY-MM-DD）と DB 由来データを引数に取る純関数。日付は文字列で扱い、`parseDate` 同様にローカル日付。画面の「今日」は `Asia/Tokyo` 基準で算出する。

### 5.1 学習日

- 学習日 = 日曜以外かつ、その日の `availability` 枠（`slotsForDate`）のうち LEAP固定枠（`bookId` が LEAP の本）とテスト勉強固定枠を除いた合計分数が 1 分以上ある日。
- availability が1件も無い環境（初期状態・テスト）に限り、月〜土を学習日とみなすフォールバック（画面に注記）。
- `plannedEndDate` を過ぎた日は学習日に含めない。
- `remainingStudyDays(today, plannedEnd)` = today〜plannedEnd の学習日数（今日が学習日なら含む）。

### 5.2 今日の目標

共通ルール:
- 今日がその参考書の期間内でも**学習日でない日（日曜・通常学習可能時間が無い日）は、目標0・残り0**とし、残り全量を割り当てない（「予備日／復習・遅れ回収」表示）。
- `D = remainingStudyDays(today, plannedEnd)`（今日〜予定終了日の学習日数。今日が学習日なら含む）。D=0 かつ期間内・残ありの場合は目標0のまま「残りの学習可能日がありません」警告を出し、全量を今日に割り当てない。
- 期間開始前（today < plannedStartDate）は目標0（開始前表示）、完了（remaining=0）は目標0（完了）。
- 期間終了後（today > plannedEndDate）は目標0のまま残量と超過警告を表示。

- ページ型:
  - `doneAll` = 全記録のページ合計、`doneToday` = 今日の記録合計。
  - `remainingBeforeToday = max(0, total - (doneAll - doneToday))`
  - `targetToday = remainingBeforeToday > 0 ? min(remainingBeforeToday, ceil(remainingBeforeToday / D)) : 0`（学習日かつ期間内かつ D>0 のときのみ。D=0なら0）
  - `todayRemaining = max(0, targetToday - doneToday)`
  - 今日の残り範囲 = `doneAll+1 〜 doneAll+todayRemaining`（P.表記）。残り0なら範囲なし。
- 単純な単位型（500/700/ポレポレ/ハイパー/速読英熟語/英検EXはページ型/過去問）: 同じ式を単位集合の未完了数に適用。今日の番号は未完了の最小番号から `todayRemaining` 個。
- 復習パターン型（The Rules 1〜4）:
  - 計画開始からの学習日インデックスで `[新規, 新規, 復習]` を繰り返す。
  - 今日が学習日でない日 → 目標0（予備日表示）。今日が復習日で順調 → 新規目標0、復習タスクを表示。
  - `beforeDone = 完了単位のうち今日記録分を除く数`、`remainingPrev = total - beforeDone`、`newSlotsLeft` = 今日〜終了の「新規」学習日数。
  - 順調（`remainingPrev <= newSlotsLeft`）: 今日が新規日なら `targetToday = 1`（既に今日1題やっていれば残り0）、復習日なら0。
  - 遅れ（`remainingPrev > newSlotsLeft`）: `targetToday = ceil(remainingPrev / D)`（復習日も遅れ回収として新規を割当）。
  - `todayRemaining = max(0, min(targetToday, remainingPrev) - doneToday)`。今日の番号 = 未完了の最小番号から `todayRemaining` 個。
  - 完了判定は12題すべての番号が記録済みになった時点（巡目・周回では判定しない）。
- 過去問フェーズ: 曜日タスク（仕様の表）に従い、今日の担当科目（英語 or 小論文）のカードを1枚表示。数値目標は総数未確認のため「1回分（年度は手動記録）」とし、完了回数は `cycleRecords` の記録数で表示。2/1〜2/5 は「最終確認（既習範囲・間違い確認）」に文言を切り替える。
- 期間外（開始前・終了後）: 準備フェーズ開始前はカウントダウン表示、全日程終了後は「計画完了」表示。

### 5.3 状態・警告

- 遅れ量の定義: `plannedDoneThroughLastStudyDay` = 計画開始日から「今日より前の最後の学習日」までに予定していた完了量。単純型（ページ・単純単位）は `ceil(total × 経過学習日数 ÷ 期間全体の学習日数)`、復習パターン型は期間開始からその日までの「新規」学習日数（total で上限）。`behindAmount = max(0, plannedDoneThroughLastStudyDay - donePrevDay)`（`donePrevDay` = 今日の記録を除く完了量）。復習パターン型では `remainingPrev > newSlotsLeft` も遅れ条件に含める。日曜・予備日の「遅れ量」表示もこの `behindAmount` を使う。
- 状態: `done`（完了）/ `not_started`（開始前）/ `overdue`（予定終了日または実期限を過ぎて未完了）/ `behind`（`behindAmount > 0` または復習パターン型の上記条件）/ `caution`（要注意：元の期限 < 計画終了日、時間不足、残り学習日ゼロ）/ `on_track`（順調）。優先度はこの順。予備日・学習日でない日は状態とは別に `rest` 表示を優先する。
- 警告（`warnings: string[]`）:
  - 元の登録期限が計画終了日より前: 「登録期限（YYYY-MM-DD）より計画終了日が N 日遅い」
  - 予定終了日超過・実期限超過（未完了時）
  - 時間不足（**ページ型のみ**。単位型は分数の根拠が無いため出さない）:
    - 今日の残り必要時間 `todayRemaining × minutesPerPageFor(subject, book.minutesPerPage)` が、今日の残り通常学習可能分数（現在時刻以降の `availability` 枠のうち、LEAP固定枠とテスト勉強固定枠を除いた合計）を超える場合、不足分数を明記。
    - 期間全体: 残ページ × minutesPerPage が、今日以降予定終了日までの通常学習可能分数合計（同じ除外）を超える場合、不足分数を明記。
  - 期間内で D=0 かつ残あり: 「残りの学習可能日がありません」
- 月間カレンダー用セル情報: 日付ごとのフェーズ、メイン参考書名、並行参考書名、予備日／最終確認フラグ、今日フラグ、警告有無。

### 5.4 「今日の学習目標」の時間割との関係（A方針）

- 既存の TodayPlanScreen の自動割当（空き枠へのページ配分）は一切変更しない。
- 新カードの「今日の残り通常学習可能分数」・学習日判定・期間全体の時間容量は、すべて同じ定義（`availability` の枠から LEAP固定枠（`isLeapBook` の本のID）と `isTestStudyId` の枠を除いた分数）を使う。

### 5.4 「今日の学習目標」の時間割との関係（A方針）

- 既存の TodayPlanScreen の自動割当（空き枠へのページ配分）は一切変更しない。
- 新カードの「今日の残り通常学習可能分数」は、`availability` の今日の枠（現在時刻以前を除外）から LEAP 固定枠を除いた分数を読むだけ。

## 6. UI

### 6.1 ホーム画面上部 `TodayStudyGoals`（`src/components/TodayStudyGoals.tsx`）

- 配置: `HomeScreen` の `HeroHeader`・`PenaltyBanner` の直後、既存コンテンツより前。
- 見出し「今日の学習目標」＋日付（例: 2027年1月4日（月））＋「年間計画を見る ›」リンク。
- 準備フェーズ:
  - メイン参考書カード1枚、並行参考書カード1枚、LEAPカード1枚（最大3枚）。
  - 今日がどちらかの期間外なら、その枠は「予備日」または「最終確認・遅れ回収」カード。1/3 のように両方開始前／期間外の日は新規開始日ではないことを明示。
  - カード内容: 表紙（`CoverImage`、既存データまたは catalog の表紙URL）、参考書名、状態バッジ、今日の目標（ページ数・範囲／題数・番号）、今日の作業、進捗バー、現在までの進捗、今日の達成数、今日の残り目標、全体の残り（ページ／題）、予定終了日、登録上の最終期限、期限までの残日数、警告。
  - クイック記録: ページ型は数値入力（既定=今日の残り目標）＋「記録」、単位型は「今日の分を記録」ボタン（今日の残り番号をFS記録）。記録後すぐ再計算してカードを更新。未登録本はこの操作で作成。
- 過去問フェーズ: 今日の曜日タスクに応じたカード（英語 or 小論文）1枚＋時期目標＋「年間計画を見る」。
- 日曜・休養日: 「今日は予備日（休養・復習・遅れ回収）」＋各参考書の現在進捗と遅れ量。
- データ取得: 既存フック `useBooks` / `useRecords` / `useCycleRecords` と `listAvailability`。画面表示時・記録操作後に再取得。

### 6.2 年間計画画面 `AnnualPlanScreen`（新ルート `annual-plan`）

- ホームの「年間計画を見る」から遷移。戻るボタンでホームへ。
- 上部: 現在日・現在フェーズのサマリ（残り日数・今日の参考書・警告件数）。
- フェーズ1（2026-12-30〜2027-08-06）: メイン10冊の期間タイムライン。各行に期間・参考書名・予定終了日・その期間の並行参考書・進捗バー・状態。期間の隙間（1/3, 1/24, 2/14, 3/7, 3/28, 4/25, 5/16, 6/13, 7/4）は予備日として表示。7/25〜8/6 は最終確認・遅れ回収バナー。
- フェーズ2（2027-08-07〜2028-02-05）: 曜日別タスク表（月〜日）、過去問2冊と期限（どちらも 2028-02-05）、時期別目標4区分。
- フェーズ3（2028-02-01〜02-05）: 最終確認の説明。
- 月間カレンダー: 前月／翌月ボタン、既定は今日の月。7列グリッドで各セルに日付・フェーズ色・参考書略称（メイン／並行）・予備日表記。セルタップ（クリック）でその日の詳細（メイン・並行・過去問・予備日）を下部に表示。
- 期限警告セクション: 元の期限より計画終了日が遅い本、期限超過・遅延中の本、時間不足の本を一覧表示。
- 計画外参考書セクション: 除外2冊を「2026年で終了・計画外（データは保持）」と表示。
- モバイル: 1カラム、横スクロールなし、タップ領域44px以上、文字12px以上を基本。

## 7. 変更ファイル

- 新規: `src/data/annualPlan.ts`, `src/lib/annualPlan.ts`, `src/lib/annualPlan.test.ts`, `src/hooks/useAnnualPlan.ts`（必要なら）, `src/components/StudyGoalCard.tsx`, `src/components/TodayStudyGoals.tsx`, `src/components/TodayStudyGoals.test.tsx`, `src/screens/AnnualPlanScreen.tsx`, `src/screens/AnnualPlanScreen.test.tsx`
- 変更: `src/screens/HomeScreen.tsx`（上部にセクション追加、`onOpenAnnualPlan` prop）, `src/App.tsx`（ルート追加・ホームへのハンドラ受け渡し・ポラリス2期限の一度きり移行呼び出し）, `src/styles.css`（必要な最小限のクラス）, 既存テストで HomeScreen の必須prop追加に伴う修正
- 変更しない: `src/data/schedule.ts`, `src/data/scheduleStore.ts`, `src/lib/dayplan.ts`, `src/screens/TodayPlanScreen.tsx`, `PlanScreen.tsx`, `src/db/database.ts`, `src/db/backup.ts`, LEAP関連

## 8. テスト

- 純関数エンジンの単体テスト（fake-indexeddb不要）で仕様書 §13 の全項目を網羅:
  - 日付（1〜10）: 2026/12/31 はポラリス2表示／2027/1/3 は通常参考書の新規開始日でない（予備日、並行は速読英熟語開始前）／1/4 は Rules1＋速読英熟語／1/25 は Rules2／2/15 は英文法ファイナル／3/31 は英検EX／6/3 はリンガメタリカ／8/6 に準備13冊がすべて完了予定（各計画終了日 ≤ 8/6）／8/7 から過去問フェーズ／8/7 より前は過去問カードを出さない
  - ルール（11〜20）: メインが同時に2冊出ない／並行が同時に2冊出ない／LEAPは専用時間・専用計算のまま（計画エンジンがLEAPを参考書として扱わない・LEAP固定枠を学習可能時間から除外）／金曜が学習日・目標計算に含まれる／日曜は基本学習日数から除外／1冊完了後に次の期間の本へ切り替わる（早期に前倒ししない）／進捗記録で今日の残り目標が即時更新（ページ・単位とも）／未記録ページ・未完了単位を完了扱いしない／元の `deadline` と計画終了日を別々に表示・判定／元期限 < 計画終了日 または期限超過で警告表示
  - 追加: 復習パターン（18学習日で新規12・復習6、順調時の復習日は新規0、遅れ時は復習日も回収）、D=0・日曜で目標0、時間不足警告（ページ型のみ、LEAP/テスト固定枠除外）、7/25〜8/6 最終確認、過去問曜日タスクと 2/1〜2/5 最終確認、計画外2冊が対象外
- コンポーネントテスト（Testing Library + fake-indexeddb、既存テストの書き方に合わせる）:
  - TodayStudyGoals が指定日に正しいカードを出し、クイック記録で表示が更新される
  - AnnualPlanScreen がタイムライン・カレンダー・警告・計画外2冊を表示し、月移動できる
  - HomeScreen 上部にセクションがあり「年間計画を見る」で遷移できる（App テスト）
- 既存の型チェック・関連テスト・`npm run build` を実行。モバイル表示は既存CSSの範囲で確認。

## 9. 判断したこと（実装者向けメモ）

- 期間日付は仕様書の確定表をそのまま定数化（曜日計算はしない）。
- `originalDeadline` はDBの `book.deadline` を実行時に読む（コード既定値で上書きしない）。仕様書の「速読英熟語 元期限 1/31」と旧コード既定 2/10 の差はDB実値を優先する。
- 単位型の進捗は `cycleRecords` を流用し、スキーマ・バックアップ形式を変えない。
- ポラリス2の期限更新は明示指示があるため移行関数で行う。他参考書の期限は変更しない。
- 既存 `SCHEDULE`・旧スケジュール表示は保護のため不変更とし、新画面を計画の正とする。
- 過去問の総年度数は未確認のため自動按分しない（曜日タスク＋手動記録のみ）。
- 完了計画のコミット・プッシュは AGENTS.md の恒常ルールに従い、変更した対象ファイルのみを `main` に反映する。
