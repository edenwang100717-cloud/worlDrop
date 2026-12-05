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

type Part = { id: string; label: string; x: number; y: number; w: number; h: number }
type View = { id: string; label: string; parts: Part[] }

/** 六个视角的白模，坐标基于 96×168 的画布 */
const VIEWS: View[] = [
  {
    id: 'front', label: '正面',
    parts: [
      { id: 'head', label: '头', x: 32, y: 2, w: 32, h: 32 },
      { id: 'body', label: '躯干', x: 32, y: 36, w: 32, h: 46 },
      { id: 'armL', label: '左臂', x: 15, y: 36, w: 15, h: 46 },
      { id: 'armR', label: '右臂', x: 66, y: 36, w: 15, h: 46 },
      { id: 'legL', label: '左腿', x: 32, y: 84, w: 15, h: 46 },
      { id: 'legR', label: '右腿', x: 49, y: 84, w: 15, h: 46 },
    ],
  },
  {
    id: 'back', label: '背面',
    parts: [
      { id: 'head', label: '头', x: 32, y: 2, w: 32, h: 32 },
      { id: 'body', label: '躯干', x: 32, y: 36, w: 32, h: 46 },
      { id: 'armL', label: '左臂', x: 66, y: 36, w: 15, h: 46 },
      { id: 'armR', label: '右臂', x: 15, y: 36, w: 15, h: 46 },
      { id: 'legL', label: '左腿', x: 49, y: 84, w: 15, h: 46 },
      { id: 'legR', label: '右腿', x: 32, y: 84, w: 15, h: 46 },
    ],
  },
  {
    id: 'left', label: '左侧',
    parts: [
      { id: 'head', label: '头', x: 32, y: 2, w: 32, h: 32 },
      { id: 'body', label: '躯干', x: 40, y: 36, w: 16, h: 46 },
      { id: 'armL', label: '左臂', x: 22, y: 36, w: 16, h: 46 },
      { id: 'legL', label: '左腿', x: 40, y: 84, w: 16, h: 46 },
    ],
  },
  {
    id: 'right', label: '右侧',
    parts: [
      { id: 'head', label: '头', x: 32, y: 2, w: 32, h: 32 },
      { id: 'body', label: '躯干', x: 40, y: 36, w: 16, h: 46 },
      { id: 'armR', label: '右臂', x: 58, y: 36, w: 16, h: 46 },
      { id: 'legR', label: '右腿', x: 40, y: 84, w: 16, h: 46 },
    ],
  },
  {
    id: 'top', label: '顶部',
    parts: [
      { id: 'head', label: '头顶', x: 32, y: 22, w: 32, h: 32 },
      { id: 'body', label: '肩部', x: 22, y: 58, w: 52, h: 22 },
      { id: 'armL', label: '左臂', x: 6, y: 58, w: 14, h: 22 },
      { id: 'armR', label: '右臂', x: 76, y: 58, w: 14, h: 22 },
    ],
  },
  {
    id: 'bottom', label: '底部',
    parts: [
      { id: 'legL', label: '左脚', x: 32, y: 46, w: 15, h: 42 },
      { id: 'legR', label: '右脚', x: 49, y: 46, w: 15, h: 42 },
      { id: 'armL', label: '左手', x: 12, y: 46, w: 14, h: 30 },
      { id: 'armR', label: '右手', x: 70, y: 46, w: 14, h: 30 },
    ],
  },
]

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

/** 六视图编辑器：白模 + 点部位选中要编辑的面 */
function SkinEditor(props: {
  skin: Skin
  onClose: () => void
}) {
  const [picked, setPicked] = useState<{ view: string; part: Part } | null>(null)

  return (
    <div className="editor">
      <header className="bar">
        <button className="back" onClick={props.onClose}>← 返回</button>
        <div className="spacer" />
        <span className="hint">{props.skin.name} · {props.skin.model === 'slim' ? '纤细（Alex）' : '经典（Steve）'}</span>
      </header>

      <div className="editor-body">
        <div className="views">
          {VIEWS.map((v) => (
            <figure className="view" key={v.id}>
              <div className="view-canvas">
                <svg viewBox="0 0 96 134" width="100%" height="100%">
                  {v.parts.map((part) => {
                    const on = picked?.view === v.id && picked?.part.id === part.id
                    return (
                      <rect
                        key={part.id}
                        x={part.x} y={part.y} width={part.w} height={part.h} rx="3"
                        className={`part ${on ? 'on' : ''}`}
                        onClick={() => setPicked({ view: v.id, part })}
                      />
                    )
                  })}
                </svg>
              </div>
              <figcaption>{v.label}</figcaption>
            </figure>
          ))}
        </div>

        <aside className="inspector">
          <h3>编辑哪个面</h3>
          <p className="lead">点左边的白模选中部位，或者直接点下面的列表。</p>

          <div className="parts-list">
            {VIEWS.map((v) => (
              <div key={v.id} className="parts-group">
                <span className="parts-view">{v.label}</span>
                <div className="parts-row">
                  {v.parts.map((part) => {
                    const on = picked?.view === v.id && picked?.part.id === part.id
                    return (
                      <button
                        key={part.id}
                        className={`chip ${on ? 'on' : ''}`}
                        onClick={() => setPicked({ view: v.id, part })}
                      >
                        {part.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="picked">
            {picked
              ? <>已选：{picked.view ? VIEWS.find((v) => v.id === picked.view)!.label : ''} · {picked.part.label}</>
              : '还没选面'}
          </div>

          <p className="todo">画布还没接上。选中的面接下来会变成可以涂像素的格子。</p>
        </aside>
      </div>
    </div>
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
  const [editing, setEditing] = useState<Skin | null>(null)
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

  if (editing) {
    return <SkinEditor skin={editing} onClose={() => setEditing(null)} />
  }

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
              <button className="edit" onClick={() => setEditing(s)}>编辑</button>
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
