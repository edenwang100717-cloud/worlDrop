import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

declare const __APP_VERSION__: string
declare global {
  interface Window {
    sd: {
      skins: {
        list: () => Promise<Skin[]>
        create: (p: { name: string; model: 'classic' | 'slim' }) => Promise<Skin>
        rename: (p: { id: string; name: string }) => Promise<Skin>
        update: (p: { id: string; patch: Partial<Skin> }) => Promise<Skin>
        remove: (id: string) => Promise<boolean>
      }
      settings: {
        get: () => Promise<{ theme: 'light' | 'dark' }>
        set: (p: { theme?: 'light' | 'dark' }) => Promise<{ theme: 'light' | 'dark' }>
      }
    }
  }
}

/** 白模各部位，单位是「像素」，1 像素 = 4px 屏幕尺寸 */
type Box = {
  id: string; label: string
  w: number; h: number; d: number
  x: number; y: number
  /** 展开时往外推的距离（单位：皮肤像素），用来露出被挡住的内侧面 */
  spread?: { x?: number; y?: number }
}

// 坐标以模型左上角为原点，单位是皮肤像素；整体 16 宽 × 32 高
// 经典（Steve）手臂 4px，纤细（Alex）3px，其余部位一致
function partsOf(slim: boolean): Box[] {
  const armW = slim ? 3 : 4
  return [
    { id: 'head', label: '头', w: 8, h: 8, d: 8, x: 4, y: 0, spread: { y: -3 } },
    { id: 'body', label: '躯干', w: 8, h: 12, d: 4, x: 4, y: 8 },
    { id: 'armL', label: '左臂', w: armW, h: 12, d: armW, x: 4 - armW, y: 8, spread: { x: -3 } },
    { id: 'armR', label: '右臂', w: armW, h: 12, d: armW, x: 12, y: 8, spread: { x: 3 } },
    { id: 'legL', label: '左腿', w: 4, h: 12, d: 4, x: 4, y: 20, spread: { x: -1.5, y: 1.5 } },
    { id: 'legR', label: '右腿', w: 4, h: 12, d: 4, x: 8, y: 20, spread: { x: 1.5, y: 1.5 } },
  ]
}

const FACES = [
  { key: 'front', label: '正面' },
  { key: 'back', label: '背面' },
  { key: 'left', label: '左侧' },
  { key: 'right', label: '右侧' },
  { key: 'top', label: '顶部' },
  { key: 'bottom', label: '底部' },
] as const

type FaceKey = typeof FACES[number]['key']

const UNIT = 9 // 1 像素 = 9px（白模整体约 290px 高）

/** 一个立方体部位：六个面各自可以点 */
function PartBox(props: {
  box: Box
  picked: { part: string; face: FaceKey } | null
  editing: { part: string; face: FaceKey } | null
  spread: boolean
  color: string
}) {
  const { box } = props
  const W = box.w * UNIT
  const H = box.h * UNIT
  const D = box.d * UNIT

  const faceStyle = (key: FaceKey): React.CSSProperties => {
    const base: React.CSSProperties = { position: 'absolute', left: '50%', top: '50%' }
    switch (key) {
      case 'front':
        return { ...base, width: W, height: H, marginLeft: -W / 2, marginTop: -H / 2, transform: `translateZ(${D / 2}px)` }
      case 'back':
        return { ...base, width: W, height: H, marginLeft: -W / 2, marginTop: -H / 2, transform: `rotateY(180deg) translateZ(${D / 2}px)` }
      case 'right':
        return { ...base, width: D, height: H, marginLeft: -D / 2, marginTop: -H / 2, transform: `rotateY(90deg) translateZ(${W / 2}px)` }
      case 'left':
        return { ...base, width: D, height: H, marginLeft: -D / 2, marginTop: -H / 2, transform: `rotateY(-90deg) translateZ(${W / 2}px)` }
      case 'top':
        return { ...base, width: W, height: D, marginLeft: -W / 2, marginTop: -D / 2, transform: `rotateX(90deg) translateZ(${H / 2}px)` }
      case 'bottom':
        return { ...base, width: W, height: D, marginLeft: -W / 2, marginTop: -D / 2, transform: `rotateX(-90deg) translateZ(${H / 2}px)` }
    }
  }

  const dx = (box.x + (props.spread ? (box.spread?.x || 0) : 0)) * UNIT
  const dy = (box.y + (props.spread ? (box.spread?.y || 0) : 0)) * UNIT

  return (
    <div
      className="part3d"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: W,
        height: H,
        transform: `translate3d(${dx}px, ${dy}px, 0)`,
        transformStyle: 'preserve-3d',
        transition: 'transform .35s var(--ease-out)',
      }}
    >
      {FACES.map((f) => {
        const on = props.picked?.part === box.id && props.picked?.face === f.key
        const live = props.editing?.part === box.id && props.editing?.face === f.key
        return (
          <div
            key={f.key}
            className={`face ${on ? 'on' : ''} ${live ? 'live' : ''}`}
            style={{ ...faceStyle(f.key), backgroundColor: props.color }}
            data-part={box.id}
            data-face={f.key}
            title={`${box.label} · ${f.label}`}
          />
        )
      })}
    </div>
  )
}

