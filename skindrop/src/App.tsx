import { useCallback, useEffect, useMemo, useState } from 'react'

declare const __APP_VERSION__: string
declare global {
  interface Window {
    sd: {
      skins: {
        list: () => Promise<Skin[]>
        create: (p: { name: string; model: 'classic' | 'slim' }) => Promise<Skin>
        remove: (id: string) => Promise<boolean>
      }
      settings: {
        get: () => Promise<{ theme: 'light' | 'dark' }>
        set: (p: { theme?: 'light' | 'dark' }) => Promise<{ theme: 'light' | 'dark' }>
      }
    }
  }
}

type Skin = {
  id: string
  name: string
  model: 'classic' | 'slim'
  createdAt: string
  hue: number
}

const t = (s: string) => s

function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 21 7v10l-9 5-9-5V7l9-5Z" fill="url(#sdg)" />
      <path d="m12 2 9 5-9 5-9-5 9-5Z" fill="#fff" fillOpacity=".9" />
      <defs>
        <linearGradient id="sdg" x1="3" y1="2" x2="21" y2="22">
          <stop stopColor="#f7a8c8" />
          <stop offset="1" stopColor="#d64c86" />
        </linearGradient>
      </defs>
    </svg>
  )
}

/** 皮肤卡片的占位预览：按 64×32 的比例拼一个人形，等真画布做好再替换 */
function SkinPreview({ hue, slim }: { hue: number; slim: boolean }) {
  return (
    <div className={`preview ${slim ? 'slim' : ''}`} style={{ ['--h' as any]: hue }}>
      <div className="figure">
        <div className="head" />
        <div className="row">
          <div className="arm" />
          <div className="body" />
          <div className="arm" />
        </div>
        <div className="row legs">
          <div className="leg" />
          <div className="gap" />
          <div className="leg" />
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [skins, setSkins] = useState<Skin[]>([])
  const [booting, setBooting] = useState(true)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [model, setModel] = useState<'classic' | 'slim'>('classic')
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const push = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2200)
  }, [])

  useEffect(() => {
    window.sd.skins.list().then((list) => setSkins(list)).catch(() => {}).finally(() => setBooting(false))
  }, [])

  const create = async () => {
    setError(null)
    try {
      const skin = await window.sd.skins.create({ name: name.trim() || '未命名皮肤', model })
      setSkins((prev) => [skin, ...prev])
      setCreating(false)
      setName('')
      setModel('classic')
      push(`已新建「${skin.name}」`)
    } catch (e: any) {
      setError(String(e?.message || e).replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, ''))
    }
  }

  const remove = async (skin: Skin) => {
    await window.sd.skins.remove(skin.id)
    setSkins((prev) => prev.filter((s) => s.id !== skin.id))
    push(`已删除「${skin.name}」`)
  }

  const count = skins.length
  const empty = useMemo(() => !booting && count === 0, [booting, count])

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">
          <Logo />
          <span className="wordmark">skinDrop</span>
          <em className="tag">{`v${__APP_VERSION__}`}</em>
        </div>
        <div className="spacer" />
        <span className="hint">先建一张皮肤，画布下一步就绪</span>
      </header>

      <main className="stage">
        <div className="stage-head">
          <h1>我的皮肤</h1>
          <span className="count">{count}</span>
        </div>

        <div className="grid">
          <button className="skin-tile new" onClick={() => { setCreating(true); setError(null) }}>
            <span className="plus">+</span>
            <strong>新建皮肤</strong>
            <span className="sub">选经典或纤细模型</span>
          </button>

          {skins.map((s) => (
            <div className="skin-tile" key={s.id}>
              <SkinPreview hue={s.hue} slim={s.model === 'slim'} />
              <div className="meta">
                <strong>{s.name}</strong>
                <span className="sub">{s.model === 'slim' ? '纤细（Alex）' : '经典（Steve）'}</span>
              </div>
              <button className="del" title="删除" onClick={() => remove(s)}>✕</button>
            </div>
          ))}
        </div>

        {empty && (
          <p className="empty-hint">还没有皮肤。先新建一张，之后可以在上面画。</p>
        )}
      </main>

      {creating && (
        <div className="overlay" onClick={() => setCreating(false)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>新建皮肤</h3>
            <label className="field">
              <span>名字</span>
              <input
                autoFocus
                value={name}
                placeholder="未命名皮肤"
                onChange={(e) => { setName(e.target.value); setError(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') create() }}
              />
            </label>
            <div className="field">
              <span>模型</span>
              <div className="seg">
                <button className={model === 'classic' ? 'on' : ''} onClick={() => setModel('classic')}>经典 Steve</button>
                <button className={model === 'slim' ? 'on' : ''} onClick={() => setModel('slim')}>纤细 Alex</button>
              </div>
            </div>
            {error && <div className="err">{error}</div>}
            <div className="actions">
              <button className="ghost" onClick={() => setCreating(false)}>取消</button>
              <button className="primary" onClick={create}>创建</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
