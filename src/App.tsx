import { useState, useEffect } from 'react'
import HomeScreen from './screens/HomeScreen'
import BookDetailScreen from './screens/BookDetailScreen'
import BookFormScreen from './screens/BookFormScreen'
import SettingsScreen from './screens/SettingsScreen'
import PlanScreen from './screens/PlanScreen'
import TodayPlanScreen from './screens/TodayPlanScreen'
import RebalanceScreen from './screens/RebalanceScreen'
import ChatScreen from './screens/ChatScreen'
import HistoryScreen from './screens/HistoryScreen'
import FocusPeriodScreen from './screens/FocusPeriodScreen'
import SchoolScreen from './screens/SchoolScreen'
import JapanMatchScreen from './screens/JapanMatchScreen'
import RankingScreen from './screens/RankingScreen'
import MyPageScreen from './screens/MyPageScreen'
import BreakdownScreen from './screens/BreakdownScreen'
import PenaltyScreen from './screens/PenaltyScreen'
import AnnualPlanScreen from './screens/AnnualPlanScreen'
import FlightBoardScreen from './flightBoard/FlightBoardScreen'
import { useBooks } from './hooks/useBooks'
import { listAvailability, prunePastOverrides } from './data/dayplanStore'
import { todayStr, formatDate } from './lib/progress'
import { getNotifySettings } from './lib/notify'
import { buildSlotsPayload } from './lib/slotNotify'
import { publishSlotsOnce, syncSlotSchedules } from './lib/slotsPublish'
import { slotsForDate } from './lib/dayplan'
import { takeAutoSnapshotIfNeeded } from './data/autoBackup'
import { autoForfeitPastSlots } from './data/seasonStore'
import { db } from './db/database'
import { loadFocusPeriods, selectedBookIds } from './data/focusPeriods'
import { evaluateRecentDays, maybeNotifyYesterdayMiss } from './lib/penaltyEvaluate'
import {
  syncAnnualPlanRevisionOnce,
  syncAnnualPlanScheduleOnce,
  syncRemainingScheduleOnce,
} from './lib/annualPlanSync'
import './styles.css'

type Route =
  | { name: 'home' }
  | { name: 'today' }
  | { name: 'detail'; bookId: string }
  | { name: 'add' }
  | { name: 'edit'; bookId: string }
  | { name: 'rebalance'; bookId: string }
  | { name: 'settings' }
  | { name: 'plan' }
  | { name: 'ai' }
  | { name: 'ai-history' }
  | { name: 'focus' }
  | { name: 'school' }
  | { name: 'japan' }
  | { name: 'ranking' }
  | { name: 'mypage' }
  | { name: 'breakdown' }
  | { name: 'penalty' }
  | { name: 'annual-plan' }
  | { name: 'flight-board' }

