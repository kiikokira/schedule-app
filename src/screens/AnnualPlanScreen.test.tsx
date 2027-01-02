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

const expectCoverOrPlaceholder = (container: HTMLElement) => {
  const img = container.querySelector('img')
  if (img) {
    expect(img.getAttribute('src')).toMatch(/^(https:\/\/|data:image\/|blob:)/)
    return
  }
  expect(within(container).getByTestId('cover-placeholder')).toBeInTheDocument()
}

describe('AnnualPlanScreen', () => {
  it('フェーズ1に月間カレンダーが表示され、参考書・予備日・最終確認が出る', async () => {
    renderScreen()
    const phase1 = await screen.findByTestId('annual-plan-phase1')
    expect(phase1).toHaveTextContent('フェーズ1：基礎・応用の参考書学習（2026/12/30〜2027/8/6）')

    // フェーズ1内にカレンダーがあり、旧タイムライン行・旧下部カレンダーは存在しない
    const calendar = within(phase1).getByTestId('annual-plan-calendar')
    expect(screen.getAllByTestId('annual-plan-calendar')).toHaveLength(1)
    expect(screen.queryAllByTestId(/^annual-plan-row-\d+$/)).toHaveLength(0)
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2027年1月')

    // 2027-01-04: メイン 英文解釈70 + 並行 速読英熟語
    const jan4 = screen.getByTestId('annual-plan-cell-2027-01-04')
    expect(jan4).toHaveTextContent('英文解釈70')
    expect(jan4).toHaveTextContent('速読英熟語')
    expect(jan4.tagName).toBe('BUTTON')
    expect(jan4).toHaveAttribute('aria-pressed', 'true')
    expect(jan4.getAttribute('aria-label')).toContain('2027-01-04')
    expect(jan4.getAttribute('aria-label')).toContain('英文解釈70')
    // 連続期間のメイン・並行参考書は範囲スパン側に表紙と矢印が並んで出る
    const mainRangeCover = screen.getByTestId('annual-plan-range-cover-nyumon-kaishaku-70-2027-01-03')
    expectCoverOrPlaceholder(mainRangeCover)
    // 並行側の範囲表紙は、セグメント初日に並行書のある翌週（1/10〜）のスパンに出る
    const rangeParallelCover = screen.getByTestId(
      'annual-plan-range-parallel-cover-nyumon-kaishaku-70-2027-01-10',
    )
    expectCoverOrPlaceholder(rangeParallelCover)
    expect(screen.getByTestId('annual-plan-range-books-nyumon-kaishaku-70-2027-01-03')).toHaveTextContent(
      '英文解釈70',
    )
    expect(screen.getByTestId('annual-plan-range-books-nyumon-kaishaku-70-2027-01-10')).toHaveTextContent(
      '速読英熟語',
    )
    expect(screen.queryByTestId('annual-plan-cell-cover-2027-01-04-parallel')).toBeNull()
    // 矢印の下にメインと並行の参考書が並ぶ
    const arrow = screen.getByTestId('annual-plan-range-arrow-nyumon-kaishaku-70-2027-01-03')
    const books = screen.getByTestId('annual-plan-range-books-nyumon-kaishaku-70-2027-01-03')
    expect(
      Boolean(arrow.compareDocumentPosition(books) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)

    // 2027-01-03 は英文解釈70の開始日（予備日ではない）
    const jan3Cell = screen.getByTestId('annual-plan-cell-2027-01-03')
    expect(jan3Cell).toHaveTextContent('英文解釈70')
    expect(jan3Cell).not.toHaveTextContent('予備')

    // 2027年7月へ移動すると最終確認セルがある
    for (let i = 0; i < 6; i++) {
      fireEvent.click(screen.getByTestId('annual-plan-next-month'))
    }
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2027年7月')
    const jul25 = screen.getByTestId('annual-plan-cell-2027-07-25')
    expect(jul25).toHaveTextContent('最終確認')

    // 2027年8月6日も最終確認
    fireEvent.click(screen.getByTestId('annual-plan-next-month'))
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2027年8月')
    expect(screen.getByTestId('annual-plan-cell-2027-08-06')).toHaveTextContent('最終確認')
    expect(calendar).toBeInTheDocument()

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
    expect(EXCLUDED_PLAN_BOOK_IDS).toEqual([])
    expect(within(excluded).queryAllByRole('listitem')).toHaveLength(0)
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
    expect(screen.getByTestId('annual-plan-prev-month')).toHaveAttribute('aria-label', '前月')
    expect(screen.getByTestId('annual-plan-next-month')).toHaveAttribute('aria-label', '翌月')

    fireEvent.click(screen.getByTestId('annual-plan-cell-2027-01-04'))
    const detail = screen.getByTestId('annual-plan-day-detail')
    expect(detail).toHaveTextContent(formatJaFullDate('2027-01-04'))
    expect(detail).toHaveTextContent('フェーズ1：基礎・応用の参考書学習')
    expect(detail).toHaveTextContent('メイン参考書：英文解釈70')
    expect(detail).toHaveTextContent('並行参考書：速読英熟語')
    expect(detail).toHaveTextContent('0 / 197')
    expect(detail).toHaveTextContent('0 / 74')
    expect(detail).toHaveTextContent('予定終了日：2027-01-20')
    expect(detail).toHaveTextContent('予定終了日：2027-03-18')

    fireEvent.click(screen.getByTestId('annual-plan-prev-month'))
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2026年12月')
    fireEvent.click(screen.getByTestId('annual-plan-cell-2026-12-31'))
    const decDetail = screen.getByTestId('annual-plan-day-detail')
    expect(decDetail).toHaveTextContent('ポラリス2')
    expect(screen.getByTestId('annual-plan-progress-eibunpo-polaris-2')).toHaveTextContent('0 / 320')
    expect(decDetail).toHaveTextContent('予定終了日：2027-01-02')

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
    // 2027年7月へ移動し、ハイパートレーニング3終了翌日の予備日セルを開く
    for (let i = 0; i < 6; i++) {
      fireEvent.click(screen.getByTestId('annual-plan-next-month'))
    }
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2027年7月')
    const bufferCell = screen.getByTestId('annual-plan-cell-2027-07-24')
    expect(bufferCell).toHaveTextContent('予備')
    fireEvent.click(bufferCell)
    expect(screen.getByTestId('annual-plan-day-detail')).toHaveTextContent('予備日')
    expect(screen.getByTestId('annual-plan-cell-2027-07-24')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('選択日詳細にメイン・並行参考書の表紙とタイトルが表示される', async () => {
    renderScreen()
    await screen.findByTestId('annual-plan-calendar')
    fireEvent.click(screen.getByTestId('annual-plan-cell-2027-01-04'))
    const detail = screen.getByTestId('annual-plan-day-detail')
    const mainPlan = ANNUAL_PLAN_BOOKS.find((b) => b.id === 'nyumon-kaishaku-70')!
    const parallelPlan = ANNUAL_PLAN_BOOKS.find((b) => b.id === 'sokudoku-eijukugo')!
    expect(detail).toHaveTextContent(`メイン参考書：${mainPlan.shortTitle}（${mainPlan.title}）`)
    expect(detail).toHaveTextContent(
      `並行参考書：${parallelPlan.shortTitle}（${parallelPlan.title}）`,
    )
    const mainCover = within(detail).getByAltText(`${mainPlan.shortTitle}の表紙`)
    const parallelCover = within(detail).getByAltText(`${parallelPlan.shortTitle}の表紙`)
    expect(mainCover).toHaveAttribute('width', '56')
    expect(mainCover).toHaveAttribute('height', '80')
    expect(parallelCover).toHaveAttribute('width', '44')
    expect(parallelCover).toHaveAttribute('height', '62')
    expectCoverOrPlaceholder(mainCover.parentElement as HTMLElement)
    expectCoverOrPlaceholder(parallelCover.parentElement as HTMLElement)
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
      expect(warnings).toHaveTextContent('登録期限（2027-02-10）より計画終了日が36日遅い'),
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
    expect(screen.getByTestId('annual-plan-summary')).toHaveTextContent(/警告\s*0件/)
    fireEvent.click(screen.getByTestId('annual-plan-prev-month'))
    fireEvent.click(screen.getByTestId('annual-plan-cell-2026-12-31'))
    await waitFor(() =>
      expect(screen.getByTestId('annual-plan-progress-eibunpo-polaris-2')).toHaveTextContent(
        '320 / 320',
      ),
    )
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
    // 土曜日のセル: 小論文ラベルと該当教材の表紙
    const aug7 = screen.getByTestId('annual-plan-cell-2027-08-07')
    expect(aug7).toHaveTextContent('小論文')
    expectCoverOrPlaceholder(screen.getByTestId('annual-plan-cell-cover-2027-08-07-past'))
    fireEvent.click(aug7)
    const detail = screen.getByTestId('annual-plan-day-detail')
    expect(detail).toHaveTextContent(formatJaFullDate('2027-08-07'))
    expect(detail).toHaveTextContent(/フェーズ2|過去問フェーズ/)
    // 2027-08-07 は土曜：小論文・答案作成と見直し
    expect(detail).toHaveTextContent('小論文・答案作成と見直し')
    const pastPlan = ANNUAL_PLAN_BOOKS.find((b) => b.id === 'sfc-shoronbun')!
    expect(detail).toHaveTextContent(`過去問教材：${pastPlan.shortTitle}（${pastPlan.title}）`)
    expect(within(detail).getByAltText(`${pastPlan.shortTitle}の表紙`)).toBeInTheDocument()
  })

  it('過去問フェーズの日曜セルは休養ラベルになる', async () => {
    renderScreen(vi.fn(), '2027-08-08')
    await screen.findByTestId('annual-plan-calendar')
    const aug8 = screen.getByTestId('annual-plan-cell-2027-08-08')
    expect(aug8).toHaveTextContent('休養')
    expect(screen.queryByTestId('annual-plan-cell-cover-2027-08-08-past')).toBeNull()
    fireEvent.click(aug8)
    expect(screen.getByTestId('annual-plan-day-detail')).toHaveTextContent('原則休養・予備日')
  })

  it('同じメイン参考書が続く期間は表紙付きの範囲矢印スパンで表示される', async () => {
    renderScreen()
    await screen.findByTestId('annual-plan-calendar')
    // 2027年1月: The Rules 1（1/21〜2/6）の週区間
    const rules1 = screen.getByTestId('annual-plan-range-the-rules-1-2027-01-21')
    expect(rules1).toHaveTextContent('The Rules 1')
    expectCoverOrPlaceholder(screen.getByTestId('annual-plan-range-cover-the-rules-1-2027-01-21'))
    const arrow1 = screen.getByTestId('annual-plan-range-arrow-the-rules-1-2027-01-21')
    // 先頭セグメント（2027-01-21＝plannedStartDate）は左矢じりのみ、右は線のみ（2子要素）
    expect(arrow1.children.length).toBe(2)
    expect(screen.getByTestId('annual-plan-range-arrow-left-the-rules-1-2027-01-21')).toBeInTheDocument()
    expect(screen.queryByTestId('annual-plan-range-arrow-right-the-rules-1-2027-01-21')).toBeNull()

    // 中間のセグメント（2027-01-24開始）は矢じりなし（線のみ1子要素）
    const arrowMid = screen.getByTestId('annual-plan-range-arrow-the-rules-1-2027-01-24')
    expect(arrowMid.children.length).toBe(1)
    expect(screen.queryByTestId('annual-plan-range-arrow-left-the-rules-1-2027-01-24')).toBeNull()
    expect(screen.queryByTestId('annual-plan-range-arrow-right-the-rules-1-2027-01-24')).toBeNull()

    // 範囲オーバーレイのメイン・並行表紙は同じ高さ（36px）に揃う
    const coverHeight = (container: HTMLElement) => {
      const el = container.querySelector(
        'img, [data-testid="cover-placeholder"]',
      ) as HTMLElement | null
      expect(el).not.toBeNull()
      return el!.style.height ? parseInt(el!.style.height, 10) : Number(el!.getAttribute('height'))
    }
    const mainRangeHeight = coverHeight(
      screen.getByTestId('annual-plan-range-cover-the-rules-1-2027-01-21'),
    )
    const parallelRangeHeight = coverHeight(
      screen.getByTestId('annual-plan-range-parallel-cover-the-rules-1-2027-01-21'),
    )
    expect(mainRangeHeight).toBe(36)
    expect(parallelRangeHeight).toBe(mainRangeHeight)
    // 週内区間の先頭以外のセルにはメイン表紙を重複表示しない
    expect(screen.queryByTestId('annual-plan-cell-cover-2027-01-05-main')).toBeNull()

    // 翌月（2027年2月）にも The Rules 1 の続きと The Rules 2（2/27〜）の範囲スパンで出る
    fireEvent.click(screen.getByTestId('annual-plan-next-month'))
    // 最終セグメント（2027-02-01開始、plannedEndDate=2027-02-06で終了）は右矢じりのみ
    const arrowLast = screen.getByTestId('annual-plan-range-arrow-the-rules-1-2027-02-01')
    expect(arrowLast.children.length).toBe(2)
    expect(screen.queryByTestId('annual-plan-range-arrow-left-the-rules-1-2027-02-01')).toBeNull()
    expect(screen.getByTestId('annual-plan-range-arrow-right-the-rules-1-2027-02-01')).toBeInTheDocument()
    expectCoverOrPlaceholder(screen.getByTestId('annual-plan-range-cover-the-rules-1-2027-02-01'))

    // 翌月（2027年3月）には The Rules 2（2/27〜）の範囲スパンで出る
    // （2月表示では2/27の1セルだけのため、週2セル以上のスパンにならない）
    fireEvent.click(screen.getByTestId('annual-plan-next-month'))
    const rules2 = screen.getByTestId('annual-plan-range-the-rules-2-2027-03-01')
    expect(rules2).toHaveTextContent('The Rules 2')
    expectCoverOrPlaceholder(screen.getByTestId('annual-plan-range-cover-the-rules-2-2027-03-01'))

    // 予備日（2027-07-24）には範囲スパンがない
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByTestId('annual-plan-next-month'))
    }
    expect(screen.getByTestId('annual-plan-month-label')).toHaveTextContent('2027年7月')
    expect(screen.queryByTestId('annual-plan-range-hyper-training-3-2027-07-25')).toBeNull()
  })

  it('フェーズ2の曜日別タスクと過去問教材に参考書の表紙が表示される', async () => {
    renderScreen()
    const phase2 = await screen.findByTestId('annual-plan-phase2')
    const weekday = within(phase2).getByTestId('annual-plan-weekday-table')
    // 月曜=英語、火曜=小論文、日曜=休養
    expectCoverOrPlaceholder(within(weekday).getByTestId('annual-plan-weekday-cover-1'))
    expectCoverOrPlaceholder(within(weekday).getByTestId('annual-plan-weekday-cover-2'))
    expect(within(weekday).queryByTestId('annual-plan-weekday-cover-0')).toBeNull()
    // 過去問教材カード2冊に表紙
    for (const id of ['sfc-eigo-kakomon', 'sfc-shoronbun']) {
      const card = within(phase2).getByTestId(`annual-plan-past-book-${id}`)
      expect(card).toBeInTheDocument()
      expectCoverOrPlaceholder(within(card).getByTestId(`annual-plan-past-book-cover-${id}`))
    }
  })
})
