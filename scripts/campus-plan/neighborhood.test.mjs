import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLS, ROWS, buildGrid } from './campus-plan.mjs';
import * as campusPlan from './campus-plan.mjs';
import { EAST_NURSING_ROAD_NORTH_EDGE, NURSING_BOX, applyNeighborhood } from './neighborhood.mjs';

const sea = () => Array.from({ length: ROWS }, () => ' '.repeat(COLS));
const put = (rows, col, row, ch) => {
  rows[row] = rows[row].slice(0, col) + ch + rows[row].slice(col + 1);
};

// campus-plan.test.mjs と同じ作図ヘルパー（陸地 292x202 で 1 マス = 1 単位）。
const rect = (rgb, x0, y0, x1, y1) => ({
  rgb,
  subs: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]],
});
const GREEN = [150, 205, 161];
const ROAD = [255, 255, 255];
const GROUND = [255, 248, 176];
const BUILDING = [250, 190, 70];
const LAND = rect(GREEN, 0, 0, 292, 202);
const build = (polys, extra = {}) => buildGrid({
  polys,
  mediaBox: [0, 0, 292, 202],
  markers: [],
  markerIds: [],
  islandPolygon: [],
  anchors: {},
  ...extra,
});

describe('applyNeighborhood', () => {
  it('陸地を追加し、外周は空白のまま（病院・私道なし）', () => {
    const { rows, addedLand } = applyNeighborhood(sea());
    // 全部海のフィクスチャでは多角形の内側がすべて新規の陸地になる（4200 マス）。
    // 実際の図面では一部が既存の陸地なので 3732 マスになる。
    expect(addedLand).toBe(4200);
    expect('hospitalCells' in applyNeighborhood(sea())).toBe(false);
    expect(rows.join('')).not.toContain('1');
    expect(rows.join('')).not.toContain('湘南慶育');
    // 旧私道 cols 231-233 × rows 166-191 は道路にしない。
    for (let r = 166; r <= 191; r += 1) {
      for (let c = 231; c <= 233; c += 1) expect(rows[r][c]).not.toBe('=');
    }
    expect(rows[0]).toBe(' '.repeat(COLS));
    expect(rows[ROWS - 1]).toBe(' '.repeat(COLS));
    for (let r = 0; r < ROWS; r += 1) {
      expect(rows[r][0]).toBe(' ');
      expect(rows[r][COLS - 1]).toBe(' ');
    }
  });

  it('病院跡地は草地に戻り `=` を描かない', () => {
    const { rows } = applyNeighborhood(sea());
    // 旧病院BOX cols 219-239 × rows 149-164 に `1`・`=` は残らない。
    // 跡地は草地 `.` に戻る（東森帯と重なる東端は森の `#`/`.` になることもある）。
    for (let r = 149; r <= 164; r += 1) {
      for (let c = 219; c <= 239; c += 1) {
        expect(rows[r][c]).not.toBe('1');
        expect(rows[r][c]).not.toBe('=');
      }
    }
    expect(rows[155][225]).toBe('.');
    expect(rows[155][236]).toBe('.');
    // 旧私道 cols 231-233 × rows 166-190 も草地 `.` に戻る。
    // row 191 は LAND_EXTENSION の南端外のため ` ` のまま（`=` にはしない）。
    for (let r = 166; r <= 190; r += 1) {
      for (let c = 231; c <= 233; c += 1) expect(rows[r][c]).toBe('.');
    }
    for (let c = 231; c <= 233; c += 1) expect(rows[191][c]).not.toBe('=');
  });

  it('海以外の地形は塗り替えない', () => {
    const rows = sea();
    put(rows, 225, 158, '~');
    put(rows, 229, 170, '=');
    const out = applyNeighborhood(rows).rows;
    expect(out[158][225]).toBe('~');
    expect(out[170][229]).toBe('=');
    // 旧私道は強制道路にしない。海フィクスチャでは草地 `.` に戻る。
    expect(out[170][232]).toBe('.');
  });

  it('keeps a one-cell grass or road buffer between tennis ground and seminar buildings', () => {
    const grid = build([LAND, rect(GROUND, 70, 120, 90, 140), rect(BUILDING, 60, 110, 70, 120), rect(ROAD, 0, 0, 292, 2)], {
      markers: [{ index: 0, cx: 65, cy: 115 }],
      markerIds: ['seminar'],
    });
    expect(grid.rows.length).toBe(210);
    const flat = grid.rows.join('');
    expect(flat).toContain('R');
    expect(flat).toContain(':');
    let touching = 0;
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        if (grid.rows[r][c] !== 'R') continue;
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            if (!dr && !dc) continue;
            const nc = c + dc;
            const nr = r + dr;
            if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
            if (grid.rows[nr][nc] === ':') { touching += 1; break; }
          }
        }
      }
    }
    expect(touching).toBe(0);
  });

  it('東帯の下地は既存の建物を塗り替えない', () => {
    const rows = sea();
    put(rows, 229, 157, 'A');
    const { rows: out } = applyNeighborhood(rows);
    expect(out[157][229]).toBe('A');
  });

  it('relocates the dormitory away from the junior-high ground', () => {
    const rows = sea();
    put(rows, 58, 80, 'Q');
    put(rows, 60, 90, 'Q');
    const { rows: out } = applyNeighborhood(rows);
    const oldSite = out.slice(65, 101).map((line) => line.slice(45, 71)).join('');
    expect(oldSite).not.toContain('Q');
    expect(out[80][58]).toBe('.');
  });

  it('puts the relocated dormitory on grass by the North Gate', () => {
    const { rows: out, dormCells } = applyNeighborhood(sea());
    expect(dormCells).toBeGreaterThan(0);
    expect(dormCells).toBe(110);
    for (let r = 175; r <= 184; r += 1) {
      for (let c = 220; c <= 230; c += 1) {
        expect(out[r][c]).toBe('Q');
      }
    }
  });

  it('never paints the relocated dormitory over roads, water, or buildings', () => {
    const rows = sea();
    put(rows, 225, 180, '=');
    put(rows, 226, 180, '1');
    put(rows, 227, 180, 'A');
    const { rows: out, dormCells } = applyNeighborhood(rows);
    expect(out[180][225]).toBe('=');
    expect(out[180][226]).toBe('1');
    expect(out[180][227]).toBe('A');
    expect(dormCells).toBe(107);
  });

  it('leaves the red-circled south field patch as grass (T1)', () => {
    const { rows: out } = applyNeighborhood(sea());
    // T1: 赤丸パッチ cols 61-80 × rows 160-171 は草地 `.` に戻る。
    for (let r = 160; r <= 171; r += 1) {
      for (let c = 61; c <= 80; c += 1) expect(out[r][c]).toBe('.');
    }
    // 他の3パッチは `:` のまま残す。
    expect(out[165][50]).toBe(':');
    expect(out[178][50]).toBe(':');
    expect(out[178][70]).toBe(':');
  });

  it('fills the eastern white-triangle band with base, fields, and a decorative highway (T2)', () => {
    const rows = sea();
    put(rows, 225, 100, '=');
    const { rows: out } = applyNeighborhood(rows);
    // 白三角の楔・切欠き・病院西が埋まる。
    expect(out[52][234]).not.toBe(' ');
    expect(out[100][215]).not.toBe(' ');
    expect(out[115][185]).not.toBe(' ');
    expect(out[150][190]).not.toBe(' ');
    expect(out[180][200]).not.toBe(' ');
    // 幹線の見た目（外縁 `#`・中央破線 `:`）。'=' は描かず既存道路も残す。
    expect(out[100][222]).toBe('#');
    expect(out[100][226]).toBe('#');
    expect(out[62][224]).toBe(':');
    expect(out[100][225]).toBe('=');
    // 田畑 `:` と1マス `.` 畦。
    expect(out[65][200]).toBe(':');
    expect(out[65][208]).toBe('.');
    expect(out[70][200]).toBe('.');
  });

  it('never paints the east band over reserves, roads, or south of the nursing road (T2)', () => {
    const rows = sea();
    put(rows, 225, 157, 'A');
    const { rows: out } = applyNeighborhood(rows);
    // 境界行の記録：看護への道の北縁は row 191。
    expect(EAST_NURSING_ROAD_NORTH_EDGE).toBe(191);
    // 海フィクスチャでは rows ≥191 の東帯に EAST の飾り（`#` 縁・`:` 田畑/破線）は一切出ない。
    // （`.` は LAND_EXTENSION 由来の既存陸地。旧私道も `=` にしない）
    for (let r = 191; r <= 208; r += 1) {
      for (let c = 180; c <= 298; c += 1) expect('#:'.includes(out[r][c])).toBe(false);
    }
    // 旧私道（cols 231-233）は強制道路にしない。海フィクスチャでは LAND_EXTENSION の草地 `.`。
    for (let c = 231; c <= 233; c += 1) expect(out[191][c]).not.toBe('=');
    // reserve（寮・看護）は建物も地形も塗り替えず、既存建物も残す。
    expect(out[157][225]).toBe('A');
  });

  it('paints the multipurpose twin ground east of the university ground (T2)', () => {
    const { rows: out } = applyNeighborhood(sea());
    // 双子2面目 cols 207-221 × rows 26-56。col 206 の草地が2面を分ける。
    for (let r = 26; r <= 56; r += 1) {
      for (let c = 207; c <= 221; c += 1) expect(out[r][c]).toBe(':');
      expect(out[r][206]).toBe('.');
    }
    // 幹線帯は侵さない。
    for (let r = 26; r <= 56; r += 1) expect(out[r][222]).toBe('#');
  });

  it('paints the pool, bike lots, and bus rotary without `=` (T2)', () => {
    const { rows: out } = applyNeighborhood(sea());
    // プール cols 31-35 × rows 53-55 は水 `~`。
    for (let r = 53; r <= 55; r += 1) for (let c = 31; c <= 35; c += 1) expect(out[r][c]).toBe('~');
    // 駐輪場x2・バスロータリーは `:` 小地。
    for (let r = 110; r <= 113; r += 1) for (let c = 192; c <= 195; c += 1) expect(out[r][c]).toBe(':');
    for (let r = 177; r <= 180; r += 1) for (let c = 234; c <= 238; c += 1) expect(out[r][c]).toBe(':');
    for (let r = 186; r <= 188; r += 1) for (let c = 192; c <= 198; c += 1) expect(out[r][c]).toBe(':');
    for (let r = 52; r <= 54; r += 1) for (let c = 34; c <= 38; c += 1) expect(out[r][c]).not.toBe('=');
    // 像はラベル限定＝地形を描かない。(152,70) は海のまま。
    expect(out[70][152]).toBe(' ');
  });

  it('fills inner white without touching the border', () => {
    const { rows } = applyNeighborhood(sea());
    expect(rows[110][160]).not.toBe(' ');
    expect(rows[30][240]).not.toBe(' ');
    expect(rows[180][100]).not.toBe(' ');
    expect(rows[30][290]).not.toBe(' ');
  });

  it('keeps NURSING_BOX in sync with the grid nursing bbox', () => {
    // campus-plan.mjs が単一真実源。neighborhood.mjs は再exportするだけ。
    expect(campusPlan.NURSING_BOX).toEqual(NURSING_BOX);
    expect([NURSING_BOX.col0, NURSING_BOX.row0, NURSING_BOX.col1, NURSING_BOX.row1])
      .toEqual([254, 160, 294, 190]);
    // build-campus-grid.mjs は直接 import できない（import 時に main が走る）ため、
    // nursing 期待bbox が NURSING_BOX から導出されていることをソースで固定する。
    // テストファイル基準のパス解決（cwd 非依存）＋全フィールド順序固定の厳密照合。
    const here = dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(join(here, '..', 'build-campus-grid.mjs'), 'utf8');
    expect(src).toMatch(/id: 'nursing', bbox: \[NURSING_BOX\.col0, NURSING_BOX\.row0, NURSING_BOX\.col1, NURSING_BOX\.row1\]/);
  });
});
