// キャンパス東〜南東の陸地・湘南慶育病院・私道をグリッドに加える純粋関数。
// 座標はすべて 300×210 のマス座標。外周1マスは多角形の外なので変わらない。
import { BUILDING_TABLE, COLS, NURSING_BOX, ROWS } from './campus-plan.mjs';

// 看護医療学部の bbox（単一真実源 campus-plan.mjs から再export）。森の南端と重なるため除外する。
export { NURSING_BOX };

export const HOSPITAL = { ch: '1', id: 'hospital', name: '湘南慶育病院' };
// 寮は北門へ移設したため PDF 由来ではなくなり、面積比チェックの対象外。
// PDF の橙図形と番号マーカーは誤った旧位置（中高グラウンド東）を指す。
export const ADDED_BUILDING_IDS = ['hospital', 'dormitory'];

// 16点の陸地。図面の空白（海）を埋めて看護医療学部の丘とつなげる。
export const LAND_EXTENSION = [
  [190, 120], [204, 116], [220, 120], [236, 128], [250, 138], [260, 150],
  [268, 164], [272, 178], [268, 190], [256, 194], [240, 193], [226, 191],
  [214, 177], [202, 167], [194, 155], [190, 138],
];

// 病院前の芝生広場。地面の色は中高グラウンドと同じ `:`。
export const HOSPITAL_CLEARING = [
  [210, 142], [220, 138], [234, 140], [244, 146], [248, 156],
  [246, 168], [238, 174], [226, 175], [216, 170], [210, 160],
];

// OSM way 538517814 の七角形を矩形寄りの浅いL字10点に直したもの。
// box 21x16（336マス）に対し内側236マス・充填率0.70。
export const HOSPITAL_POLYGON = [
  [0.0, 0.12], [0.9, 0.0], [1.0, 0.08], [1.0, 0.92], [0.9, 1.0],
  [0.6, 1.0], [0.6, 0.75], [0.35, 0.75], [0.35, 0.52], [0.0, 0.52],
];

export const HOSPITAL_BOX = { col: 219, row: 149, w: 21, h: 16 };

export const HOSPITAL_DRIVEWAY = { col0: 231, col1: 233, row0: 166, row1: 191 };

// H/B 白抜け（cols154-164 rows106-114）の `.` 埋立。中心サンプリング (c+0.5, r+0.5) で
// 端マスを含むよう外周+1（[154,165]×[106,115] → 154-164 × 106-114 を塗る）。`' '` のみ対象。
export const HB_FILL = [[154, 106], [165, 106], [165, 115], [154, 115]];

// 東の森帯（cols235-298 rows15-170）。衛星写真の東側樹林に対応。
// 外縁1マスを `#`、内側を `.`（placeTrees が `.` に植樹する設計）。`=` は描かない。
export const EAST_FOREST_BELT = { col0: 235, col1: 298, row0: 15, row1: 170 };
// 南の草地基盤（cols20-160 rows148-205）。田畑パッチの下地。' ' のみ '.' にする。
export const SOUTH_MEADOW = { col0: 20, col1: 160, row0: 148, row1: 205 };
// 南の田畑パッチ 3 枚（各 20x12、間に1マス `.` 畦）。'.' のみ ':' にする。
// テニス・セミナー・警備・寮・私道・北門道路から離し、DORM_RECT とも重ならない。
// T1(2026-12-13): 赤丸パッチ { col: 61, row: 160, w: 20, h: 12 }（テニスラベル真南・
// セミナー南西）を除去。跡地は SOUTH_MEADOW の草地 `.` に戻る。他3枚は残す。
export const SOUTH_FIELDS = [
  { col: 40, row: 160, w: 20, h: 12 },
  { col: 40, row: 173, w: 20, h: 12 },
  { col: 61, row: 173, w: 20, h: 12 },
];
// T2(2026-12-13): 東側衛星模写（看護医療学部への道より北のみ）。
// 境界: 看護への道の北縁は row 191（rows 191-196 が東西道路、rows 188-190 に
// アプローチ曲線・rows 185-190 cols 253-269 に東アクセス）。EAST 帯は rows ≤190。
// 白三角（rows 52-126・cols 207-234 の楔＋rows 111-119 の西切欠き）と病院西の
// 空白（rows 144-190・cols 180-224）を埋める。`=` は描かず、`' '`/`'.'` のみ
// 対象＋reserve（病院・寮・看護・私道）除外。南側 rows ≥191 には一切触れない。
export const EAST_NURSING_ROAD_NORTH_EDGE = 191;
// 東帯の下地。' ' のみ '.' にする。
export const EAST_BASE = { col0: 180, col1: 298, row0: 20, row1: 190 };
// 遠藤宮原線相当の南北幹線（見た目だけの地形・歩ける道は増やさない）。
// 外縁 `#`・内側 `.`・中央破線 `:`（4 行周期）。`' '`/`'.'` のみ対象。
export const EAST_HIGHWAY = { col0: 222, col1: 226, row0: 20, row1: 190 };
// 東の田畑区画（`:` パッチ＋1マス `.` 畦）。'.' のみ対象。
// γ/H/B（実測東端 col ≤190）・病院・寮・看護・私道・幹線帯（cols 222-226）は避ける。
export const EAST_FIELDS = [
  { col: 196, row: 60, w: 12, h: 10 },
  { col: 210, row: 60, w: 11, h: 10 },
  { col: 196, row: 72, w: 12, h: 10 },
  { col: 210, row: 72, w: 11, h: 10 },
  { col: 196, row: 96, w: 12, h: 10 },
  { col: 210, row: 96, w: 11, h: 10 },
  { col: 196, row: 108, w: 12, h: 10 },
  { col: 210, row: 108, w: 11, h: 10 },
  { col: 196, row: 120, w: 24, h: 6 },
];
// 北縁の森縁（rows8-18）。外縁 `#`＋内側 `.` で切り立たせない。' ' のみ対象。
export const NORTH_RIM = { col0: 1, col1: COLS - 2, row0: 8, row1: 18 };

