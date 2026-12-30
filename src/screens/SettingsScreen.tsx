import { useEffect, useRef, useState } from 'react'
import { backupValidationError, exportBackup, importBackup, validateBackup } from '../db/backup'
import { loadAutoSnapshot, restoreAutoSnapshot, type AutoSnapshot } from '../data/autoBackup'
import { formatDate, formatJaDate } from '../lib/progress'
import { getBooksApiKey, setBooksApiKey } from '../api/googleBooks'
import {
  getNotifySettings,
  setNotifySettings,
  publishPush,
} from '../lib/notify'
import { getAiSettings, setAiSettings, chatWithModel, pingEndpoint, isSafeAiEndpoint, GEMINI_COMPAT_ENDPOINT, GEMINI_EXAMPLE_MODEL, OPENROUTER_ENDPOINT, OPENROUTER_EXAMPLE_MODEL, GROQ_ENDPOINT, GROQ_EXAMPLE_MODEL, DEFAULT_ENDPOINT } from '../lib/ai'
import { listProfiles, getPreferredProfile, setPreferredProfile, saveProfileApiKey, migrateLegacySettings } from '../lib/aiProfiles'
import { loadProfile, saveProfile, type PlayMode } from '../data/profileStore'

type Props = {
  onDone: () => void
}

const presetOf = (endpoint: string) =>
  endpoint === GEMINI_COMPAT_ENDPOINT
    ? 'gemini'
    : endpoint === OPENROUTER_ENDPOINT
      ? 'openrouter'
      : endpoint === GROQ_ENDPOINT
        ? 'groq'
        : 'openai'