/** 3D 白模编辑器：双指滑动转动，点面选中 */
/** HSV → hex */
function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
    : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  const to = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`
}

function hexToHsv(hex: string): { h: number; s: number; v: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h = ((h * 60) % 360 + 360) % 360
  }
  return { h, s: max === 0 ? 0 : d / max, v: max }
}

/** 常用色，点一下就选上，不用调色轮 */
const PRESETS = [
  '#D8443C', // 红
  '#E8792F', // 橙
  '#E8C22F', // 黄
  '#4CAF6E', // 绿
  '#2FB3B3', // 青
  '#3D7FD6', // 蓝
  '#7A5AD6', // 紫
  '#F5F5F5', // 白
  '#2B2F36', // 黑
]

/** 色轮 + 明度条 */
function ColorWheel(props: { color: string; onChange: (hex: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [hsv, setHsv] = useState({ h: 330, s: 0.6, v: 0.95 })

  // 外面（常用色按钮）改了颜色，内部 HSV 跟上，明度条不会脱节
  useEffect(() => {
    const next = hexToHsv(props.color)
    if (next && hsvToHex(hsv.h, hsv.s, hsv.v).toLowerCase() !== props.color.toLowerCase()) {
      setHsv(next)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.color])

  // 画一次色轮
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    const size = cv.width
    const ctx = cv.getContext('2d')!
    const img = ctx.createImageData(size, size)
    const r0 = size / 2
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - r0 + 0.5
        const dy = y - r0 + 0.5
        const dist = Math.sqrt(dx * dx + dy * dy)
        const i = (y * size + x) * 4
        if (dist > r0) { img.data[i + 3] = 0; continue }
        const h = (Math.atan2(dy, dx) * 180) / Math.PI + 180
        const sat = Math.min(1, dist / r0)
        const hex = hsvToHex(h, sat, 1)
        img.data[i] = parseInt(hex.slice(1, 3), 16)
        img.data[i + 1] = parseInt(hex.slice(3, 5), 16)
        img.data[i + 2] = parseInt(hex.slice(5, 7), 16)
        img.data[i + 3] = dist > r0 - 1 ? Math.round(255 * (r0 - dist)) : 255
      }
    }
    ctx.putImageData(img, 0, 0)
  }, [])

  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cv = canvasRef.current!
    const rect = cv.getBoundingClientRect()
    const size = cv.width
    const dx = ((e.clientX - rect.left) / rect.width) * size - size / 2
    const dy = ((e.clientY - rect.top) / rect.height) * size - size / 2
    const dist = Math.min(1, Math.sqrt(dx * dx + dy * dy) / (size / 2))
    const h = (Math.atan2(dy, dx) * 180) / Math.PI + 180
    const next = { h, s: dist, v: hsv.v }
    setHsv(next)
    props.onChange(hsvToHex(next.h, next.s, next.v))
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
  }

  const setV = (v: number) => {
    const next = { ...hsv, v }
    setHsv(next)
    props.onChange(hsvToHex(next.h, next.s, next.v))
  }

  return (
    <div className="wheel">
      <canvas
        ref={canvasRef}
        width={220}
        height={220}
        className="wheel-canvas"
        onPointerDown={pick}
        onPointerMove={(e) => { if (e.buttons === 1) pick(e) }}
      />
      <div className="wheel-side">
        <code>{props.color.toUpperCase()}</code>
        <label className="wheel-v">
          <span>明度</span>
          <input
            type="range" min={20} max={100} value={Math.round(hsv.v * 100)}
            onChange={(e) => setV(Number(e.target.value) / 100)}
          />
        </label>
      </div>
    </div>
  )
}

/** 只读的模型预览：用在选主色调那一步 */
function ModelPreview(props: { color: string; slim?: boolean }) {
  return (
    <div className="model-preview">
      <div
        className="model"
        style={{
          width: 16 * UNIT,
          height: 32 * UNIT,
          transform: 'rotateX(-6deg) rotateY(-22deg)',
        }}
      >
        {partsOf(Boolean(props.slim)).map((b) => (
          <PartBox key={b.id} box={b} picked={null} editing={null} spread={false} color={props.color} />
        ))}
      </div>
    </div>
  )
}

/** 长按才触发，和 worlDrop 删除世界的手感一致 */
function HoldButton(props: { label: string; title?: string; onComplete: () => void }) {
  const [holding, setHolding] = useState(false)
  const [full, setFull] = useState(false)
  const timer = useRef<number | null>(null)
  const done = useRef<number | null>(null)
  const clear = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (done.current) { clearTimeout(done.current); done.current = null }
  }
  useEffect(() => () => clear(), [])
  return (
    <button
      className={`hold-btn ${holding ? 'holding' : ''} ${full ? 'full' : ''}`}
      title={props.title}
      onPointerDown={(e) => {
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
        setHolding(true)
        timer.current = window.setTimeout(() => setFull(true), 1300)
        done.current = window.setTimeout(() => { setHolding(false); setFull(false); props.onComplete() }, 1600)
      }}
      onPointerUp={() => { clear(); setHolding(false); setFull(false) }}
      onPointerLeave={() => { clear(); setHolding(false); setFull(false) }}
    >
      <span className="hold-fill" />
      <span className="hold-text">{props.label}</span>
    </button>
  )
}

function SkinEditor(props: { skin: Skin; onClose: () => void }) {
  const [baseColor, setBaseColor] = useState<string>(props.skin.baseColor || '')
  const [draftColor, setDraftColor] = useState<string>(props.skin.baseColor || '#d64c86')

  const applyBase = async () => {
    await window.sd.skins.update({ id: props.skin.id, patch: { baseColor: draftColor } }).catch(() => {})
    setBaseColor(draftColor)
  }

  const HOME = { x: -4, y: -18 }
  const [rot, setRot] = useState(HOME)
  const [picked, setPicked] = useState<{ part: string; face: FaceKey } | null>(null)
  const [editingFace, setEditingFace] = useState<{ part: string; face: FaceKey } | null>(null)
  const [exploded, setExploded] = useState(false)
  const [wheelOpen, setWheelOpen] = useState(false)
  const sceneRef = useRef<HTMLDivElement | null>(null)

  // macOS 触控板双指滑动 = wheel 事件：横向转 Y 轴，纵向转 X 轴
  useEffect(() => {
    const el = sceneRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setRot((r) => ({
        // 方向和手指滑动一致：往右划模型往右转，往下划低下头
        x: Math.max(-80, Math.min(80, r.x + e.deltaY * 0.25)),
        y: r.y - e.deltaX * 0.25,
      }))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // 鼠标拖拽也能转（触控板之外的备用）
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    // 场景右下角的按钮不参与拖拽，否则 pointer capture 会吃掉它的 click
    if ((e.target as HTMLElement).closest('.scene-actions, .corner-wrap')) return
    drag.current = { x: e.clientX, y: e.clientY, moved: false }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return
    const dx = e.clientX - drag.current.x
    const dy = e.clientY - drag.current.y
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.current.moved = true
    drag.current.x = e.clientX
    drag.current.y = e.clientY
    setRot((r) => ({
      x: Math.max(-80, Math.min(80, r.x - dy * 0.5)),
      y: r.y + dx * 0.5,
    }))
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved) return
    // 没拖动就是一次点击：用命中测试找出点在哪个面上
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('.face') as HTMLElement | null
    const partId = hit?.dataset.part
    const faceKey = hit?.dataset.face as FaceKey | undefined
    if (!partId || !faceKey) return
    setPicked({ part: partId, face: faceKey })
    setEditingFace({ part: partId, face: faceKey })
  }

  if (!baseColor) {
    return (
      <div className="editor">
        <header className="bar">
          <button className="back" onClick={props.onClose}>← 返回</button>
          <div className="spacer" />
          <span className="hint">{props.skin.name}</span>
        </header>
        <div className="setup">
          <h1>先选一个主色调</h1>
          <p>选好之后，所有面都会预上这个颜色，再逐个面细调。</p>
          <div className="setup-body">
            <div className="setup-left">
              <div className="preset-grid">
                {PRESETS.map((hex) => (
                  <button
                    key={hex}
                    className={`preset ${draftColor.toLowerCase() === hex.toLowerCase() ? 'on' : ''}`}
                    style={{ background: hex }}
                    title={hex}
                    onClick={() => setDraftColor(hex)}
                  />
                ))}
              </div>
              <label className="page-bright">
                <span>明度</span>
                <input
                  type="range" min={20} max={100}
                  value={Math.round((hexToHsv(draftColor)?.v ?? 1) * 100)}
                  onChange={(e) => {
                    const hsv = hexToHsv(draftColor)
                    if (hsv) setDraftColor(hsvToHex(hsv.h, hsv.s, Number(e.target.value) / 100))
                  }}
                />
              </label>
              <button
                className="wheel-open"
                title={`色轮 · ${draftColor.toUpperCase()}`}
                aria-label="色轮"
                onClick={() => setWheelOpen(true)}
              >
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" />
                </svg>
              </button>
            </div>
            <ModelPreview color={draftColor} />
          </div>

          {wheelOpen && (
            <div className="overlay" onClick={() => setWheelOpen(false)}>
              <div className="dialog wheel-dialog" onClick={(e) => e.stopPropagation()}>
                <div className="wheel-dialog-head">
                  <h3>自定义颜色</h3>
                  <button className="primary" onClick={() => setWheelOpen(false)}>完成</button>
                </div>
                <div className="wheel-dialog-body">
                  <ColorWheel color={draftColor} onChange={setDraftColor} />
                  <ModelPreview color={draftColor} slim={props.skin.model === 'slim'} />
                </div>
              </div>
            </div>
          )}
          <div className="setup-actions">
            <button className="primary" onClick={applyBase} disabled={!draftColor}>用这个颜色开始</button>
            <button className="skip" onClick={() => setBaseColor('#FFFFFF')}>跳过</button>
          </div>
        </div>
      </div>
    )
  }

  const PARTS = partsOf(props.skin.model === 'slim')
  const part = picked ? PARTS.find((p) => p.id === picked.part) : null
  const face = picked ? FACES.find((f) => f.key === picked.face) : null
  const editingPart = editingFace ? PARTS.find((p) => p.id === editingFace.part) : null
  const editingF = editingFace ? FACES.find((f) => f.key === editingFace.face) : null

  return (
    <div className="editor">
      <header className="bar">
        <button className="back" onClick={props.onClose}>← 返回</button>
        <div className="spacer" />
        <span className="hint">{props.skin.name} · {props.skin.model === 'slim' ? '纤细（Alex）' : '经典（Steve）'}</span>
      </header>

      <div className="editor-body">
        <div className="scene" ref={sceneRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
          <div
            className="model"
            style={{
              width: 16 * UNIT,
              height: 32 * UNIT,
              transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)`,
            }}
          >
            {partsOf(props.skin.model === 'slim').map((b) => (
              <PartBox key={b.id} box={b} picked={picked} editing={editingFace} spread={exploded} color={baseColor} />
            ))}
          </div>

        <div className="corner-wrap">
          <button
            className={`round-btn ${exploded ? 'on' : ''}`}
            aria-label={exploded ? t('收拢四肢') : t('展开四肢')}
            onClick={() => setExploded((v) => !v)}
          >
            {exploded ? (
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <path d="M6.5 6.5 2.5 2.5M2.5 2.5h3.2M2.5 2.5v3.2M9.5 9.5l4 4M13.5 13.5h-3.2M13.5 13.5v-3.2" />
              </svg>
            ) : (
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <path d="M9.5 9.5 13.5 13.5M13.5 13.5h-3.2M13.5 13.5v-3.2M6.5 6.5 2.5 2.5M2.5 2.5h3.2M2.5 2.5v3.2" />
              </svg>
            )}
          </button>
          <span className="corner-tip">
            <b>{exploded ? t('收拢四肢') : t('展开四肢')}</b>
            <em>
              {exploded
                ? t('把四肢收回原位')
                : t('把四肢推开，露出平时被躯干挡住的内侧面')}
            </em>
          </span>
        </div>
          <div className="scene-tip">双指滑动转动 · 点一个面开始编辑</div>
          <div className="scene-actions">
            <button
              className="ghost"
              disabled={rot.x === HOME.x && rot.y === HOME.y && !editingFace}
              onClick={() => {
                setRot(HOME)
                setPicked(null)
                setEditingFace(null)
                setExploded(false)
              }}
            >
              重置视角
            </button>
          </div>
        </div>

        <aside className="inspector">
          {editingFace && editingPart && editingF ? (
            <>
              <h3>正在编辑 {editingPart.label} {editingF.label}</h3>
              <div className="picked-big">
                <strong>{editingPart.label}</strong>
                <span>{editingF.label}</span>
                <em className="badge">编辑中</em>
              </div>
              <p className="lead">画布还没接上，这个面现在只有高亮。</p>
            </>
          ) : (
            <>
              <h3>正在编辑</h3>
              <p className="lead">转到想改的那一面，点一下就进入编辑。</p>
            </>
          )}

        </aside>
      </div>
    </div>
  )
}

