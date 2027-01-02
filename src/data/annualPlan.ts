import { CATALOG } from './catalog'

export type AnnualPlanRole = 'main' | 'parallel' | 'past-exam'
export type AnnualTracking = 'pages' | 'units'

export type AnnualPlanBook = {
  id: string
  title: string
  shortTitle: string
  subject: string
  role: AnnualPlanRole
  plannedStartDate: string
  plannedEndDate: string
  totalPages: number
  tracking: AnnualTracking
  totalUnits?: number
  unitLabel: string
  workItems: string[]
  reviewPattern?: { new: number; review: number }
  effectiveDeadline?: string
}

export const POLARIS2_EFFECTIVE_DEADLINE = '2027-01-02'

export const PREP_PHASE = { start: '2026-12-30', end: '2027-08-06', finalReviewStart: '2027-07-25' }
export const PAST_EXAM_PHASE = { start: '2027-08-07', end: '2028-02-05', finalReviewStart: '2028-02-01' }

export const EXCLUDED_PLAN_BOOK_IDS: readonly string[] = []

type AnnualPlanBookSeed = Omit<AnnualPlanBook, 'title' | 'subject' | 'totalPages'>

const defineBook = (seed: AnnualPlanBookSeed): AnnualPlanBook => {
  const entry = CATALOG.find((c) => c.id === seed.id)
  if (!entry) throw new Error(`Unknown catalog book: ${seed.id}`)
  return {
    ...seed,
    title: entry.title,
    subject: entry.subject,
    totalPages: entry.totalPages,
  }
}

const RULES_WORK_ITEMS = [
  '問題を解く',
  '解答・解説を確認する',
  '間違えた部分の構文を確認する',
  '音声で音読・復習',
]

const RULES_REVIEW_PATTERN = { new: 2, review: 1 }

export const ANNUAL_PLAN_BOOKS: AnnualPlanBook[] = [
  defineBook({
    id: 'eibunpo-polaris-2',
    shortTitle: 'ポラリス2',
    role: 'main',
    plannedStartDate: '2026-12-30',
    plannedEndDate: '2027-01-02',
    tracking: 'pages',
    unitLabel: 'ページ',
    workItems: ['問題演習', '解説確認', '間違えた文法事項の復習'],
    effectiveDeadline: POLARIS2_EFFECTIVE_DEADLINE,
  }),
  defineBook({
    id: 'nyumon-kaishaku-70',
    shortTitle: '英文解釈70',
    role: 'main',
    plannedStartDate: '2027-01-03',
    plannedEndDate: '2027-01-20',
    tracking: 'pages',
    unitLabel: 'ページ',
    workItems: ['例題演習', '構文解説の確認', '音読・復習'],
  }),
  defineBook({
    id: 'the-rules-1',
    shortTitle: 'The Rules 1',
    role: 'main',
    plannedStartDate: '2027-01-21',
    plannedEndDate: '2027-02-06',
    tracking: 'units',
    totalUnits: 12,
    unitLabel: '題',
    workItems: RULES_WORK_ITEMS,
    reviewPattern: RULES_REVIEW_PATTERN,
  }),
  defineBook({
    id: 'final-enshu-polaris-2',
    shortTitle: 'ファイナル演習2',
    role: 'main',
    plannedStartDate: '2027-02-07',
    plannedEndDate: '2027-02-26',
    tracking: 'pages',
    unitLabel: 'ページ',
    workItems: ['問題演習', '解説確認', '間違えた文法事項の復習'],
  }),
  defineBook({
    id: 'the-rules-2',
    shortTitle: 'The Rules 2',
    role: 'main',
    plannedStartDate: '2027-02-27',
    plannedEndDate: '2027-03-15',
    tracking: 'units',
    totalUnits: 12,
    unitLabel: '題',
    workItems: RULES_WORK_ITEMS,
    reviewPattern: RULES_REVIEW_PATTERN,
  }),
  defineBook({
    id: 'final-mondai-nankan',
    shortTitle: '英文法ファイナル',
    role: 'main',
    plannedStartDate: '2027-03-16',
    plannedEndDate: '2027-04-04',
    tracking: 'units',
    totalUnits: 10,
    unitLabel: '回',
    workItems: ['テストを解く', '解説を読む', '間違えた問題を確認する', '再度解き直す'],
  }),
  defineBook({
    id: 'the-rules-3',
    shortTitle: 'The Rules 3',
    role: 'main',
    plannedStartDate: '2027-04-05',
    plannedEndDate: '2027-04-21',
    tracking: 'units',
    totalUnits: 12,
    unitLabel: '題',
    workItems: RULES_WORK_ITEMS,
    reviewPattern: RULES_REVIEW_PATTERN,
  }),
  defineBook({
    id: 'yatteokitai-500',
    shortTitle: 'やっておきたい500',
    role: 'main',
    plannedStartDate: '2027-04-22',
    plannedEndDate: '2027-05-11',
    tracking: 'units',
    totalUnits: 20,
    unitLabel: '題',
    workItems: ['問題演習', '解説・英文理解', '音読・復習'],
  }),
  defineBook({
    id: 'the-rules-4',
    shortTitle: 'The Rules 4',
    role: 'main',
    plannedStartDate: '2027-05-12',
    plannedEndDate: '2027-05-28',
    tracking: 'units',
    totalUnits: 12,
    unitLabel: '題',
    workItems: RULES_WORK_ITEMS,
    reviewPattern: RULES_REVIEW_PATTERN,
  }),
  defineBook({
    id: 'porepore',
    shortTitle: 'ポレポレ',
    role: 'main',
    plannedStartDate: '2027-05-29',
    plannedEndDate: '2027-06-17',
    tracking: 'units',
    totalUnits: 50,
    unitLabel: '例題',
    workItems: ['例題演習', '構文解説の確認', '自分で構文を説明できるまで復習'],
  }),
  defineBook({
    id: 'yatteokitai-700',
    shortTitle: 'やっておきたい700',
    role: 'main',
    plannedStartDate: '2027-06-18',
    plannedEndDate: '2027-07-05',
    tracking: 'units',
    totalUnits: 15,
    unitLabel: '題',
    workItems: ['問題演習', '解説・英文理解', '音読・復習'],
  }),
  defineBook({
    id: 'hyper-training-3',
    shortTitle: 'ハイパートレーニング3',
    role: 'main',
    plannedStartDate: '2027-07-06',
    plannedEndDate: '2027-07-23',
    tracking: 'units',
    totalUnits: 12,
    unitLabel: '編',
    workItems: ['問題演習', '構文図解の確認', '音読', '復習'],
  }),
  defineBook({
    id: 'sokudoku-eijukugo',
    shortTitle: '速読英熟語',
    role: 'parallel',
    plannedStartDate: '2027-01-04',
    plannedEndDate: '2027-03-18',
    tracking: 'units',
    totalUnits: 74,
    unitLabel: '英文',
    workItems: ['英文読解', '熟語確認', '音声・音読'],
  }),
  defineBook({
    id: 'eiken-jun1-tanjukugo',
    shortTitle: '英検準1級EX',
    role: 'parallel',
    plannedStartDate: '2027-03-19',
    plannedEndDate: '2027-05-29',
    tracking: 'pages',
    unitLabel: 'ページ',
    workItems: ['7ページ演習', '既習範囲の復習'],
  }),
  defineBook({
    id: 'lingua-metallica',
    shortTitle: 'リンガメタリカ',
    role: 'parallel',
    plannedStartDate: '2027-05-30',
    plannedEndDate: '2027-08-06',
    tracking: 'pages',
    unitLabel: 'ページ',
    workItems: ['7ページ演習', '英文の内容・テーマ・背景知識の確認'],
  }),
  defineBook({
    id: 'sfc-eigo-kakomon',
    shortTitle: 'SFC英語過去問',
    role: 'past-exam',
    plannedStartDate: '2027-08-07',
    plannedEndDate: '2028-02-05',
    tracking: 'units',
    unitLabel: '回',
    workItems: ['曜日タスクに従う'],
  }),
  defineBook({
    id: 'sfc-shoronbun',
    shortTitle: '小論文過去問',
    role: 'past-exam',
    plannedStartDate: '2027-08-07',
    plannedEndDate: '2028-02-05',
    tracking: 'units',
    unitLabel: '回',
    workItems: ['曜日タスクに従う'],
  }),
]

