/// <reference types="vite/client" />
// @ts-ignore -- @types/node is not installed in this project
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const CWD =
  (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? ''
const css = readFileSync(`${CWD}/src/flightBoard/flightBoard.css`, 'utf8')

function blockBody(source: string, marker: string): string {
  const start = source.indexOf(marker)
  if (start < 0) return ''
  const open = source.indexOf('{', start)
  if (open < 0) return ''
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth += 1
    else if (source[i] === '}') {
      depth -= 1
      if (depth === 0) return source.slice(open + 1, i)
    }
  }
  return ''
}

function ruleFor(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  return match?.[1] ?? ''
}

describe('flightBoard.css language crossfade', () => {
  it('uses a 200-300ms opacity-only crossfade that never reaches opacity 0', () => {
    const keyframes = blockBody(css, '@keyframes fbLangFade')
    expect(keyframes).toContain('opacity: 0.55')
    expect(keyframes).toContain('opacity: 1')
    // Never fully transparent.
    expect(keyframes).not.toMatch(/opacity:\s*0(?:\.0+)?\s*[;}]/)
    // Opacity only: no layout or transform properties in the keyframes.
    expect(keyframes).not.toMatch(
      /(?:width|height|margin|padding|font-size|line-height|transform|top|left)\s*:/,
    )

    const fadeRule = ruleFor('.fb-lang-fade')
    const duration = fadeRule.match(/animation:\s*fbLangFade\s+(\d+)ms/)
    expect(duration).not.toBeNull()
    const durationMs = Number(duration?.[1])
    expect(durationMs).toBeGreaterThanOrEqual(200)
    expect(durationMs).toBeLessThanOrEqual(300)
    expect(fadeRule).not.toMatch(/opacity\s*:\s*0(?:\.0+)?\s*[;}]/)
    expect(fadeRule).not.toMatch(/(?:width|height|margin|padding|transform)\s*:/)

    // Only the dedicated translated-text class references the fade animation.
    expect(css.match(/animation:\s*fbLangFade/g)).toHaveLength(1)
  })

  it('does not apply the language crossfade to time, flight, airline, or gate data', () => {
    for (const selector of [
      '.fb-time-main',
      '.fb-flight-number',
      '.fb-airline-name',
      '.fb-gate',
      '.fb-terminal',
      '.fb-airport-code',
      '.fb-codeshare',
    ]) {
      expect(ruleFor(selector)).not.toMatch(/animation:/)
    }
  })

  it('disables the language animation under prefers-reduced-motion and keeps the row flash rule', () => {
    const reduced = blockBody(css, '@media (prefers-reduced-motion: reduce)')
    expect(reduced).not.toBe('')

    const fadeRule = reduced.match(/\.fb-lang-fade\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(fadeRule).toMatch(/animation:\s*none/)

    const rowRule =
      reduced.match(/\.fb-row\.flight-row-updated\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(rowRule).toMatch(/animation:\s*none/)
    expect(rowRule).toMatch(/background-color:/)
    expect(rowRule).toMatch(/box-shadow:/)
  })
})