// 移設後の寮。公式案内図（北門脇「湘南藤沢国際学生寮」）と衛星写真を根拠に、
// 北門の東・病院私道の西・病院広場の南の芝生に置く。cols 220-230 rows 175-184。
export const DORM_RECT = { col0: 220, col1: 230, row0: 175, row1: 184 }; // col1: 230 は病院私道（col0: 231）に直接接する。両側とも広げないこと。

// 多角形の頂点配列をそのまま受け取るレイキャスト（偶数奇数規則）。
const inside = (polygon, x, y) => {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

const hospitalPolygon = HOSPITAL_POLYGON.map(([x, y]) => [
  HOSPITAL_BOX.col + x * HOSPITAL_BOX.w,
  HOSPITAL_BOX.row + y * HOSPITAL_BOX.h,
]);

const BUILDING_CHARS = new Set(BUILDING_TABLE.map((b) => b.ch));

const inBox = (c, r, b) => c >= b.col0 && c <= b.col1 && r >= b.row0 && r <= b.row1;

// 矩形を指定し、外周1マスには触れずに1マスずつ塗る。cell は次の文字か undefined を返す。
const paintRect = (grid, box, cell) => {
  let painted = 0;
  for (let r = box.row0; r <= box.row1; r += 1) {
    for (let c = box.col0; c <= box.col1; c += 1) {
      if (r <= 0 || c <= 0 || r >= ROWS - 1 || c >= COLS - 1) continue;
      const i = r * COLS + c;
      const next = cell(c, r, grid[i]);
      if (next === undefined) continue;
      grid[i] = next;
      painted += 1;
    }
  }
  return painted;
};

const paintPolygon = (grid, polygon, applies, ch) => {
  let painted = 0;
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const i = r * COLS + c;
      if (!applies(grid[i])) continue;
      if (!inside(polygon, c + 0.5, r + 0.5)) continue;
      grid[i] = ch;
      painted += 1;
    }
  }
  return painted;
};