type Skin = {
  id: string
  name: string
  model: 'classic' | 'slim'
  createdAt: string
  hue: number
  /** 主色调，用户第一次进编辑器时选，之后所有面默认用它 */
  baseColor?: string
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

/** 皮肤卡片的占位预览/** 皮肤卡片的占位预览：按 64×32 的比例拼一个人形，等真画布做好再替换 */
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
        <div className="legs" />
      </div>
    </div>
  )
}

export default function App() {
  const [skins, setSkins] = useState<Skin[]>([])
  const [booting, setBooting] = useState(true)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Skin | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; skin: Skin } | null>(null)
  const [renaming, setRenaming] = useState<{ skin: Skin; value: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Skin | null>(null)
  const [name, setName] = useState('')
  const [model, setModel] = useState<'classic' | 'slim'>('classic')
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const prevRects = useRef<Map<Element, DOMRect>>(new Map())

  const push = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2200)
  }, [])

  useEffect(() => {
    window.sd.skins.list().then((list) => setSkins(list)).catch(() => {}).finally(() => setBooting(false))
  }, [])

  // 新建/删除后，旧卡片用 FLIP 平滑移到新位置（新卡本身不做动画）
  useLayoutEffect(() => {
    const nodes = Array.from(gridRef.current?.querySelectorAll('.skin-tile') || [])
    const next = new Map<Element, DOMRect>()
    for (const node of nodes) {
      const now = node.getBoundingClientRect()
      const prev = prevRects.current.get(node)
      if (prev && (Math.abs(prev.x - now.x) > 0.5 || Math.abs(prev.y - now.y) > 0.5)) {
        const dx = prev.x - now.x
        const dy = prev.y - now.y
        node.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
          { duration: 320, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
        )
      }
      next.set(node, now)
    }
    prevRects.current = next
  }, [skins])

  const create = async () => {
    setError(null)
    try {
      const skin = await window.sd.skins.create({ name: name.trim(), model })
      setSkins((prev) => [skin, ...prev])
      setCreating(false)
      setName('')
      setModel('classic')
      push(`已新建「${skin.name}」`)
    } catch (e: any) {
      setError(String(e?.message || e).replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, ''))
    }
  }

  const doRename = async () => {
    if (!renaming) return
    setError(null)
    try {
      const next = await window.sd.skins.rename({ id: renaming.skin.id, name: renaming.value.trim() })
      setSkins((prev) => prev.map((s) => (s.id === next.id ? next : s)))
      setRenaming(null)
      push(`已改名为「${next.name}」`)
    } catch (e: any) {
      setError(String(e?.message || e).replace(/^Error invoking remote method '[^']+':\s*/, '').replace(/^Error:\s*/, ''))
    }
  }

  const removePicked = async () => {
    const ids = [...picked]
    for (const id of ids) await window.sd.skins.remove(id)
    setSkins((prev) => prev.filter((s) => !ids.includes(s.id)))
    setPicking(false)
    setPicked([])
    push(`已删除 ${ids.length} 张皮肤`)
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

        <div className="grid" ref={gridRef}>
          <button className="skin-tile new" onClick={() => { setCreating(true); setError(null) }}>
            <span className="plus">+</span>
            <strong>新建皮肤</strong>
            <span className="sub">选经典或纤细模型</span>
          </button>

          {skins.map((s) => (
            <div
              className={`skin-tile ${picking ? 'picking' : ''} ${picked.includes(s.id) ? 'picked' : ''}`}
              key={s.id}
              onContextMenu={(e) => { e.preventDefault(); if (picking) return; setMenu({ x: e.clientX, y: e.clientY, skin: s }) }}
              onClick={() => {
                if (!picking) return
                setPicked((prev) => (prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]))
              }}
            >
              <SkinPreview hue={s.hue} slim={s.model === 'slim'} />
              <div className="card-chips">
                <span className="pill">{s.model === 'slim' ? '纤细 Alex' : '经典 Steve'}</span>
              </div>
              <div className="meta">
                <strong>{s.name}</strong>
              </div>
              {picking && (
                <>
                  <div className="pick-veil" />
                  <span className={`pick-check ${picked.includes(s.id) ? 'on' : ''}`}>
                    {picked.includes(s.id) ? '✓' : ''}
                  </span>
                </>
              )}
              <div className="card-actions">
                <button className="icon-btn" title={t('编辑')} aria-label={t('编辑')} onClick={() => setEditing(s)}>
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
                    <path d="M4 20h4L20 8l-4-4L4 16v4Z" />
                  </svg>
                </button>
                <button className="icon-btn danger" title={t('删除')} aria-label={t('删除')} onClick={() => setConfirmDelete(s)}>
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
                    <path d="M4 7h16M9 7V5h6v2M6 7l1 12h10l1-12" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>

        {empty && (
          <p className="empty-hint">还没有皮肤，先新建一张</p>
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
                placeholder="留空则自动命名"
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

      {menu && (
        <>
          <div className="ctx-backdrop" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null) }} />
          <div className="ctx-menu" style={{ left: menu.x, top: menu.y }}>
            <button onClick={() => { const sk = menu.skin; setMenu(null); setEditing(sk) }}>编辑</button>
            <button onClick={() => { setMenu(null); push('打包还没做') }}>打包</button>
            <button onClick={() => { const sk = menu.skin; setMenu(null); setRenaming({ skin: sk, value: sk.name }) }}>重命名</button>
            <button onClick={() => { const sk = menu.skin; setMenu(null); setConfirmDelete(sk) }}>删除</button>
          </div>
        </>
      )}

      {renaming && (
        <div className="overlay" onClick={() => setRenaming(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>重命名</h3>
            <label className="field">
              <span>名字</span>
              <input
                autoFocus
                value={renaming.value}
                onChange={(e) => setRenaming({ ...renaming, value: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') doRename() }}
              />
            </label>
            {error && <div className="err">{error}</div>}
            <div className="actions">
              <button className="ghost" onClick={() => setRenaming(null)}>取消</button>
              <button className="primary" onClick={doRename}>保存</button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="overlay" onClick={() => setConfirmDelete(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>删除皮肤</h3>
            <p className="dialog-note">「{confirmDelete.name}」及其中的像素数据将一并删除，此操作无法撤销</p>
            <div className="actions">
              <button className="ghost" onClick={() => setConfirmDelete(null)}>取消</button>
              <HoldButton
                label="删除"
                title="按住 1.3 秒删除"
                onComplete={() => { const sk = confirmDelete; setConfirmDelete(null); remove(sk) }}
              />
            </div>
          </div>
        </div>
      )}

      {!picking && (
        <button
          className="pack-fab"
          onClick={() => { setPicking(true); setPicked(skins.map((s) => s.id)) }}
        >
          <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 1.8l5.4 2.7v7L8 14.2 2.6 11.5v-7L8 1.8z" />
            <path d="M2.6 4.5L8 7.2l5.4-2.7M8 7.2v7" />
          </svg>
          <span>全选</span>
        </button>
      )}

      {picking && <div className="pick-overlay" />}

      {picking && (
        <div className="pick-bar">
          <span className="pick-count">已选 {picked.length} 张皮肤</span>
          <HoldButton label="删除" title="按住 1.3 秒删除选中的皮肤" onComplete={removePicked} />
          <button className="pick-cancel" onClick={() => { setPicking(false); setPicked([]) }}>取消全选</button>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