describe('flightBoard.css airline logo rules', () => {
  it('styles the logo wrap as a fixed-height white rounded box with contained img', () => {
    const wrap = ruleFor('.fb-airline-logo')
    expect(wrap).toMatch(/background:\s*#fff/)
    expect(wrap).toMatch(/border-radius:/)
    expect(wrap).toMatch(/height:\s*44px/)
    expect(wrap).toMatch(/max-width:\s*180px/)
    expect(wrap).toMatch(/padding:/)
    expect(wrap).toMatch(/max-width:/)

    const img = ruleFor('.fb-airline-logo-img')
    expect(img).toMatch(/object-fit:\s*contain/)
    expect(img).toMatch(/height:\s*100%/)

    // The fallback slot has the same fixed height as the logo wrap.
    expect(ruleFor('.fb-airline-logo-box')).toMatch(/height:\s*44px/)
  })
})

describe('flightBoard.css responsive and stable layout rules', () => {
  it('uses fixed table layout with stable percentage columns for both directions', () => {
    const tableRule = ruleFor('.fb-table')
    expect(tableRule).toMatch(/table-layout:\s*fixed/)
    expect(tableRule).toMatch(/min-width:\s*1180px/)

    const columns = new Map<string, number>()
    const pattern = /\.fb-col-(departure|arrival)-[a-z]+\s*\{\s*width:\s*(\d+)%;/g
    let match: RegExpExecArray | null
    while ((match = pattern.exec(css)) !== null) {
      const direction = match[1]
      columns.set(direction, (columns.get(direction) ?? 0) + Number(match[2]))
    }
    expect(columns.get('departure')).toBe(100)
    expect(columns.get('arrival')).toBe(100)
    expect(
      css.match(/\.fb-col-departure-[a-z]+\s*\{/g)?.length,
    ).toBe(8)
    expect(css.match(/\.fb-col-arrival-[a-z]+\s*\{/g)?.length).toBe(10)

    // Single active-language headers stay on one line in both languages.
    const thRule = ruleFor('.fb-th-label')
    expect(thRule).toMatch(/white-space:\s*nowrap/)
    expect(ruleFor('.fb-table thead th')).toMatch(
      /white-space:\s*nowrap/,
    )
    expect(ruleFor('.fb-toggle-button .fb-toggle-label')).toMatch(
      /white-space:\s*nowrap/,
    )
    expect(ruleFor('.fb-filter-button .fb-filter-label')).toMatch(
      /white-space:\s*nowrap/,
    )

    // Long English labels (e.g. "Estimated 11:00") must stay inside their
    // own column instead of rendering over the neighbouring cell.
    const tdRule = ruleFor('.fb-table tbody td')
    expect(tdRule).toMatch(/overflow:\s*hidden/)
    expect(tdRule).toMatch(/text-overflow:\s*ellipsis/)
    expect(ruleFor('.fb-time-sub')).toMatch(/overflow:\s*hidden/)
  })

  it('keeps horizontal scroll and mobile/iPhone media rules for Japanese labels', () => {
    const scrollRule = ruleFor('.fb-table-scroll')
    expect(scrollRule).toMatch(/overflow-x:\s*auto/)
    expect(scrollRule).toMatch(/-webkit-overflow-scrolling:\s*touch/)

    const mobile = blockBody(css, '@media (max-width: 720px)')
    expect(mobile).not.toBe('')
    expect(mobile).toMatch(/\.fb-screen\s*\{/)
    expect(mobile).toMatch(/\.fb-toggle-button\s*\{/)
    expect(mobile).toMatch(/\.fb-filter-button\s*\{/)
    expect(mobile).toMatch(/\.fb-table\s*\{[^}]*min-width:\s*1080px/)
    expect(mobile).toMatch(/\.fb-detail-grid\s*\{[^}]*grid-template-columns:\s*1fr/)
    expect(mobile).toMatch(/\.fb-toggle-button\s*\{[^}]*min-width:\s*0/)
    expect(mobile).toMatch(/\.fb-filter-button\s*\{[^}]*min-width:\s*0/)

    const iphone = blockBody(css, '@media (max-width: 390px)')
    expect(iphone).not.toBe('')
    expect(iphone).toMatch(/\.fb-toggle-button\s+\.fb-toggle-label\s*\{/)
    expect(iphone).toMatch(/\.fb-filter-button\s+\.fb-filter-label\s*\{/)

    // Airline logo keeps a fixed height on mobile too.
    expect(mobile).toMatch(/\.fb-airline-logo\s*\{[^}]*height:\s*44px/)

    // Readable single-language label sizes (no tiny fallback text).
    expect(ruleFor('.fb-filter-button .fb-filter-label')).toMatch(
      /font-size:\s*0\.76rem/,
    )
    expect(ruleFor('.fb-status-label')).toMatch(/font-size:\s*0\.84rem/)
    expect(ruleFor('.fb-th-label')).toMatch(/font-size:\s*0\.76rem/)
  })
})
