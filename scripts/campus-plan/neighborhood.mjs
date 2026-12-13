// キャンパス東〜南東の陸地・湘南慶育病院・私道をグリッドに加える純粋関数。
// 座標はすべて 300×210 のマス座標。外周1マスは多角形の外なので変わらない。
import { BUILDING_TABLE, COLS, ROWS } from './campus-plan.mjs';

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
  paintPolygon(grid, HB_FILL, (ch) => ch === ' ', '.');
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
  return { rows: out, addedLand, hospitalCells, dormCells };
}