export function annualPlanBook(id: string): AnnualPlanBook | undefined {
  return ANNUAL_PLAN_BOOKS.find((b) => b.id === id)
}

export type PastExamWeekday = {
  day: number
  subject: 'english' | 'essay' | 'rest'
  bookId?: string
  task: string
}

export const PAST_EXAM_WEEKDAYS: PastExamWeekday[] = [
  { day: 0, subject: 'rest', task: '原則休養・予備日' },
  { day: 1, subject: 'english', bookId: 'sfc-eigo-kakomon', task: 'SFC英語・過去問演習' },
  { day: 2, subject: 'essay', bookId: 'sfc-shoronbun', task: '小論文・設問分析' },
  { day: 3, subject: 'english', bookId: 'sfc-eigo-kakomon', task: 'SFC英語・解説と復習' },
  { day: 4, subject: 'essay', bookId: 'sfc-shoronbun', task: '小論文・答案構成' },
  { day: 5, subject: 'english', bookId: 'sfc-eigo-kakomon', task: 'SFC英語・時間制限付き演習' },
  { day: 6, subject: 'essay', bookId: 'sfc-shoronbun', task: '小論文・答案作成と見直し' },
]

export type PastExamPeriodGoal = {
  start: string
  end: string
  label: string
  goals: string[]
}

export const PAST_EXAM_PERIOD_GOALS: PastExamPeriodGoal[] = [
  {
    start: '2027-08-01',
    end: '2027-09-30',
    label: '8〜9月',
    goals: ['過去問の出題傾向を把握', '現時点の弱点を分析', '小論文の設問分析と答案構成に慣れる'],
  },
  {
    start: '2027-10-01',
    end: '2027-11-30',
    label: '10〜11月',
    goals: ['英語の時間制限付き演習を増やす', '小論文の答案を実際に書く', '間違いの原因を記録する'],
  },
  {
    start: '2027-12-01',
    end: '2028-01-31',
    label: '12月〜1月',
    goals: ['本番を意識した演習', '苦手分野の重点復習', '英語と小論文の時間配分を改善する'],
  },
  {
    start: '2028-02-01',
    end: '2028-02-05',
    label: '2/1〜2/5',
    goals: ['新しい参考書には手を出さない', '既習範囲と過去問の間違いを確認する', '無理な詰め込みを行わない'],
  },
]