export default function App() {
  const { books, refresh } = useBooks()
  // Phase 25: SFC map modes (?sfcmap=aerial / firstperson / final25d etc.) are
  // linked directly; open the ranking RPG screen when such a query is present.
  const [route, setRoute] = useState<Route>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      const sfcmap = params.get('sfcmap')
      if (sfcmap === 'aerial' || sfcmap === 'firstperson' || (sfcmap === 'final25d' && params.get('bridge') === '1')) {
        return { name: 'ranking' }
      }
    }
    return { name: 'home' }
  })

  // 年間計画同期が終わるまで本体を描画しない（各画面が同期後の値を読むため）
  const [ready, setReady] = useState(false)

  // 起動時に過去日の「当日上書き」を、ユーザーが画面を見る前にバックグラウンドで削除する
  useEffect(() => {
    void prunePastOverrides(todayStr())
  }, [])

  // 起動時に日またぎの未確定・book付き枠を自動敗戦にする（prunePastOverrides の隣）。
  // カットオフは実日付 todayStr()。冪等なので二重実行安全（TodayPlanScreen 側と重複しても無害）。
  useEffect(() => {
    if (books.length === 0) return
    void listAvailability().then((availability) => {
      try {
        autoForfeitPastSlots(todayStr(), availability, books)
      } catch {
        // 敗戦確定の失敗で起動を壊さない
      }
    })
  }, [books])

  // 起動時に1日1回だけ自動バックアップを取る（ボタン操作なし）
  // 年間計画同期の完了後（ready）に取る。同期前の状態をその日の自動保存にしないため。
  useEffect(() => {
    if (!ready) return
    void takeAutoSnapshotIfNeeded().catch(() => {})
  }, [ready])

  // 起動時に年間計画の日付を保存済み本・スケジュールへ一度だけ同期し、完了後に本体を描画する。
  // 失敗しても描画を継続する（同期の失敗で起動を壊さない）。
  useEffect(() => {
    void (async () => {
      try {
        await syncAnnualPlanScheduleOnce()
        await syncRemainingScheduleOnce()
        await syncAnnualPlanRevisionOnce()
      } catch {
        // 同期の失敗で起動を壊さない
      } finally {
        setReady(true)
      }
    })()
  }, [])

  // 起動時にその日から3日分の開始予定を登録・予約投稿する。「今日の計画」を開かなくても
  // 開始20分前の通知が届くようにする。同じ予約IDの再送は置換になるため、
  // アプリを開くたび・複数端末でも二重送信しない。ntfyの予約上限が3日のため3日分。
  useEffect(() => {
    const notify = getNotifySettings()
    if (!notify.enabled || !notify.topic.trim()) return
    void listAvailability().then((availability) => {
      const base = new Date()
      for (let offset = 0; offset < 3; offset++) {
        const d = new Date(base)
        d.setDate(d.getDate() + offset)
        const date = formatDate(d)
        const payload = buildSlotsPayload(date, slotsForDate(availability, date), [], books)
        if (offset === 0) void publishSlotsOnce(notify.topic, payload)
        void syncSlotSchedules(notify.topic, payload)
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 起動時に直近7日を走査して罰を評価し、前日サボりを通知する（罰ルートは維持）。
  // 評価は idempotent put、通知は1日1回dedup。失敗しても起動を壊さない。
  // 年間計画同期の完了後（ready）に評価する。同期前の日付で評価して誤った罰・通知を出さないため。
  useEffect(() => {
    if (!ready) return
    void (async () => {
      try {
        const today = todayStr()
        const [availability, books, records, cycleRecords] = await Promise.all([
          listAvailability(),
          db.books.toArray(),
          db.records.toArray(),
          db.cycleRecords.toArray(),
        ])
        await evaluateRecentDays(today, 7, {
          books,
          records,
          cycleRecords,
          availability,
          focusIds: selectedBookIds(loadFocusPeriods(), today, books),
        })
        await maybeNotifyYesterdayMiss(today)
      } catch {
        // 評価・通知の失敗で起動を壊さない
      }
    })()
  }, [ready])

  useEffect(() => {
    if (route.name === 'edit') {
      void refresh()
    }
  }, [route, refresh])

  // SPAでは画面遷移してもスクロール位置が残るため、遷移時は先頭から表示する
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route.name])

  const editBook = route.name === 'edit' ? books.find((b) => b.id === route.bookId) : undefined

  if (!ready) {
    return <div />
  }

  return (
    <>
      <header className="app-header">
        <span className="app-title">スケジュール管理</span>
        <button
          type="button"
          data-testid="open-flight-board"
          onClick={() => setRoute({ name: 'flight-board' })}
        >
          羽田 LIVE BOARD
        </button>
      </header>
      <main>
        {route.name === 'home' && (
          <HomeScreen onOpenBook={(id) => setRoute({ name: 'detail', bookId: id })} onRanking={() => setRoute({ name: 'ranking' })} onMyPage={() => setRoute({ name: 'mypage' })} onSchool={() => setRoute({ name: 'school' })} onPenalty={() => setRoute({ name: 'penalty' })} onOpenAnnualPlan={() => setRoute({ name: 'annual-plan' })} />
        )}
        {route.name === 'detail' && (
          <BookDetailScreen
            bookId={route.bookId}
            onBack={() => setRoute({ name: 'home' })}
            onEdit={(id) => setRoute({ name: 'edit', bookId: id })}
          />
        )}
        {route.name === 'edit' && editBook && (
          <BookFormScreen
            key={editBook.id}
            book={editBook}
            onDone={() => setRoute({ name: 'home' })}
            onRebalance={(bookId) => setRoute({ name: 'rebalance', bookId })}
          />
        )}
        {route.name === 'rebalance' && (
          <RebalanceScreen
            bookId={route.bookId}
            onBack={() => setRoute({ name: 'home' })}
            onSchedule={() => setRoute({ name: 'today' })}
          />
        )}
        {route.name === 'add' && (
          <BookFormScreen book={null} onDone={() => setRoute({ name: 'home' })} />
        )}
        {route.name === 'settings' && <SettingsScreen onDone={() => setRoute({ name: 'home' })} />}
        {route.name === 'ai' && (
          <ChatScreen onBack={() => setRoute({ name: 'home' })} onHistory={() => setRoute({ name: 'ai-history' })} />
        )}
        {route.name === 'ai-history' && <HistoryScreen onBack={() => setRoute({ name: 'ai' })} />}
        {route.name === 'focus' && <FocusPeriodScreen onBack={() => setRoute({ name: 'home' })} />}
        {route.name === 'plan' && <PlanScreen onDone={() => setRoute({ name: 'home' })} onFocus={() => setRoute({ name: 'focus' })} onJapan={() => setRoute({ name: 'japan' })} />}
        {route.name === 'today' && (
          <TodayPlanScreen
            onBack={() => setRoute({ name: 'home' })}
            onSettings={() => setRoute({ name: 'plan' })}
            onRebalance={(bookId) => setRoute({ name: 'rebalance', bookId })}
            onPenalty={() => setRoute({ name: 'penalty' })}
          />
        )}
        {route.name === 'school' && (
          <SchoolScreen onBack={() => setRoute({ name: 'home' })} />
        )}
        {route.name === 'japan' && (
          <JapanMatchScreen onBack={() => setRoute({ name: 'plan' })} />
        )}
        {route.name === 'ranking' && (
          <RankingScreen onBack={() => setRoute({ name: 'home' })} onOpenStage={(r) => setRoute(r.name === 'today' ? { name: 'today' } : { name: 'detail', bookId: r.bookId })} />
        )}
        {route.name === 'mypage' && (
          <MyPageScreen onBack={() => setRoute({ name: 'home' })} onRanking={() => setRoute({ name: 'ranking' })} onBreakdown={() => setRoute({ name: 'breakdown' })} />
        )}
        {route.name === 'breakdown' && (
          <BreakdownScreen onBack={() => setRoute({ name: 'mypage' })} />
        )}
        {route.name === 'penalty' && (
          <PenaltyScreen onBack={() => setRoute({ name: 'today' })} />
        )}
        {route.name === 'annual-plan' && (
          <AnnualPlanScreen onBack={() => setRoute({ name: 'home' })} />
        )}
        {route.name === 'flight-board' && (
          <FlightBoardScreen onBack={() => setRoute({ name: 'home' })} />
        )}
      </main>
      <footer className="app-footer">
        {route.name === 'home' && (
          <>
            <button data-testid="nav-today" onClick={() => setRoute({ name: 'today' })}>
              今日の計画
            </button>
            <button data-testid="nav-plan" onClick={() => setRoute({ name: 'plan' })}>
              スケジュールで参考書を追加
            </button>
            <button data-testid="nav-ai" onClick={() => setRoute({ name: 'ai' })}>
              調整AI
            </button>
            <button data-testid="nav-add" onClick={() => setRoute({ name: 'add' })}>
              ＋ 参考書を追加
            </button>
          </>
        )}
        {route.name !== 'home' && (
          <button data-testid="nav-home" onClick={() => setRoute({ name: 'home' })}>
            ホーム
          </button>
        )}
        {route.name !== 'settings' && (
          <button data-testid="nav-settings" onClick={() => setRoute({ name: 'settings' })}>
            設定
          </button>
        )}
      </footer>
    </>
  )
}