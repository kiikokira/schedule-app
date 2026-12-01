import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readPagePolygons } from './pdf-vector.mjs'

let dir
let seq = 0

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pdf-vector-'))
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

function stream(data, dict = '') {
  const head = Buffer.from(`<< /Filter /FlateDecode ${dict} >>\nstream\n`, 'latin1')
  return Buffer.concat([head, deflateSync(Buffer.from(data, 'latin1')), Buffer.from('\nendstream', 'latin1')])
}

function buildPdf(objects) {
  const parts = [Buffer.from('%PDF-1.4\n', 'latin1')]
  objects.forEach((body, i) => {
    parts.push(
      Buffer.from(`${i + 1} 0 obj\n`, 'latin1'),
      Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'),
      Buffer.from('\nendobj\n', 'latin1'),
    )
  })
  parts.push(Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'))
  return Buffer.concat(parts)
}

function pageDoc(content, { resources = '<< >>', extra = [] } = {}) {
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources ${resources} /Contents 4 0 R >>`,
    stream(content),
    ...extra,
  ])
}

function writePdf(buf) {
  seq += 1
  const path = join(dir, `case-${seq}.pdf`)
  writeFileSync(path, buf)
  return path
}

function bounds(poly) {
  const pts = poly.subs.flat()
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

describe('readPagePolygons', () => {
  it('reads a filled red rectangle', () => {
    const page = readPagePolygons(writePdf(pageDoc('1 0 0 rg 10 10 20 20 re f')))
    expect(page.mediaBox).toEqual([0, 0, 200, 200])
    expect(page.polys).toHaveLength(1)
    expect(page.polys[0].rgb).toEqual([255, 0, 0])
    expect(bounds(page.polys[0])).toEqual([10, 10, 30, 30])
  })

  it('applies cm inside q/Q and restores the colour after Q', () => {
    const page = readPagePolygons(
      writePdf(pageDoc('1 0 0 rg q 2 0 0 2 5 5 cm 0 0 1 rg 1 1 2 2 re f Q 30 30 4 4 re f')),
    )
    expect(page.polys).toHaveLength(2)
    expect(page.polys[0].rgb).toEqual([0, 0, 255])
    expect(bounds(page.polys[0])).toEqual([7, 7, 11, 11])
    expect(page.polys[1].rgb).toEqual([255, 0, 0])
    expect(bounds(page.polys[1])).toEqual([30, 30, 34, 34])
  })

  it('applies the form Matrix when an XObject is called with Do', () => {
    const form = stream(
      '0 1 0 rg 0 0 10 10 re f',
      '/Type /XObject /Subtype /Form /BBox [0 0 200 200] /Matrix [1 0 0 1 100 0]',
    )
    const page = readPagePolygons(
      writePdf(pageDoc('/Fm0 Do', { resources: '<< /XObject << /Fm0 5 0 R >> >>', extra: [form] })),
    )
    expect(page.polys).toHaveLength(1)
    expect(page.polys[0].rgb).toEqual([0, 255, 0])
    expect(bounds(page.polys[0])).toEqual([100, 0, 110, 10])
  })

  it('ignores strokes and text', () => {
    const page = readPagePolygons(
      writePdf(pageDoc('0 0 1 RG 0 0 m 10 10 l S BT /F1 12 Tf 10 10 Td (A) Tj ET 1 0 0 rg 50 50 5 5 re f')),
    )
    expect(page.polys).toHaveLength(1)
    expect(page.polys[0].rgb).toEqual([255, 0, 0])
  })
})
