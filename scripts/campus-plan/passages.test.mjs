import { describe, expect, it } from 'vitest';
import { carvePassages, reachableMask, walkableMask } from './passages.mjs';
import { isWalkable } from '../../src/lib/sfcCampusMovement';

const BUILDINGS = new Set(['A']);
const CELL = 8;

// 道路 0〜3 列、建物 4〜5 列（2 マス幅の壁）、池ではない道路の袋 6〜8 列。
const wallGrid = (height, { wall = 'A' } = {}) => Array.from({ length: height }, () => {
  let line = '';
  for (let c = 0; c < 9; c++) line += c < 4 ? '=' : c < 6 ? wall : '=';
  return line;
});

const countOf = (rows, ch) => rows.join('').split(ch).length - 1;

describe('walkableMask', () => {
  it('歩行判定は sfcCampusMovement.isWalkable（半径 6、8 単位マス）と同じ', () => {
    let seed = 7;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const glyphs = ['=', '=', '.', '.', 'A', 'A', '~', '#', ' '];
    const rows = Array.from({ length: 12 }, () => Array.from({ length: 15 }, () => glyphs[Math.floor(rand() * glyphs.length)]).join(''));
    const blockers = [];
    rows.forEach((line, r) => [...line].forEach((ch, c) => {
      if (ch === '#' || ch === '~' || ch === ' ' || ch === 'A') blockers.push({ kind: 'rect', x: c * CELL, y: r * CELL, w: CELL, h: CELL });
    }));
    const o = { blockers, radius: 6, mapW: 15 * CELL, mapH: 12 * CELL };
    const mask = walkableMask(rows, BUILDINGS);
    rows.forEach((_, r) => {
      for (let c = 0; c < 15; c++) {
        const expected = isWalkable({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 }, o);
        expect(mask[r * 15 + c] === 1).toBe(expected);
      }
    });
  });
});

describe('carvePassages', () => {
  it('開けた道路・池・建物は変えない（全部つながっていれば何もしない）', () => {
    const rows = Array.from({ length: 9 }, () => '=========');
    const out = carvePassages(rows, { spawn: { col: 1, row: 4 }, buildingChars: BUILDINGS });
    expect(out.rows).toEqual(rows);
    expect(out.carved.size).toBe(0);
  });

  it('2 マス幅の建物の壁で切れた袋を、最小の 6 マスだけ削って開通させる', () => {
    const rows = wallGrid(20);
    const spawn = { col: 1, row: 5 };
    const { rows: out, carved } = carvePassages(rows, { spawn, buildingChars: BUILDINGS });
    expect(carved.get('A')).toBe(6);
    expect(countOf(out, 'A')).toBe(40 - 6);
    const walk = walkableMask(out, BUILDINGS);
    const reach = reachableMask(out, BUILDINGS, spawn);
    for (let i = 0; i < walk.length; i++) if (walk[i]) expect(reach[i]).toBe(1);
    expect(reach[10 * 9 + 7]).toBe(1);
  });

  it('建物が複数の部分に分かれても、合計が下限以上なら削って開通させる', () => {
    const rows = wallGrid(10);
    const { carved } = carvePassages(rows, { spawn: { col: 1, row: 5 }, buildingChars: BUILDINGS });
    expect(carved.get('A')).toBeGreaterThan(0);
  });

  it('建物の最少マス数を下回る場合は開けずに例外', () => {
    const rows = wallGrid(20);
    const minCells = new Map([['A', 35]]);
    expect(() => carvePassages(rows, { spawn: { col: 1, row: 5 }, buildingChars: BUILDINGS, minCells })).toThrow();
  });

  it('建物以外の壁（池・外）は削らず、開けられなければ例外', () => {
    const rows = wallGrid(20, { wall: '~' });
    expect(() => carvePassages(rows, { spawn: { col: 1, row: 5 }, buildingChars: BUILDINGS })).toThrow();
  });
});
