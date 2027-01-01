import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { db } from '../db/database'
import AnnualPlanScreen from './AnnualPlanScreen'
import { CATALOG } from '../data/catalog'
import { ANNUAL_PLAN_BOOKS, EXCLUDED_PLAN_BOOK_IDS } from '../data/annualPlan'
import { formatJaFullDate } from '../lib/progress'

const seedAvailability = async () => {
  await db.availability.clear()
  for (const w of [1, 2, 3, 4, 5, 6]) {
    await db.availability.add({
      id: `av-${w}`,
      weekday: w,
      date: null,
      start: '20:00',
      end: '22:00',
    })
  }
}

beforeEach(async () => {
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
  await seedAvailability()
})

const renderScreen = (onBack = vi.fn(), today = '2027-01-04') =>
  render(<AnnualPlanScreen onBack={onBack} today={today} />)

describe('AnnualPlanScreen', () => {
  it('タイムラインに15冊の計画と予備日・最終確認が出る', async () => {
    renderScreen()
    const phase1 = await screen.findByTestId('annual-plan-phase1')
    expect(phase1).toHaveTextContent('フェーズ1：基礎・応用の参考書学習（2026/12/30〜2027/8/6）')
    expect(phase1).toHaveTextContent('The Rules 1')
    expect(phase1).toHaveTextContent('速読英熟語')
    expect(phase1).toHaveTextContent('予備日')
    expect(phase1).toHaveTextContent('最終確認')
    // メイン10冊の期間行 + 予備日9行 + 最終確認1行
    const rows = screen.getAllByTestId(/^annual-plan-row-\d+$/)
    expect(rows.length).toBe(20)
    // 並行3冊もタイムライン内に出る
    expect(phase1).toHaveTextContent('速読英熟語')
    expect(phase1).toHaveTextContent('英検準1級EX')
    expect(phase1).toHaveTextContent('リンガメタリカ')
    // メイン行に進捗 done/total が出る
    expect(screen.getByTestId('annual-plan-progress-the-rules-1')).toHaveTextContent('0 / 12')
    expect(screen.getByTestId('annual-plan-progress-eibunpo-polaris-2')).toHaveTextContent('0 / 320')

    const phase2 = screen.getByTestId('annual-plan-phase2')
    expect(phase2).toHaveTextContent('フェーズ2：SFC過去問演習（2027/8/7〜2028/2/5）')
    expect(screen.getByTestId('annual-plan-past-exam-start')).toHaveTextContent(
      '過去問開始日：2027年8月7日',
    )
    const weekdayTable = within(phase2).getByTestId('annual-plan-weekday-table')
    expect(weekdayTable).toHaveTextContent('SFC英語・過去問演習')
    expect(weekdayTable).toHaveTextContent('小論文・答案作成と見直し')
    expect(weekdayTable).toHaveTextContent('原則休養・予備日')
    // 過去問教材2冊のタイトル・開始日・最終期限
    for (const planId of ['sfc-eigo-kakomon', 'sfc-shoronbun']) {
      const plan = ANNUAL_PLAN_BOOKS.find((b) => b.id === planId)!
      expect(phase2).toHaveTextContent(plan.title)
      expect(phase2).toHaveTextContent(plan.shortTitle)
    }
    expect(phase2).toHaveTextContent('2027-08-07')
    expect(phase2).toHaveTextContent('2028-02-05')
    // 時期別目標4区分
    expect(phase2).toHaveTextContent('8〜9月')
    expect(phase2).toHaveTextContent('10〜11月')
    expect(phase2).toHaveTextContent('12月〜1月')
    expect(phase2).toHaveTextContent('2/1〜2/5')

    const phase3 = screen.getByTestId('annual-plan-phase3')
    expect(phase3).toHaveTextContent('フェーズ3：最終確認（2028/2/1〜2028/2/5）')

    const excluded = screen.getByTestId('annual-plan-excluded')
    expect(excluded).toHaveTextContent('2026年で終了・計画外（データは保持）')
    for (const id of EXCLUDED_PLAN_BOOK_IDS) {
      const title = CATALOG.find((c) => c.id === id)!.title
      expect(excluded).toHaveTextContent(title)
    }
  })

  it('サマリに今日の日付・現在フェーズ・警告件数が出る', async () => {
    renderScreen()
    const summary = await screen.findByTestId('annual-plan-summary')
    expect(summary).toHaveTextContent(formatJaFullDate('2027-01-04'))
    expect(summary).toHaveTextContent(/フェーズ1|準備フェーズ/)
    expect(summary).toHaveTextContent(/警告\s*\d+件/)
    // 曜日ヘッダ（日〜土）とパディングセル
    const calendar = screen.getByTestId('annual-plan-calendar')
    for (const d of ['日', '月', '火', '水', '木', '金', '土']) {
      expect(calendar).toHaveTextContent(d)
    }
    expect(screen.getByTestId('annual-plan-cell-pad-0')).toBeInTheDocument()
    // 今日セルに「今日」表示がある
    expect(screen.getByTestId('annual-plan-cell-2027-01-04')).toHaveTextContent('今日')
  })

  it('月間カレンダーは2027年1月から始まり、前月・翌月に移動できる', async () => {
    renderScreen()
    await screen.findByTestId('annual-plan-calendar')
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2027年1月')

    fireEvent.click(screen.getByTestId('annual-plan-cell-2027-01-04'))
    const detail = screen.getByTestId('annual-plan-day-detail')
    expect(detail).toHaveTextContent(formatJaFullDate('2027-01-04'))
    expect(detail).toHaveTextContent('The Rules 1')
    expect(detail).toHaveTextContent('速読英熟語')

    fireEvent.click(screen.getByTestId('annual-plan-prev-month'))
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2026年12月')
    fireEvent.click(screen.getByTestId('annual-plan-cell-2026-12-31'))
    expect(screen.getByTestId('annual-plan-day-detail')).toHaveTextContent('ポラリス2')

    fireEvent.click(screen.getByTestId('annual-plan-next-month'))
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2027年1月')
    expect(screen.getByTestId('annual-plan-cell-2027-01-04')).toBeInTheDocument()

    // 年をまたいで2028年2月まで移動し、最終確認期間のセルが出る
    for (let i = 0; i < 13; i++) {
      fireEvent.click(screen.getByTestId('annual-plan-next-month'))
    }
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2028年2月')
    const feb5 = screen.getByTestId('annual-plan-cell-2028-02-05')
    expect(feb5).toHaveTextContent('最終確認')
    fireEvent.click(feb5)
    expect(screen.getByTestId('annual-plan-day-detail')).toHaveTextContent('最終確認')
  })

  it('予備日のセルをクリックすると予備日詳細が出る', async () => {
    renderScreen()
    await screen.findByTestId('annual-plan-calendar')
    const bufferCell = screen.getByTestId('annual-plan-cell-2027-01-03')
    expect(bufferCell).toHaveTextContent('予備')
    fireEvent.click(bufferCell)
    expect(screen.getByTestId('annual-plan-day-detail')).toHaveTextContent('予備日')
  })

  it('警告一覧に期限の遅れが表示される', async () => {
    const sokTitle = CATALOG.find((c) => c.id === 'sokudoku-eijukugo')!.title
    await db.books.add({
      id: 'b-sokudoku',
      title: sokTitle,
      subject: '英熟語',
      totalPages: 424,
      catalogId: 'sokudoku-eijukugo',
      startDate: '2027-01-04',
      deadline: '2027-02-10',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    })
    renderScreen()
    const warnings = await screen.findByTestId('annual-plan-warnings')
    await waitFor(() =>
      expect(warnings).toHaveTextContent('登録期限（2027-02-10）より計画終了日が48日遅い'),
    )
    expect(warnings).toHaveTextContent('速読英熟語')
  })

  it('警告0件時は「現在、期限・時間の警告はありません」と出る', async () => {
    // ポラリス2を完了済みに登録すれば、2027-01-04時点で警告は0件になる想定
    const polarisTitle = CATALOG.find((c) => c.id === 'eibunpo-polaris-2')!.title
    await db.books.add({
      id: 'b-polaris',
      title: polarisTitle,
      subject: '文法',
      totalPages: 320,
      catalogId: 'eibunpo-polaris-2',
      startDate: '2026-12-30',
      deadline: '2027-01-02',
      initialDonePages: 320,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    })
    renderScreen()
    const warnings = await screen.findByTestId('annual-plan-warnings')
    await waitFor(() =>
      expect(warnings).toHaveTextContent('現在、期限・時間の警告はありません'),
    )
    expect(screen.getByTestId('annual-plan-progress-eibunpo-polaris-2')).toHaveTextContent(
      '320 / 320',
    )
    expect(screen.getByTestId('annual-plan-summary')).toHaveTextContent(/警告\s*0件/)
  })

  it('戻るボタンでonBackが呼ばれる', async () => {
    const onBack = vi.fn()
    renderScreen(onBack)
    const back = await screen.findByTestId('annual-plan-back')
    expect(back).toHaveTextContent('← ホームへ')
    fireEvent.click(back)
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('2027-08-07の日付で過去問フェーズの詳細が出る', async () => {
    renderScreen(vi.fn(), '2027-08-07')
    await screen.findByTestId('annual-plan-calendar')
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2027年8月')
    expect(screen.getByTestId('annual-plan-summary')).toHaveTextContent(/フェーズ2|過去問フェーズ/)
    fireEvent.click(screen.getByTestId('annual-plan-cell-2027-08-07'))
    const detail = screen.getByTestId('annual-plan-day-detail')
    expect(detail).toHaveTextContent(formatJaFullDate('2027-08-07'))
    expect(detail).toHaveTextContent(/フェーズ2|過去問フェーズ/)
    // 2027-08-07 は土曜：小論文・答案作成と見直し
    expect(detail).toHaveTextContent('小論文・答案作成と見直し')
  })
})