export function applyNeighborhood(rows) {
  const grid = rows.join('').split('');

  // 寮移設の消去: PDF 由来の Q（中高グラウンド東の誤位置）をすべて芝に戻す。
  for (let i = 0; i < grid.length; i += 1) {
    if (grid[i] === 'Q') grid[i] = '.';
  }

  const addedLand = paintPolygon(grid, LAND_EXTENSION, (ch) => ch === ' ', '.');
  // H/B 白抜けの埋立。既存の道路・建物・池は残す（' ' のみ '.' にする）。
  const hbCells = paintPolygon(grid, HB_FILL, (ch) => ch === ' ', '.');
  paintPolygon(grid, HOSPITAL_CLEARING, (ch) => ch === '.', ':');
  // 建物維持を最優先し、病院の多角形が既存の建物に重なっても建物を残す。
  const hospitalCells = paintPolygon(
    grid,
    hospitalPolygon,
    (ch) => ch !== ' ' && ch !== '=' && ch !== '~' && !BUILDING_CHARS.has(ch),
    HOSPITAL.ch,
  );

  for (let r = HOSPITAL_DRIVEWAY.row0; r <= HOSPITAL_DRIVEWAY.row1; r += 1) {
    for (let c = HOSPITAL_DRIVEWAY.col0; c <= HOSPITAL_DRIVEWAY.col1; c += 1) {
      grid[r * COLS + c] = '=';
    }
  }

  // T4: 白空白のリアル地面化。病院・私道の後に塗り、建物・道路・池は残す。`=` は描かない。
  // 病院・私道・寮・看護の予約域は森の対象外にし、病院/寮のセル数不変を保つ。
  const HOSPITAL_RECT = {
    col0: HOSPITAL_BOX.col,
    col1: HOSPITAL_BOX.col + HOSPITAL_BOX.w - 1,
    row0: HOSPITAL_BOX.row,
    row1: HOSPITAL_BOX.row + HOSPITAL_BOX.h - 1,
  };
  const DORM_BOX = { col0: DORM_RECT.col0, col1: DORM_RECT.col1, row0: DORM_RECT.row0, row1: DORM_RECT.row1 };
  const inReserve = (c, r) => inBox(c, r, HOSPITAL_RECT) || inBox(c, r, DORM_BOX)
    || inBox(c, r, NURSING_BOX)
    || (c >= HOSPITAL_DRIVEWAY.col0 && c <= HOSPITAL_DRIVEWAY.col1
      && r >= HOSPITAL_DRIVEWAY.row0 && r <= HOSPITAL_DRIVEWAY.row1);
  const isEdge = (c, r, box) => c === box.col0 || c === box.col1 || r === box.row0 || r === box.row1;
  // 東の森帯: 外縁 `#`＋内側 `.`。' ' のみ対象。
  const forestCells = paintRect(grid, EAST_FOREST_BELT, (c, r, ch) => {
    if (ch !== ' ' || inReserve(c, r)) return undefined;
    return isEdge(c, r, EAST_FOREST_BELT) ? '#' : '.';
  });
  // T2: 東帯の下地。白三角と病院西の空白を '.' にする。' ' のみ対象。
  const eastBaseCells = paintRect(grid, EAST_BASE, (c, r, ch) => {
    if (ch !== ' ' || inReserve(c, r)) return undefined;
    return '.';
  });
  // T2: 東の田畑区画。'.' のみ ':' にする（建物・道路・池・reserveは残す）。
  let eastFieldCells = 0;
  for (const f of EAST_FIELDS) {
    eastFieldCells += paintRect(
      grid,
      { col0: f.col, col1: f.col + f.w - 1, row0: f.row, row1: f.row + f.h - 1 },
      (c, r, ch) => (ch === '.' && !inReserve(c, r) ? ':' : undefined),
    );
  }
  // T2: 幹線見た目。外縁 `#`・内側 `.`・中央列に4行周期の `:` 破線。
  // `' '`/`'.'` のみ対象＋reserve除外。`=` は描かない（歩ける道は増やさない）。
  const eastHighwayCells = paintRect(grid, EAST_HIGHWAY, (c, r, ch) => {
    if ((ch !== ' ' && ch !== '.') || inReserve(c, r)) return undefined;
    if (c === EAST_HIGHWAY.col0 || c === EAST_HIGHWAY.col1) return '#';
    if (c === EAST_HIGHWAY.col0 + 2 && r % 4 === 2) return ':';
    return '.';
  });
  // 南の草地基盤: ' ' のみ '.' にする。
  const meadowCells = paintRect(grid, SOUTH_MEADOW, (c, r, ch) => (ch === ' ' ? '.' : undefined));
  // 南の田畑: '.' のみ ':' にする（既存の建物・池・道路・私道を上書きしない）。
  let fieldCells = 0;
  for (const f of SOUTH_FIELDS) {
    fieldCells += paintRect(
      grid,
      { col0: f.col, col1: f.col + f.w - 1, row0: f.row, row1: f.row + f.h - 1 },
      (c, r, ch) => (ch === '.' ? ':' : undefined),
    );
  }
  // 北縁の森縁: 外縁 `#`＋内側 `.`。' ' のみ対象。
  const rimCells = paintRect(grid, NORTH_RIM, (c, r, ch) => {
    if (ch !== ' ') return undefined;
    return isEdge(c, r, NORTH_RIM) ? '#' : '.';
  });

  // 寮移設の描画: 芝生だけを Q にする。道路・池・病院・他建物・広場は残す。
  let dormCells = 0;
  for (let r = DORM_RECT.row0; r <= DORM_RECT.row1; r += 1) {
    for (let c = DORM_RECT.col0; c <= DORM_RECT.col1; c += 1) {
      const i = r * COLS + c;
      if (grid[i] !== '.') continue;
      grid[i] = 'Q';
      dormCells += 1;
    }
  }

  const out = [];
  for (let r = 0; r < ROWS; r += 1) out.push(grid.slice(r * COLS, (r + 1) * COLS).join(''));
  return { rows: out, addedLand, hbCells, hospitalCells, dormCells, forestCells, meadowCells, fieldCells, rimCells, eastBaseCells, eastFieldCells, eastHighwayCells };
}
