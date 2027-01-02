import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import App from '../App'

afterEach(() => {
  cleanup()
})

it('opens the flight board from the header button in DEMO mode and returns home', async () => {
  localStorage.clear()
  render(<App />)

  const openButton = await screen.findByTestId('open-flight-board')
  expect(openButton).toHaveTextContent('羽田 LIVE BOARD')

  fireEvent.click(openButton)

  const board = await screen.findByTestId('flight-board-screen')
  expect(board).toHaveAttribute('data-mode', 'demo')
  expect(screen.getByTestId('board-status-badge')).toHaveTextContent('DEMO')

  fireEvent.click(screen.getByTestId('flight-board-back'))
  expect(screen.queryByTestId('flight-board-screen')).not.toBeInTheDocument()
  expect(await screen.findByTestId('ranking-card')).toBeInTheDocument()
})
