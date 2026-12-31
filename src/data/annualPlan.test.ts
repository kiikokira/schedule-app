import { CATALOG } from './catalog'
import {
  ANNUAL_PLAN_BOOKS, EXCLUDED_PLAN_BOOK_IDS, PAST_EXAM_WEEKDAYS, PAST_EXAM_PERIOD_GOALS,
  PREP_PHASE, PAST_EXAM_PHASE, annualPlanBook,
} from './annualPlan'

it('15冊の計画定義があり、catalogの題名・総ページ数と一致する', () => {
  expect(ANNUAL_PLAN_BOOKS).toHaveLength(15)
  expect(ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'main')).toHaveLength(10)
  expect(ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'parallel')).toHaveLength(3)
  expect(ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'past-exam')).toHaveLength(2)
  for (const p of ANNUAL_PLAN_BOOKS) {
    const c = CATALOG.find((x) => x.id === p.id)!
    expect(c).toBeTruthy()
    expect(c.title).toBe(p.title)
    expect(c.totalPages).toBe(p.totalPages)
  }
})
it('確定日程どおりで、メイン同士・並行同士が重複しない', () => {
  const main = ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'main')
  const parallel = ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'parallel')
  expect(main.map((b) => [b.id, b.plannedStartDate, b.plannedEndDate])).toEqual([
    ['eibunpo-polaris-2', '2026-12-30', '2027-01-02'],
    ['the-rules-1', '2027-01-04', '2027-01-23'],
    ['the-rules-2', '2027-01-25', '2027-02-13'],
    ['final-mondai-nankan', '2027-02-15', '2027-03-06'],
    ['the-rules-3', '2027-03-08', '2027-03-27'],
    ['yatteokitai-500', '2027-03-29', '2027-04-24'],
    ['the-rules-4', '2027-04-26', '2027-05-15'],
    ['porepore', '2027-05-17', '2027-06-12'],
    ['yatteokitai-700', '2027-06-14', '2027-07-03'],
    ['hyper-training-3', '2027-07-05', '2027-07-24'],
  ])
  expect(parallel.map((b) => [b.id, b.plannedStartDate, b.plannedEndDate])).toEqual([
    ['sokudoku-eijukugo', '2027-01-04', '2027-03-30'],
    ['eiken-jun1-tanjukugo', '2027-03-31', '2027-06-02'],
    ['lingua-metallica', '2027-06-03', '2027-08-06'],
  ])
  for (let i = 1; i < main.length; i++) expect(main[i].plannedStartDate > main[i - 1].plannedEndDate).toBe(true)
  for (let i = 1; i < parallel.length; i++) expect(parallel[i].plannedStartDate > parallel[i - 1].plannedEndDate).toBe(true)
  for (const b of ANNUAL_PLAN_BOOKS) expect(b.plannedEndDate <= '2027-08-06' || b.role === 'past-exam').toBe(true)
})
it('単位型の総数・復習パターン・除外ID・過去問曜日・フェーズ', () => {
  expect(annualPlanBook('the-rules-1')!.totalUnits).toBe(12)
  expect(annualPlanBook('the-rules-1')!.reviewPattern).toEqual({ new: 2, review: 1 })
  expect(annualPlanBook('final-mondai-nankan')!.totalUnits).toBe(10)
  expect(annualPlanBook('yatteokitai-500')!.totalUnits).toBe(20)
  expect(annualPlanBook('porepore')!.totalUnits).toBe(50)
  expect(annualPlanBook('yatteokitai-700')!.totalUnits).toBe(15)
  expect(annualPlanBook('hyper-training-3')!.totalUnits).toBe(12)
  expect(annualPlanBook('sokudoku-eijukugo')!.totalUnits).toBe(74)
  expect(annualPlanBook('eibunpo-polaris-2')!.effectiveDeadline).toBe('2027-01-02')
  expect(EXCLUDED_PLAN_BOOK_IDS).toEqual(['nyumon-kaishaku-70', 'final-enshu-polaris-2'])
  expect(EXCLUDED_PLAN_BOOK_IDS.some((id) => annualPlanBook(id))).toBe(false)
  expect(PAST_EXAM_WEEKDAYS.map((w) => [w.day, w.subject])).toEqual([[0,'rest'],[1,'english'],[2,'essay'],[3,'english'],[4,'essay'],[5,'english'],[6,'essay']])
  expect(PREP_PHASE).toEqual({ start: '2026-12-30', end: '2027-08-06', finalReviewStart: '2027-07-25' })
  expect(PAST_EXAM_PHASE).toEqual({ start: '2027-08-07', end: '2028-02-05', finalReviewStart: '2028-02-01' })
  expect(PAST_EXAM_PERIOD_GOALS.map((g) => [g.start, g.end])).toEqual([
    ['2027-08-01', '2027-09-30'], ['2027-10-01', '2027-11-30'], ['2027-12-01', '2028-01-31'], ['2028-02-01', '2028-02-05'],
  ])
})
