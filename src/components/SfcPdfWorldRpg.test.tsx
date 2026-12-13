import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import SfcPdfWorldRpg from './SfcPdfWorldRpg'

describe('pdf world rpg', () => {
  it('shows loading then the world HUD controls', async () => {
    render(<SfcPdfWorldRpg level={1} title="一年" expInLevel={0} todayPages={0} totalPages={0} slots={[]} onOpenToday={() => {}} onOpenBook={() => {}} />)
    expect(await screen.findByTestId('sfc-pdf-loading')).toBeInTheDocument()
  })
  it('shows error with retry and a back-to-GSI button when loading fails', async () => {
    vi.mock('../lib/sfcPdfWorldScene', async (importOriginal) => {
      const mod = await importOriginal<typeof import('../lib/sfcPdfWorldScene')>()
      return { ...mod, loadPdfWorldScene: () => Promise.reject(new Error('offline')) }
    })
    render(<SfcPdfWorldRpg level={1} title="一年" expInLevel={0} todayPages={0} totalPages={0} slots={[]} onOpenToday={() => {}} onOpenBook={() => {}} />)
    expect(await screen.findByTestId('sfc-pdf-error')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-pdf-retry')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-pdf-back-gsi')).toBeInTheDocument()
  })
})