export default function SettingsScreen({ onDone }: Props) {
  const [result, setResult] = useState<string | null>(null)
  const [apiKey, setApiKey] = useState(getBooksApiKey())
  const [ntfyTopic, setNtfyTopic] = useState(getNotifySettings().topic)
  const [ntfyEnabled, setNtfyEnabled] = useState(getNotifySettings().enabled)
  const [ntfyTestResult, setNtfyTestResult] = useState<string | null>(null)
  const [aiEndpoint, setAiEndpoint] = useState(getAiSettings().endpoint)
  const [aiApiKey, setAiApiKey] = useState(getAiSettings().apiKey)
  const [aiModel, setAiModel] = useState(getAiSettings().model)
  const [aiTestResult, setAiTestResult] = useState<string | null>(null)
  const [aiTesting, setAiTesting] = useState(false)
  const [aiPingResult, setAiPingResult] = useState<string | null>(null)
  const [aiPinging, setAiPinging] = useState(false)
  const [editingGoogle, setEditingGoogle] = useState(false)
  const [editingNtfy, setEditingNtfy] = useState(false)
  const [editingAi, setEditingAi] = useState(false)
  const [aiPreset, setAiPreset] = useState(() => presetOf(getAiSettings().endpoint))
  const [profiles, setProfiles] = useState(() => { migrateLegacySettings(); return listProfiles() })
  const [preferredId, setPreferredId] = useState(() => getPreferredProfile().id)
  const [profileKeys, setProfileKeys] = useState<Record<string, string>>(() => Object.fromEntries(listProfiles().map((p) => [p.id, p.apiKey])))
  const [profileKeyResult, setProfileKeyResult] = useState<string | null>(null)
  const [autoSnapshot, setAutoSnapshot] = useState<AutoSnapshot | null>(null)
  const [playMode, setPlayMode] = useState<PlayMode>(() => loadProfile().playMode)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const snap = await loadAutoSnapshot()
      if (!cancelled) setAutoSnapshot(snap ?? null)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const handleExport = async () => {
    const data = await exportBackup()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `schedule-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => {
      if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
    }, 1000)
    setResult('書き出しました')
  }

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return
    setResult(null)
    try {
      if (file.size > 2 * 1024 * 1024) {
        setResult('読み込み失敗: ファイルが大きすぎます（2MBまで）')
        return
      }
      const text = await file.text()
      const parsed: unknown = JSON.parse(text)
      if (!validateBackup(parsed)) {
        const reason = backupValidationError(parsed)
        setResult(`読み込み失敗: 不正なバックアップデータです${reason ? `（${reason}）` : ''}`)
        return
      }
      if (!window.confirm('バックアップから復元しますか？現在のデータは上書きされます。')) return
      const { books, records } = await importBackup(parsed)
      setResult(`読み込みました（参考書 ${books} 冊 / 進捗 ${records} 件）`)
    } catch {
      setResult('読み込み失敗: ファイルを開けませんでした')
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const handleSaveApiKey = () => {
    setBooksApiKey(apiKey)
    setResult('Google Books APIキーを保存しました')
    setEditingGoogle(false)
  }

  const handleCancelGoogle = () => {
    setApiKey(getBooksApiKey())
    setEditingGoogle(false)
  }

  const handleSaveNtfy = () => {
    setNotifySettings({ enabled: ntfyEnabled, topic: ntfyTopic })
    setNtfyTestResult(null)
    setResult('リマインダー通知の設定を保存しました')
    setEditingNtfy(false)
  }

  const handleCancelNtfy = () => {
    const saved = getNotifySettings()
    setNtfyTopic(saved.topic)
    setNtfyEnabled(saved.enabled)
    setNtfyTestResult(null)
    setEditingNtfy(false)
  }

  const handleTestNtfy = async () => {
    const topic = ntfyTopic.trim()
    if (!topic) {
      setNtfyTestResult('トピックを入力してください')
      return
    }
    const result = await publishPush(topic, 'テスト通知です（参考書スケジュール管理）')
    setNtfyTestResult(
      result.ok
        ? 'テスト通知を送信しました'
        : result.reason === 'network'
          ? '送信に失敗しました（ネットワークでntfy.shに届きませんでした。インターネット接続を確認してください）'
          : `送信に失敗しました（ntfy.sh が HTTP ${result.status ?? '?'} を返しました。トピック名を確認してください）`,
    )
  }

  const handleRestoreAuto = async () => {
    if (!window.confirm('自動バックアップの内容に戻しますか？現在のデータは上書きされます。')) return
    const ok = await restoreAutoSnapshot()
    if (ok) {
      setAutoSnapshot((await loadAutoSnapshot()) ?? null)
      setResult('自動バックアップから復元しました')
    } else {
      setResult('復元できるバックアップがありません')
    }
  }

  const handleExportAuto = async () => {
    const snap = await loadAutoSnapshot()
    if (!snap) {
      setResult('書き出せるバックアップがありません')
      return
    }
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `schedule-backup-${snap.exportedAt.slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => {
      if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
    }, 1000)
    setResult('書き出しました')
  }

  const autoBackupDate = (iso: string) => {
    const d = new Date(iso)
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    return `${formatJaDate(formatDate(d))} ${hh}:${mm}`
  }

  const handleSaveProfileKey = (id: string) => {
    saveProfileApiKey(id, (profileKeys[id] ?? '').trim())
    setProfiles(listProfiles())
    setProfileKeys(Object.fromEntries(listProfiles().map((p) => [p.id, p.apiKey])))
    const label = listProfiles().find((p) => p.id === id)?.label ?? id
    setProfileKeyResult(`${label}のAPIキーを保存しました`)
  }

  const handleSaveAi = () => {
    if (!isSafeAiEndpoint(aiEndpoint.trim())) {
      if (
        !window.confirm(
          'httpなど安全でないエンドポイントにはAPIキーを送信しません。保存しますか？（送信時にブロックされます）',
        )
      )
        return
    }
    setAiSettings({ endpoint: aiEndpoint, apiKey: aiApiKey, model: aiModel })
    {
      const hit = listProfiles().find((p) => p.endpoint === aiEndpoint.trim())
      if (hit) saveProfileApiKey(hit.id, aiApiKey.trim(), aiModel.trim() || undefined)
      else saveProfileApiKey('custom', aiApiKey.trim(), aiModel.trim() || undefined)
      setProfiles(listProfiles())
      setProfileKeys(Object.fromEntries(listProfiles().map((p) => [p.id, p.apiKey])))
    }
    setResult('調整AIの設定を保存しました')
    setPreferredProfile(preferredId)
    setEditingAi(false)
  }

  const handleCancelAi = () => {
    const saved = getAiSettings()
    setAiEndpoint(saved.endpoint)
    setAiApiKey(saved.apiKey)
    setAiModel(saved.model)
    setAiPreset(presetOf(saved.endpoint))
    setPreferredId(getPreferredProfile().id)
    setProfiles(listProfiles())
    setProfileKeys(Object.fromEntries(listProfiles().map((p) => [p.id, p.apiKey])))
    setAiTestResult(null)
    setAiPingResult(null)
    setProfileKeyResult(null)
    setEditingAi(false)
  }

  const handleTestAi = async () => {
    const endpoint = aiEndpoint.trim()
    const apiKey = aiApiKey.trim()
    const model = aiModel.trim()
    if (!endpoint || !apiKey || !model) {
      setAiTestResult('エンドポイント・APIキー・モデル名を入力してください')
      return
    }
    setAiTesting(true)
    setAiTestResult(null)
    const res = await chatWithModel(
      { endpoint, apiKey, model },
      '接続テスト用のシステムプロンプトです。',
      [{ role: 'user', content: '接続テスト' }],
      { timeoutMs: 20000 },
    )
    setAiTesting(false)
    if (res.ok) {
      setAiTestResult('接続テスト成功：オンラインAIに接続できました')
    } else if (res.reason === 'timeout') {
      setAiTestResult(`接続テスト失敗：タイムアウトしました（高精度モデルは時間がかかります）${res.detail ? `［${res.detail}］` : ''}`)
    } else if (res.reason === 'http') {
      setAiTestResult(`接続テスト失敗：HTTP ${res.status ?? '?'}（APIキー・モデル名を確認してください）${res.detail ? `［${res.detail}］` : ''}`)
    } else {
      setAiTestResult(`接続テスト失敗：ネットワークに届きませんでした（WiFi・モバイル回線を確認してください）${res.detail ? `［${res.detail}］` : ''}`)
    }
  }

  const handlePingAi = async () => {
    const endpoint = aiEndpoint.trim()
    if (!endpoint) {
      setAiPingResult('エンドポイントURLを入力してください')
      return
    }
    setAiPinging(true)
    setAiPingResult(null)
    const res = await pingEndpoint(endpoint)
    setAiPinging(false)
    if (res.reachable) {
      setAiPingResult('到達OK：エンドポイントに届きました。問題はAPIキー・モデル名です')
    } else {
      setAiPingResult('到達NG：この回線では届きません。WiFiオフ（モバイル回線）等で試してください')
    }
  }

  return (
    <div style={{ padding: 16 }}>
      <h1 style={{ fontSize: 20 }}>設定</h1>
      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 16 }}>楽しみ方</h2>
        <p style={{ fontSize: 13, color: 'var(--text-dim)' }}>
          記録の手間は変わりません（1日の勉強1回分でリーグもRPGも同時に進みます）。表示だけ切り替えます。
        </p>
        <label htmlFor="play-mode">表示モード</label>
        <select
          id="play-mode"
          data-testid="play-mode"
          value={playMode}
          onChange={(e) => {
            const v = e.target.value as PlayMode
            setPlayMode(v)
            saveProfile({ ...loadProfile(), playMode: v })
            setResult('楽しみ方を保存しました')
          }}
        >
          <option value="league">リーグのみ</option>
          <option value="rpg">RPGのみ</option>
          <option value="both">両方</option>
        </select>
      </section>
      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 16 }}>Google Books 検索</h2>
        <p style={{ fontSize: 13, color: 'var(--text-dim)' }}>
          Google Booksで参考書を検索するためのAPIキー。発行方法は docs/usage.md を参照してください。APIキーはこの端末のlocalStorageに平文で保存されます。共有PCでは設定後に削除してください。
        </p>
        <label htmlFor="google-books-api-key">APIキー（任意）</label>
        <input
          id="google-books-api-key"
          data-testid="google-books-api-key"
          type="password"
          value={apiKey}
          disabled={!editingGoogle}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="AIza...（未設定なら空のまま）"
          autoComplete="off"
        />
        {!editingGoogle ? (
          <button data-testid="edit-google-books" type="button" onClick={() => setEditingGoogle(true)}>
            編集
          </button>
        ) : (
          <>
            <button data-testid="save-google-books-api-key" type="button" onClick={handleSaveApiKey}>
              APIキーを保存
            </button>
            <button data-testid="cancel-google-books" type="button" onClick={handleCancelGoogle}>
              キャンセル
            </button>
          </>
        )}
      </section>
      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 16 }}>リマインダー通知（Push）</h2>
        <p style={{ fontSize: 13, color: 'var(--text-dim)' }}>
          空き時間の開始20分前に「学習が20分後に始まります」の通知を送ります。アプリを開いたときにその日の通知を予約投稿し、閉じていても開始20分前にお知らせします（内容が変わった枠だけ送り直し、なくなった枠は取り消すため、同じ時間に重複して届きません）。
          届くには次の2つが必要です: (1)ここに入力するトピックとスマホで購読するトピックを同じにする、
          (2)スマホに ntfy の受信アプリを入れてそのトピックを購読する。
          その日の時間帯を使うには3日に一度は開いてください（開いたときに3日分の開始予定を登録・予約します。3日以上開かない日が続くと予約が切れます）。
          トピックは例:
          my-schedule3 のような文字列です(アドレス欄をコピーした場合もそのまま入力できます)。テスト通知は
          ntfy.sh へ直接送信するため、ネットワークから ntfy.sh
          に繋がらない環境では失敗します。トピック名を知っている人は誰でも購読・投稿できます。推測されにくい長い文字列を使い、学習予定（時間帯・書籍名）が ntfy.sh に平文送信されることに同意の上ご利用ください。
        </p>
        <label htmlFor="ntfy-topic">トピック名</label>
        <input
          id="ntfy-topic"
          data-testid="ntfy-topic"
          type="text"
          value={ntfyTopic}
          disabled={!editingNtfy}
          onChange={(e) => setNtfyTopic(e.target.value)}
          placeholder="例: my-study-reminder"
          autoComplete="off"
        />
        {editingNtfy && (
          <button
            data-testid="ntfy-generate"
            type="button"
            onClick={() => {
              const hex = crypto.randomUUID().replace(/-/g, '').slice(0, 32)
              setNtfyTopic(`my-study-${hex}`)
            }}
          >
            ランダム生成
          </button>
        )}
        <div>
          <label htmlFor="ntfy-enabled">通知を有効にする</label>
          <input
            id="ntfy-enabled"
            data-testid="ntfy-enabled"
            type="checkbox"
            checked={ntfyEnabled}
            disabled={!editingNtfy}
            onChange={(e) => setNtfyEnabled(e.target.checked)}
          />
        </div>
        {!editingNtfy ? (
          <button data-testid="edit-ntfy" type="button" onClick={() => setEditingNtfy(true)}>
            編集
          </button>
        ) : (
          <>
            <button data-testid="ntfy-save" type="button" onClick={handleSaveNtfy}>
              設定を保存
            </button>
            <button data-testid="cancel-ntfy" type="button" onClick={handleCancelNtfy}>
              キャンセル
            </button>
          </>
        )}
        <button data-testid="ntfy-test" type="button" onClick={() => void handleTestNtfy()}>
          テスト通知を送る
        </button>
        {ntfyTestResult && (
          <p data-testid="ntfy-result" style={{ color: 'var(--accent-strong)' }}>
            {ntfyTestResult}
          </p>
        )}
      </section>
      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 16 }}>調整AI（オンライン）</h2>
        <label htmlFor="ai-preset">プリセット</label>
        <select
          id="ai-preset"
          data-testid="ai-preset"
          value={aiPreset}
          disabled={!editingAi}
          onChange={(e) => {
            const value = e.target.value
            setAiPreset(value)
            if (value === 'gemini') {
              setAiEndpoint(GEMINI_COMPAT_ENDPOINT)
              setAiModel(GEMINI_EXAMPLE_MODEL)
            } else if (value === 'openrouter') {
              setAiEndpoint(OPENROUTER_ENDPOINT)
              setAiModel(OPENROUTER_EXAMPLE_MODEL)
            } else if (value === 'groq') {
              setAiEndpoint(GROQ_ENDPOINT)
              setAiModel(GROQ_EXAMPLE_MODEL)
            } else {
              setAiEndpoint(DEFAULT_ENDPOINT)
            }
          }}
        >
          <option value="openai">OpenAI本家</option>
          <option value="gemini">Gemini無料枠（OpenAI互換）</option>
          <option value="openrouter">OpenRouter無料モデル（登録のみ）</option>
          <option value="groq">Groq無料枠（登録のみ・高速）</option>
        </select>
        <div data-testid="preferred-ai">
          <p style={{ fontSize: 13, fontWeight: 700, margin: '0 0 4px' }}>いつも使うAI</p>
          {profiles.filter((p) => p.id !== 'custom').map((p) => {
            const selectedAi = preferredId === p.id
            return (
              <label
                key={p.id}
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  border: `1px solid ${selectedAi ? 'var(--accent-strong)' : 'var(--border)'}`,
                  borderRadius: 8,
                  padding: '10px 8px',
                  marginBottom: 8,
                  background: selectedAi ? 'var(--surface-2)' : undefined,
                  fontSize: 15,
                  color: 'var(--text)',
                }}
              >
                <input
                  type="radio"
                  name="preferred-ai"
                  checked={selectedAi}
                  disabled={!editingAi}
                  onChange={() => { setPreferredId(p.id) }}
                  style={{ width: 'auto', minHeight: 'auto', margin: 0 }}
                />
                <span>
                  {p.label}
                  <span style={{ color: 'var(--text-dim)', fontSize: 13 }}>（{p.model}）</span>
                </span>
              </label>
            )
          })}
        </div>
        <div>
          <p style={{ fontSize: 13, fontWeight: 700, margin: '12px 0 4px' }}>AIごとのAPIキー</p>
          <p style={{ fontSize: 13, color: 'var(--text-dim)', margin: '0 0 4px' }}>
            使うAIごとに入力してください（未入力のAIは自由文相談に使えません）。
          </p>
          {profiles.filter((p) => p.id !== 'custom').map((p) => (
            <div key={p.id} style={{ marginBottom: 8 }}>
              <label htmlFor={`profile-key-${p.id}`} style={{ fontSize: 14, color: 'var(--text)' }}>
                {p.label}（{p.model}）
              </label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  id={`profile-key-${p.id}`}
                  data-testid={`profile-key-${p.id}`}
                  type="password"
                  value={profileKeys[p.id] ?? ''}
                  disabled={!editingAi}
                  onChange={(e) => setProfileKeys((prev) => ({ ...prev, [p.id]: e.target.value }))}
                  placeholder="未設定"
                  autoComplete="off"
                  style={{ flex: 1, minWidth: 0, margin: 0 }}
                />
                {editingAi && (
                  <button data-testid={`profile-key-save-${p.id}`} type="button" onClick={() => handleSaveProfileKey(p.id)}>
                    保存
                  </button>
                )}
              </div>
            </div>
          ))}
          {profileKeyResult && (
            <p data-testid="profile-key-result" style={{ color: 'var(--accent-strong)' }}>
              {profileKeyResult}
            </p>
          )}
        </div>
        <p data-testid="ai-description" style={{ fontSize: 13, color: 'var(--text-dim)' }}>
          オンラインでの自由文相談に使う高精度AI接続（OpenAI互換API）。WiFi・モバイル回線どちらでも利用可（GBを消費します。1回数KB〜数十KB程度）。未設定でもオフラインの内蔵AI（定型文＋自動提案）は動きます。期限は変更されません。APIキーはこの端末内だけに保存されます。高精度モデルは応答が遅く料金・GBが増えます（軽量例: gpt-4o-mini／高精度例: gpt-4o）。無料枠はGoogle AI Studioで無料キーを作成し、モデル名は一覧で確認してください。無料枠は回数制限があります。プロジェクト作成でつまずく場合はOpenRouterの無料登録（キー発行のみ・`:free`モデル）が簡単です。APIキー・モデル名・相談内容（書籍名・残ページ・時間割・自由文）は選択したAI事業者のエンドポイントに送信されます。共有端末では保存しないでください。httpのエンドポイントには送信しません。
        </p>
        <label htmlFor="ai-endpoint">エンドポイントURL</label>
        <input
          id="ai-endpoint"
          data-testid="ai-endpoint"
          type="text"
          value={aiEndpoint}
          disabled={!editingAi}
          onChange={(e) => setAiEndpoint(e.target.value)}
          autoComplete="off"
        />
        <label htmlFor="ai-api-key">APIキー</label>
        <input
          id="ai-api-key"
          data-testid="ai-api-key"
          type="password"
          value={aiApiKey}
          disabled={!editingAi}
          onChange={(e) => setAiApiKey(e.target.value)}
          placeholder="sk-... / AIza...（無料枠はAIzaから始まるキー）"
          autoComplete="off"
        />
        <label htmlFor="ai-model">モデル名</label>
        <input
          id="ai-model"
          data-testid="ai-model"
          type="text"
          value={aiModel}
          disabled={!editingAi}
          onChange={(e) => setAiModel(e.target.value)}
          placeholder="例: gpt-4o-mini（軽量）/ gpt-4o（高精度）"
          autoComplete="off"
        />
        {!editingAi ? (
          <button data-testid="edit-ai" type="button" onClick={() => setEditingAi(true)}>
            編集
          </button>
        ) : (
          <>
            <button data-testid="ai-save" type="button" onClick={handleSaveAi}>
              設定を保存
            </button>
            <button data-testid="cancel-ai" type="button" onClick={handleCancelAi}>
              キャンセル
            </button>
          </>
        )}
        <button data-testid="ai-test" type="button" onClick={() => void handleTestAi()} disabled={aiTesting}>
          接続テスト
        </button>
        <button data-testid="ai-ping" type="button" onClick={() => void handlePingAi()} disabled={aiPinging}>
          到達確認
        </button>
        {aiTestResult && (
          <p data-testid="ai-test-result" style={{ color: 'var(--accent-strong)' }}>
            {aiTestResult}
          </p>
        )}
        {aiPingResult && (
          <p data-testid="ai-ping-result" style={{ color: 'var(--accent-strong)' }}>
            {aiPingResult}
          </p>
        )}
      </section>
      <section style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 16 }}>自動バックアップ</h2>
        <p style={{ fontSize: 13, color: 'var(--text-dim)' }}>
          起動時に1日1回だけ自動で保存します（常に1件だけ保持）。
        </p>
        {autoSnapshot ? (
          <p data-testid="auto-backup-info">
            {autoBackupDate(autoSnapshot.exportedAt)}・参考書 {autoSnapshot.books.length} 冊
          </p>
        ) : (
          <p data-testid="auto-backup-info" style={{ color: 'var(--text-dim)', fontSize: 13 }}>
            まだありません（次回起動時に保存されます）。
          </p>
        )}
        <button data-testid="auto-backup-restore" type="button" onClick={() => void handleRestoreAuto()} disabled={!autoSnapshot}>
          自動バックアップから復元
        </button>
        <button data-testid="auto-backup-export" type="button" onClick={() => void handleExportAuto()} disabled={!autoSnapshot}>
          ファイルに書き出す
        </button>
      </section>
      <button data-testid="backup-export" type="button" onClick={() => void handleExport()}>
        バックアップを書き出す
      </button>
      <div>
        <label htmlFor="backup-import">バックアップから読み込み</label>
        <input
          id="backup-import"
          data-testid="backup-import"
          type="file"
          accept="application/json,.json"
          ref={fileInputRef}
          onChange={(e) => void handleImportFile(e.target.files?.[0])}
        />
      </div>
      <p>
        <button onClick={onDone}>戻る</button>
      </p>
      {result && (
        <p data-testid="backup-result" style={{ color: 'var(--accent-strong)' }}>
          {result}
        </p>
      )}
    </div>
  )
}