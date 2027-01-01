import { useEffect, useState } from 'react'
import CoverImage from './CoverImage'
import type { PlanGoalStatus, StudyGoalCard as StudyGoalCardData } from '../lib/annualPlan'

type Props = {
  card: StudyGoalCardData
  onRecordPages?: (pages: number) => Promise<void>
  onRecordUnits?: () => Promise<void>
  onRecordPastExam?: () => Promise<void>
  disabled?: boolean
}

const STATUS_LABEL: Record<PlanGoalStatus, string> = {
  done: '完了',
  not_started: '開始前',
  overdue: '期限超過',
  rest: '予備日',
  behind: '遅延',
  caution: '要注意',
  on_track: '順調',
}

export default function StudyGoalCard({
  card,
  onRecordPages,
  onRecordUnits,
  onRecordPastExam,
  disabled = false,
}: Props) {
  const prefix = `goal-card-${card.role}`
  const [pagesInput, setPagesInput] = useState(() =>
    String(Math.max(1, card.todayRemaining ?? 0)),
  )
  const [busy, setBusy] = useState(false)

  // 記録後の再計算で残り目標が変わったら、入力の既定値を追随させる。
  useEffect(() => {
    setPagesInput(String(Math.max(1, card.todayRemaining ?? 0)))
  }, [card.planId, card.todayRemaining])

  const run = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
    } finally {
      setBusy(false)
    }
  }

  const isPages = card.tracking === 'pages' && card.role !== 'leap'
  const unitSuffix = card.tracking === 'pages' ? 'ページ' : card.unitLabel

  const targetText =
    card.role === 'leap'
      ? '既存のLEAP専用時間で継続'
      : card.todayTarget === null
        ? '—'
        : `${card.todayTarget}${unitSuffix}`

  const doneText = card.total !== null ? `${card.done} / ${card.total}` : `${card.done}回`
  const todayDoneText = `${card.doneToday}${unitSuffix}`
  const remainingText =
    card.todayRemaining === null ? '—' : `${card.todayRemaining}${unitSuffix}`
  const overallRemainingText =
    card.remaining === null ? '未設定' : `${card.remaining}${unitSuffix}`
  const daysLeftText =
    card.daysLeftToDeadline === null
      ? '—'
      : card.daysLeftToDeadline < 0
        ? `${-card.daysLeftToDeadline}日超過`
        : `${card.daysLeftToDeadline}日`

  const pagesDisabled = disabled || busy || !onRecordPages || card.todayRemaining === 0 || card.todayRemaining === null

  const handleRecordPages = () => {
    const pages = Number(pagesInput)
    if (!Number.isInteger(pages) || pages <= 0 || !onRecordPages) return
    void run(() => onRecordPages(pages))
  }

  return (
    <section
      data-testid={prefix}
      style={{
        padding: '10px 12px',
        marginBottom: 8,
        border: '1px solid var(--border)',
        borderRadius: 8,
        background: 'var(--surface)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <CoverImage src={card.coverUrl ?? null} width={48} height={68} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700 }}>
            <span data-testid={`${prefix}-title`}>{card.title}</span>{' '}
            <span
              data-testid={`${prefix}-status`}
              style={{
                display: 'inline-block',
                fontSize: 12,
                fontWeight: 700,
                lineHeight: '18px',
                padding: '0 8px',
                borderRadius: 999,
                color: 'var(--accent)',
                border: '1px solid var(--accent)',
              }}
            >
              {STATUS_LABEL[card.status]}
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>
            今日の目標: <span data-testid={`${prefix}-target`}>{targetText}</span>
            {' / '}
            範囲: <span data-testid={`${prefix}-range`}>{card.todayRangeLabel ?? '—'}</span>
          </div>
          {card.behindAmount > 0 && (
            <div style={{ fontSize: 12, color: '#b91c1c', marginTop: 2 }}>
              遅れ量:{' '}
              <span data-testid={`${prefix}-behind`}>
                {card.behindAmount}
                {unitSuffix}
              </span>
            </div>
          )}
        </div>
      </div>

      {card.workItems.length > 0 && (
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12 }}>
          {card.workItems.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}

      <progress
        data-testid={`${prefix}-progress`}
        value={card.total !== null ? card.done : 0}
        max={card.total !== null && card.total > 0 ? card.total : 1}
        aria-label={`${card.progressPct}%`}
        style={{ width: '100%', marginTop: 8 }}
      />

      <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 6 }}>
        <div>
          現在までの進捗: <span data-testid={`${prefix}-done`}>{doneText}</span>
        </div>
        <div>
          今日の達成数: <span data-testid={`${prefix}-today-done`}>{todayDoneText}</span>
        </div>
        <div>
          今日の残り目標: <span data-testid={`${prefix}-remaining`}>{remainingText}</span>
        </div>
        <div>
          全体の残り: <span data-testid={`${prefix}-overall-remaining`}>{overallRemainingText}</span>
        </div>
        <div>
          予定終了日: <span data-testid={`${prefix}-planned-end`}>{card.plannedEndDate}</span>
          {' / '}
          登録上の最終期限:{' '}
          <span data-testid={`${prefix}-deadline`}>{card.originalDeadline ?? '未登録'}</span>
          {' / '}
          残日数: <span data-testid={`${prefix}-days-left`}>{daysLeftText}</span>
        </div>
      </div>

      {card.warnings.length > 0 && (
        <div data-testid={`${prefix}-warnings`} style={{ fontSize: 12, color: '#b91c1c', marginTop: 6 }}>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {card.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {isPages && (
        <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
          <input
            data-testid="goal-card-pages-input"
            aria-label="今日のページ数"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={pagesInput}
            disabled={pagesDisabled}
            onChange={(e) => setPagesInput(e.target.value)}
            style={{ flex: 1, minWidth: 96, minHeight: 44, fontSize: 16 }}
          />
          <button
            data-testid="goal-card-pages-record"
            type="button"
            disabled={pagesDisabled}
            onClick={handleRecordPages}
            style={{ minHeight: 44, padding: '0 16px' }}
          >
            記録
          </button>
        </div>
      )}

      {card.role !== 'leap' &&
        card.role !== 'past-exam' &&
        card.tracking === 'units' &&
        card.todayUnitNumbers.length > 0 && (
          <button
            data-testid="goal-card-units-record"
            type="button"
            disabled={disabled || busy || !onRecordUnits}
            onClick={() => {
              if (!onRecordUnits) return
              void run(onRecordUnits)
            }}
            style={{ minHeight: 44, padding: '0 16px', marginTop: 8 }}
          >
            今日の分を記録
          </button>
        )}

      {card.role === 'past-exam' && (card.todayRemaining ?? 0) > 0 && (
        <button
          data-testid="goal-card-past-exam-record"
          type="button"
          disabled={disabled || busy || !onRecordPastExam}
          onClick={() => {
            if (!onRecordPastExam) return
            void run(onRecordPastExam)
          }}
          style={{ minHeight: 44, padding: '0 16px', marginTop: 8 }}
        >
          1回分を記録
        </button>
      )}
    </section>
  )
}
