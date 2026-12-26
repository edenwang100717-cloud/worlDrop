declare const __APP_VERSION__: string

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { KIND_LABEL, LOADER_LABEL, type SearchHit, type World } from './types'
import { t, tf, setLangGlobal } from './i18n'

const wd = (window as any).wd
const FALLBACK_VERSIONS = [
  '26.3', '26.2', '1.21.11', '1.21.8', '1.21.4', '1.21.1',
  '1.20.6', '1.20.1', '1.19.4', '1.18.2', '1.16.5',
]

type Toast = { id: number; text: string; kind: 'ok' | 'err' }

type ModuleInfo = {
  id: string
  name: string
  version: string
  entry: string
  icon?: string | null
  logo?: string | null
  description?: string
}

/** 主进程发来的是中文模板 + 参数，这里按当前语言渲染 */
function pmsg(p: any, fallback = ''): string {
  if (!p?.message) return fallback
  return tf(p.message, ...(p.messageArgs || []))
}

// 长按节奏：环出现 → 绕完（直边保持原速，转角放慢 25%）→ 停 0.2 秒 → 弹窗
const HOLD_RING_DELAY = 100
// 覆盖动画 + 满覆盖后的停顿，合计 0.7 秒
const HOLD_SWEEP = 400
const HOLD_DIALOG_DELAY = HOLD_RING_DELAY + HOLD_SWEEP + 200
// 覆盖到 80% 时的时刻：到这儿之后松手就不算普通点击了
const HOLD_NEAR_DONE = Math.round(HOLD_DIALOG_DELAY * 0.8) // 560ms 后松手也算长按
// 覆盖到 50% 就开始扫描存档目录，弹窗一出现就有数据
const HOLD_PREFETCH = HOLD_RING_DELAY + Math.round(HOLD_SWEEP * 0.5)

export default function App() {
  const [worlds, setWorlds] = useState<World[]>([])
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [shaderCrash, setShaderCrash] = useState<{ worldId: string } | null>(null)
  const [skinDrop, setSkinDrop] = useState<{ dataUrl: string; fileName: string } | null>(null)
  const [skinPick, setSkinPick] = useState<string[]>([])
  const [skinBusy, setSkinBusy] = useState('')
  const [ripple, setRipple] = useState<{ x: number; y: number } | null>(null)
  const [skinResult, setSkinResult] = useState<string | null>(null)
  const [undoStack, setUndoStack] = useState<Array<{ id: string; label: string; run: () => Promise<void> }>>([])
  const [identityWarn, setIdentityWarn] = useState<{ world: World; kind: string } | null>(null)
  const [notice, setNotice] = useState<{ title: string; body: string; action?: 'login' } | null>(null)
  const [versions, setVersions] = useState<string[]>(FALLBACK_VERSIONS)
  const [creating, setCreating] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [busyPct, setBusyPct] = useState<Record<string, number | null>>({})
  const [toasts, setToasts] = useState<Toast[]>([])
  const [targetId, setTargetId] = useState<string | null>(null)
  const [launching, setLaunching] = useState<Record<string, { message: string; pct?: number }>>({})
  const [runningIds, setRunningIds] = useState<string[]>([])
  const [conflict, setConflict] = useState<{ worldId: string; items: any[]; conflicts: any[] } | null>(null)
  const [crash, setCrash] = useState<{ worldId: string; summary?: string | null; suspects: any[] } | null>(null)
  const [booting, setBooting] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [javaOpen, setJavaOpen] = useState(false)
  const [javaBusy, setJavaBusy] = useState<string | null>(null)
  const [replaced, setReplaced] = useState<any[] | null>(null)
  const [removal, setRemoval] = useState<{ worldId: string; title: string; impact: any[] } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<World | null>(null)
  const [dragWorld, setDragWorld] = useState<string | null>(null)
  const [dropHint, setDropHint] = useState<{ id: string; side: 'before' | 'after' } | null>(null)
  const [pendingInstall, setPendingInstall] = useState<{ worldId: string; hit: any } | null>(null)
  const [migrate, setMigrate] = useState<{ world: World; running: boolean; message: string; pct: number; report: any; suggested?: string } | null>(null)
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [lang, setLang] = useState<'zh' | 'en'>('zh')
  const [playerName, setPlayerName] = useState('')
  const [account, setAccount] = useState<{ name: string; uuid: string } | null>(null)
  const [clientId, setClientId] = useState('')
  const [clientIdBuiltin, setClientIdBuiltin] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [savesCache, setSavesCache] = useState<{ dir: string | null; saves: any[] } | null>(null)
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; world: World } | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const prevRects = useRef<Map<Element, DOMRect>>(new Map())
  const [renaming, setRenaming] = useState<{ world: World; value: string; error: string | null } | null>(null)
  const [stageDrag, setStageDrag] = useState(false)
  const [online, setOnline] = useState(true)
  const [offlineSkip, setOfflineSkip] = useState(false)
  const [offlineDrop, setOfflineDrop] = useState<{ world: World; files: File[] } | null>(null)
  const [packMode, setPackMode] = useState(false)
  const [packIds, setPackIds] = useState<string[]>([])
  /** 拖入皮肤后的选择模式：和全选共用一套勾选界面 */
  const [skinMode, setSkinMode] = useState<{ dataUrl: string; fileName: string } | null>(null)
  const [skinOfficial, setSkinOfficial] = useState(false)
  const [migrateBatch, setMigrateBatch] = useState<{ targets: World[] } | null>(null)
  const [packAsk, setPackAsk] = useState(false)
  const [packName, setPackName] = useState('')
  const [packOut, setPackOut] = useState('')
  const [packRunning, setPackRunning] = useState<{ pct: number; message: string } | null>(null)
  const [packDone, setPackDone] = useState<{ path: string; worlds: number; bytes: number } | null>(null)
  const [packEmpty, setPackEmpty] = useState(false)
  const prefetchTimer = useRef<number | null>(null)
  const [holdNew, setHoldNew] = useState(0)
  const holdTimer = useRef<number | null>(null)
  const ringTimer = useRef<number | null>(null)
  const holdFired = useRef(false)
  const holdStartAt = useRef(0)
  const nearTimer = useRef<number | null>(null)
  const [memoryMB, setMemoryMB] = useState(0)
  const [memMin, setMemMin] = useState(2048)
  const [memMax, setMemMax] = useState(6144)
  const [totalMem, setTotalMem] = useState(0)
  const [onboarded, setOnboarded] = useState(true)
  const [javas, setJavas] = useState<{ major: number; path: string }[]>([])
  const [versionsFallback, setVersionsFallback] = useState(false)
  const [tray, setTray] = useState<{ world: World; rect: DOMRect } | null>(null)
  const [dragItem, setDragItem] = useState<{ worldId: string; filename: string; bucket: string; title: string } | null>(null)
  const [moduleConfirm, setModuleConfirm] = useState<ModuleInfo | null>(null)
  const [trashHot, setTrashHot] = useState(false)
  const [renameLocked, setRenameLocked] = useState(false)
  const [askRemove, setAskRemove] = useState<{ worldId: string; filename: string; bucket: string; title: string } | null>(null)
  const trayTimer = useRef<number | null>(null)
  const [modules, setModules] = useState<ModuleInfo[]>([])
  const [activeModule, setActiveModule] = useState<ModuleInfo | null>(null)
  const [moduleMenu, setModuleMenu] = useState(false)
  const [moduleOverflowOpen, setModuleOverflowOpen] = useState(false)
  const [modulePane, setModulePane] = useState<ModuleInfo | null>(null)
  const [moduleSkin, setModuleSkin] = useState<{ dataUrl: string; fileName: string } | null>(null)
  const [moduleSkinBusy, setModuleSkinBusy] = useState('')
  const moduleFrameRef = useRef<HTMLIFrameElement | null>(null)

  const push = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  useEffect(() => {
    wd.settings
      .get()
      .then((s: any) => {
        setTheme(s.theme === 'dark' ? 'dark' : 'light')
        setLang(s.lang === 'en' ? 'en' : 'zh')
        setLangGlobal(s.lang === 'en' ? 'en' : 'zh')
        setPlayerName(s.playerName || '')
        if (s.memoryMB) setMemoryMB(s.memoryMB)
        setAccount(s.account || null)
        setClientId(s.msClientId || '')
        setClientIdBuiltin(Boolean(s.msClientIdBuiltin))
        if (s.memoryMinMB) setMemMin(s.memoryMinMB)
        if (s.memoryMaxMB) setMemMax(s.memoryMaxMB)
        if (s.totalMemMB) setTotalMem(s.totalMemMB)
        document.documentElement.dataset.theme = s.theme === 'dark' ? 'dark' : 'light'
      })
      .catch(() => {})

    wd.onboarding
      .state()
      .then((s: any) => {
        setOnboarded(Boolean(s.onboarded))
        setJavas(s.javas || [])
      })
      .catch(() => {})
      .finally(() => setBooting(false))
  }, [])

  const refreshModules = useCallback(async () => {
    try {
      const list = await wd.modules?.list?.()
      if (Array.isArray(list)) setModules(list)
    } catch {}
  }, [])

  useEffect(() => {
    void refreshModules()
    const onClick = (e: PointerEvent) => {
      if (!moduleMenu) return
      if (!(e.target as Element)?.closest?.('.brand, .module-menu')) setModuleMenu(false)
    }
    document.addEventListener('pointerdown', onClick)
    return () => document.removeEventListener('pointerdown', onClick)
  }, [moduleMenu, refreshModules])

  const switchModule = useCallback((delta: number) => {
    const order: Array<string | null> = [null, ...modules.map((m) => m.id)]
    const idx = activeModule ? order.indexOf(activeModule.id) : 0
    const next = order[(idx + delta + order.length) % order.length]
    setActiveModule(next ? modules.find((m) => m.id === next) || null : null)
    setModuleMenu(false)
  }, [modules, activeModule])

  useEffect(() => {
    if (activeModule) {
      setModulePane(activeModule)
      return
    }
    const t = window.setTimeout(() => setModulePane(null), 480)
    return () => window.clearTimeout(t)
  }, [activeModule])

  // 三指左右滑：macOS 触控板
  useEffect(() => {
    const off = wd.onSwipe?.((dir: string) => switchModule(dir === 'left' ? 1 : -1))
    return () => off?.()
  }, [switchModule])

  // 触控板左右滑动切换「世界 / 模块」
  useEffect(() => {
    let lock = 0
    const onWheel = (e: WheelEvent) => {
      if (modules.length === 0) return
      if (Math.abs(e.deltaX) < 45 || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.1) return
      if ((e.target as Element)?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (Date.now() < lock) return
      lock = Date.now() + 620
      switchModule(e.deltaX > 0 ? 1 : -1)
    }
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => window.removeEventListener('wheel', onWheel)
  }, [modules.length, switchModule])

  const moduleWorlds = () => worlds.map((w) => ({ id: w.id, name: w.name, mcVersion: w.mcVersion }))
  const sendModuleInit = () => {
    const frame = moduleFrameRef.current
    if (!frame?.contentWindow) return
    frame.contentWindow.postMessage({ type: 'worlDrop:init', module: activeModule?.id || '', worlds: moduleWorlds(), lang }, '*')
  }

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const frame = moduleFrameRef.current
      if (!frame || e.source !== frame.contentWindow) return
      const d: any = e.data || {}
      if (d.type === 'worlDrop:moduleReady' || d.type === 'worlDrop:requestWorlds') {
        frame.contentWindow?.postMessage({ type: 'worlDrop:worlds', worlds: moduleWorlds() }, '*')
      }
      if (d.type === 'worlDrop:importSkin' && typeof d.dataUrl === 'string') {
        setModuleSkin({ dataUrl: d.dataUrl, fileName: String(d.fileName || 'skin.png') })
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [worlds, activeModule])

  useEffect(() => {
    const frame = moduleFrameRef.current
    if (!frame?.contentWindow) return
    frame.contentWindow.postMessage({ type: 'worlDrop:lang', lang }, '*')
  }, [lang, activeModule])

  useEffect(() => {
    if (activeModule && !modules.some((m) => m.id === activeModule.id)) setActiveModule(null)
  }, [modules, activeModule])

  useEffect(() => {
    if (modules.length <= 2) setModuleOverflowOpen(false)
  }, [modules.length])

  const openModule = (m: ModuleInfo) => {
    setActiveModule(m)
    setModuleMenu(false)
    setSearchOpen(false)
    setModuleOverflowOpen(modules.findIndex((x) => x.id === m.id) >= 2)
  }

  const toggleModuleOverflow = () => {
    setModuleOverflowOpen((open) => {
      if (open && activeModule && modules.findIndex((m) => m.id === activeModule.id) >= 2) return true
      return !open
    })
  }

  useEffect(() => {
    wd.worlds.list().then((list: World[]) => {
      setWorlds(list)
      if (list[0]) setTargetId(list[0].id)
    })
    wd.identity().then((id: Identity) => setIdentity(id)).catch(() => {})
    loadVersions()
    document.body.classList.add(`platform-${wd.platform}`)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((v) => !v)
      }
      if (e.key === 'Escape') {
        setSearchOpen(false)
        setCreating(false)
        setImportOpen(false)
        setCardMenu(null)
        setAuthOpen(false)
        setJavaOpen(false)
        setSettingsOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
  }, [])

  useEffect(() => {
    const off = wd.onProgress((p: any) => {
      const id = p.worldId
      if (p.phase === 'add') {
        setBusyPct((prev) => {
          if (typeof p.pct !== 'number') return { ...prev, [id]: null }
          const capped = Math.min(0.95, p.pct)
          const last = typeof prev[id] === 'number' ? prev[id] : 0
          return { ...prev, [id]: Math.max(last, capped) }
        })
        return
      }
      const clear = () => setLaunching((prev) => {
        if (!(id in prev)) return prev
        const next = { ...prev }
        delete next[id]
        return next
      })

      if (p.phase === 'running') {
        clear()
        setRunningIds((ids) => (ids.includes(id) ? ids : [...ids, id]))
        return
      }
      if (p.phase === 'migrate') {
        setMigrate((prev) => (prev ? { ...prev, running: true, message: pmsg(p), pct: p.pct ?? 0 } : prev))
        return
      }
      if (p.phase === 'cancelled') {
        setMigrate((prev) => (prev && prev.running ? { ...prev, running: false, message: t('已终止') } : prev))
        clear()
        push(t('已终止'), 'ok')
        return
      }
      if (p.phase === 'warn' && p.message) {
        push(pmsg(p, t('注意')), 'err')
        return
      }
      if (p.phase === 'exited' || p.phase === 'error') {
        clear()
        if (p.phase === 'error') {
          setRunningIds((ids) => ids.filter((x) => x !== id))
          push(pmsg(p, t('启动失败')), 'err')
        } else {
          setRunningIds((ids) => ids.filter((x) => x !== id))
          push(p.detail ? `${pmsg(p)}：${p.detail}` : pmsg(p, t('游戏已退出')), p.code === 0 ? 'ok' : 'err')
          if (p.crash?.suspects?.length) setCrash({ worldId: id, ...p.crash })
          if (p.shaderCrash) setShaderCrash({ worldId: id })
        }
        return
      }
      setLaunching((prev) => ({ ...prev, [id]: { message: pmsg(p, t('准备中')), pct: p.pct } }))
    })
    return off
  }, [push])

  useEffect(() => {
    if (!busy) setBusyPct({})
  }, [busy])

  const createWorld = async (form: { name: string; mcVersion: string; loader: string }) => {
    const w = await wd.worlds.create(form)
    setWorlds((prev) => [w, ...prev])
    setTargetId(w.id)
    setCreating(false)
    push(tf('已创建「{0}」', w.name))
    return null
  }

  const tryCreateWorld = async (form: { name: string; mcVersion: string; loader: string }) => {
    try {
      return await createWorld(form)
    } catch (e: any) {
      // 名字重复之类的错误留在弹窗里显示
      return cleanErr(e).replace(/^已存在名为/, t('已存在名为'))
    }
  }

  /** 当前身份能不能打开这个世界 */
  const blockReason = (w: World) => {
    if (!identity) return null
    if (w.accountMode !== 'premium') return null
    if (identity.type !== 'premium') return t('需要用正版账号打开这个存档')
    if (w.premiumUuid && identity.uuid !== w.premiumUuid) return t('这个存档属于另一个正版账号')
    return null
  }

  const duplicateWorld = async (w: World, target: 'premium' | 'offline') => {
    try {
      const r = await wd.worlds.duplicate({ id: w.id, target })
      setWorlds((prev) => [r.world, ...prev])
      push(tf('已复制为「{0}」', r.world.name))
    } catch (e: any) {
      push(cleanErr(e))
    }
  }

  const removeWorld = async (w: World) => {
    const res = await wd.worlds.remove(w.id)
    setWorlds((prev) => prev.filter((x) => x.id !== w.id))
    push(tf('已删除「{0}」', w.name))
    // 撤回：从回收站搬回来
    setUndoStack((prev) => [
      ...prev.slice(-2),
      {
        id: `${w.id}-remove-${Date.now()}`,
        label: tf('删除「{0}」', w.name),
        run: async () => {
          const list = await wd.worlds.restore({ world: w, trashPath: res?.trashPath || null })
          setWorlds(list)
        },
      },
    ])
  }

  const runUndo = async () => {
    const top = undoStack[undoStack.length - 1]
    if (!top) { push(t('没有可撤回的操作')); return }
    setUndoStack((prev) => prev.slice(0, -1))
    try {
      await top.run()
      push(tf('已撤回：{0}', top.label), 'ok')
    } catch (e: any) {
      push(cleanErr(e), 'err')
    }
  }

  // 离线时先确认一次，再走真正的安装
  const dropFiles = async (world: World, files: File[]) => {
    const paths = files.map((f) => wd.pathForFile(f)).filter(Boolean)
    if (!paths.length) return
    if (!online && !offlineSkip) {
      const items = await wd.sniff(paths)
      const needsRuntime = items.some((i: any) => ['mod', 'shaderpack'].includes(i.kind))
      if (needsRuntime) {
        setOfflineDrop({ world, files })
        return
      }
    }
    await doInstallFiles(world, files)
  }

  const doInstallFiles = async (world: World, files: File[]) => {
    const paths = files.map((f) => wd.pathForFile(f)).filter(Boolean)
    if (!paths.length) return
    await doInstallPaths(world, paths)
  }

  const doInstallPaths = async (world: World, paths: string[]) => {
    if (!paths.length) return
    setBusy(world.id)
    try {
      const items = await wd.sniff(paths)
      const packs = items.filter((i: any) => i.kind === 'modpack').map((i: any) => i.path)
      if (packs.length) {
        try {
          for (const p of packs) {
            const w = await wd.worlds.importModpack({ path: p })
            setWorlds((prev) => [w, ...prev])
          }
          setBusy(null)
          push(tf('已导入 {0} 个整合包', packs.length))
        } catch (e: any) {
          setBusy(null)
          push(cleanErr(e), 'err')
        }
        return
      }
      const bundles = items.filter((i: any) => ['worldbundle', 'worldbundlezip'].includes(i.kind)).map((i: any) => i.path)
      if (bundles.length) {
        const made = await wd.worlds.importBundle({ paths: bundles })
        setWorlds((prev) => [...made, ...prev])
        setBusy(null)
        push(tf('已从世界包导入 {0} 个世界', made.length))
        return
      }
      const saveDirs = items.filter((i: any) => ['savedir', 'savedirset', 'savezip'].includes(i.kind)).map((i: any) => i.path)
      if (saveDirs.length) {
        const r = await wd.worlds.importSaveFolder({ worldId: world.id, paths: saveDirs })
        setWorlds((prev) => prev.map((x) => (x.id === r.world.id ? r.world : x)))
        setBusy(null)
        push(tf('已导入 {0} 个存档到「{1}」', r.added.length, world.name))
        if (!items.some((i: any) => ['mod', 'shaderpack', 'resourcepack'].includes(i.kind))) return
      }
      const usable = items.filter((i: any) => ['mod', 'shaderpack', 'resourcepack'].includes(i.kind))
      const skipped = items.filter((i: any) => !['mod', 'shaderpack', 'resourcepack'].includes(i.kind))
      if (!usable.length) {
        push(t('无法识别这些文件（支持 .jar 模组、.zip 光影与资源包）'), 'err')
        return
      }
      const { world: updated, conflicts, warnings, notices, replaced: swapped, cancelled } = await wd.worlds.install({ worldId: world.id, items: usable })
      if (cancelled) {
        if (updated) setWorlds((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
        push(t('已终止'), 'ok')
        return
      }
      setWorlds((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))

      if (swapped?.length) setReplaced(swapped)

      if (conflicts?.length) {
        const bad = usable.filter((i: any) => conflicts.some((c: any) => c.filename === i.filename))
        setConflict({ worldId: world.id, items: bad, conflicts })
        return
      }

      const counts = usable.reduce((acc: any, i: any) => {
        acc[i.kind] = (acc[i.kind] || 0) + 1
        return acc
      }, {})
      const summary = Object.entries(counts).map(([k, n]) => tf('{0} 个{1}', n, t(KIND_LABEL[k]))).join(' · ')
      const becameLoader = (!world.loader || world.loader === 'auto') && updated.loader && updated.loader !== 'auto'
      const decided = becameLoader
        ? tf('（已确定为 {0} 世界，检索范围已限定为该加载器）', LOADER_LABEL[updated.loader] || updated.loader)
        : ''
      push(tf('已加入 {0}{1}{2}', summary, decided, skipped.length ? tf('，已跳过 {0} 个文件', skipped.length) : ''))
      const badFormat = usable.find((i: any) => {
        const want = PACK_FORMAT_BY_VERSION[(updated.mcVersion || '').trim()]
        return i.kind === 'resourcepack' && want && i.packFormat && i.packFormat !== want
      })
      if (badFormat) {
        setTimeout(() => push(
          tf('「{0}」的资源包格式是 {1}，这个版本需要 {2}，可能不会生效',
            badFormat.title || badFormat.filename,
            String(badFormat.packFormat),
            String(PACK_FORMAT_BY_VERSION[(updated.mcVersion || '').trim()])),
          'err',
        ), 1400)
      }
      if (notices?.length) setTimeout(() => push(notices[0], 'ok'), 400)
      if (warnings?.length) setTimeout(() => push(warnings[0], 'err'), 900)
    } catch (e: any) {
      push(cleanErr(e), 'err')
    } finally {
      setBusy(null)
    }
  }

  const dropProject = async (world: World, hit: SearchHit) => {
    setBusy(world.id)
    setBusyPct((prev) => ({ ...prev, [world.id]: null }))
    try {
      const { world: updated, warnings, notices, conflicts } = await wd.worlds.addProject({
        worldId: world.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl,
      })
      if (conflicts?.length) {
        setConflict({ worldId: world.id, conflicts, pending: hit })
        return
      }
      setWorlds((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
      const note = [...(notices || []), ...(warnings || [])][0]
      push(tf('已加入「{0}」{1}', hit.title, note ? '；' + note : ''))
    } catch (e: any) {
      push(cleanErr(e) || t('加入失败'), 'err')
    } finally {
      setBusy(null)
    }
  }

  const installReplacement = async (worldId: string, c: any) => {
    const rep = c?.replacement
    if (!rep) return
    setConflict(null)
    setBusy(worldId)
    setBusyPct((prev) => ({ ...prev, [worldId]: null }))
    try {
      const { world: updated, warnings } = await wd.worlds.addProject({
        worldId, projectId: rep.projectId, title: rep.title, iconUrl: c.icon || null,
      })
      setWorlds((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
      push(tf('已改装 {0} 的 {1}', c.title, rep.versionNumber))
      if (warnings?.length) setTimeout(() => push(warnings[0], 'err'), 700)
    } catch (e: any) {
      push(cleanErr(e), 'err')
    } finally {
      setBusy(null)
    }
  }

  // 卡片位置变了就用 FLIP 补间，避免「啪」地跳过去
  useLayoutEffect(() => {
    const nodes = Array.from(gridRef.current?.querySelectorAll('.world') || [])
    const next = new Map<Element, DOMRect>()
    for (const node of nodes) {
      const now = node.getBoundingClientRect()
      const prev = prevRects.current.get(node)
      if (prev && (Math.abs(prev.x - now.x) > 0.5 || Math.abs(prev.y - now.y) > 0.5 || Math.abs(prev.width - now.width) > 0.5)) {
        const dx = prev.x - now.x
        const dy = prev.y - now.y
        const scale = prev.width ? prev.width / now.width : 1
        node.animate(
          [{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transform: 'none' }],
          { duration: 360, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
        )
      }
      next.set(node, now)
    }
    prevRects.current = next
  }, [searchOpen, worlds.length])

  const submitRename = async () => {
    if (!renaming) return
    const value = renaming.value.trim()
    if (!value) { setRenaming({ ...renaming, error: t('名字不能为空') }); return }
    try {
      const prevName = renaming.world.name
      const next = await wd.worlds.rename({ worldId: renaming.world.id, name: value })
      setWorlds((prev) => prev.map((x) => (x.id === next.id ? next : x)))
      setRenaming(null)
      push(t('已重命名'), 'ok')
      if (prevName !== next.name) {
        setUndoStack((prev) => [
          ...prev.slice(-2),
          {
            id: `${next.id}-rename-${Date.now()}`,
            label: tf('重命名为「{0}」', next.name),
            run: async () => {
              const back = await wd.worlds.rename({ worldId: next.id, name: prevName })
              setWorlds((list) => list.map((x) => (x.id === back.id ? back : x)))
            },
          },
        ])
      }
    } catch (e: any) {
      setRenaming({ ...renaming, error: cleanErr(e) })
    }
  }

  const toggleItem = async (world: World, item: any) => {
    try {
      const next = await wd.worlds.toggleItem({
        worldId: world.id, kind: item.bucket, id: item.id, enabled: item.enabled === false,
      })
      setWorlds((prev) => prev.map((x) => (x.id === next.id ? next : x)))
      push(item.enabled === false ? t('已启用') : t('已停用'), 'ok')
    } catch (e: any) {
      push(cleanErr(e), 'err')
    }
  }

  const moveItem = async (world: World, item: any, dir: 'up' | 'down') => {
    try {
      const next = await wd.worlds.moveItem({ worldId: world.id, kind: item.bucket, id: item.id, dir })
      setWorlds((prev) => prev.map((x) => (x.id === next.id ? next : x)))
    } catch (e: any) {
      push(cleanErr(e), 'err')
    }
  }

  const restoreRemoval = async () => {
    if (!removal) return
    const { worldId } = removal
    setRemoval(null)
    try {
      const world = await wd.worlds.restoreItem({ worldId })
      setWorlds((prev) => prev.map((x) => (x.id === world.id ? world : x)))
      push(t('已恢复'))
    } catch (e: any) {
      push(cleanErr(e), 'err')
    }
  }

  // 按住 0.3 秒才出现进度环，环用 0.5 秒绕一圈，绕完（0.8 秒）弹出导入面板
  const loadSaves = useCallback(async () => {
    try {
      const r = await wd.saves.scan({})
      setSavesCache(r)
      return r
    } catch {
      return null
    }
  }, [])

  const startHold = (e: React.PointerEvent) => {
    // 覆盖层插入时浏览器会误发 pointerleave，把指针捕获到按钮上就不会中断
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
    cancelHold()
    holdFired.current = false
    holdStartAt.current = Date.now()
    ringTimer.current = window.setTimeout(() => setHoldNew(Date.now()), HOLD_RING_DELAY)
    prefetchTimer.current = window.setTimeout(() => { loadSaves() }, HOLD_PREFETCH)
    holdTimer.current = window.setTimeout(() => {
      holdFired.current = true
      setHoldNew(0)
      setImportOpen(true)
    }, HOLD_DIALOG_DELAY)
  }
  const cancelHold = () => {
    if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null }
    if (ringTimer.current) { clearTimeout(ringTimer.current); ringTimer.current = null }
    if (nearTimer.current) { clearTimeout(nearTimer.current); nearTimer.current = null }
    if (prefetchTimer.current) { clearTimeout(prefetchTimer.current); prefetchTimer.current = null }
    setHoldNew(0)
  }


  // 拖拽高亮的兜底清理：drop / dragend / 拖出窗口都可能收不到 dragleave
  useEffect(() => {
    const clear = () => setStageDrag(false)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
      window.removeEventListener('blur', clear)
    }
  }, [])

  // 搜索面板：点面板外任何地方关闭
  // 用全局监听而不是遮罩，否则遮罩会挡住文件拖拽的落点
  useEffect(() => {
    if (!searchOpen) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null
      if (!t) return
      if (t.closest('.panel') || t.closest('.omni')) return
      setSearchOpen(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [searchOpen])

  useEffect(() => {
    wd.net.status().then((r: any) => setOnline(Boolean(r?.online))).catch(() => {})
    const off = wd.net.onStatus((r: any) => setOnline(Boolean(r?.online)))
    return off
  }, [])

  // 重新联上网之后，「本次离线不再提示」的标记清掉
  useEffect(() => {
    if (online) setOfflineSkip(false)
  }, [online])

  useEffect(() => {
    const off = wd.onProgress((p: any) => {
      if (p?.worldId !== 'pack') return
      setPackRunning({ pct: p.pct || 0, message: p.message || t('正在打包') })
    })
    return off
  }, [])

  const beginPack = async () => {
    if (!packIds.length) { setPackEmpty(true); return }
    const d = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`
    const name = `worlDrop-${stamp}`
    setPackName(name)
    setPackOut(await wd.pack.defaultOut({ name }))
    setPackAsk(true)
  }

  const runPack = async () => {
    const name = packName.trim()
    if (!name) return
    setPackAsk(false)
    // 文件名可能被改过，输出路径跟着换（仍默认在同一个目录）
    const dir = packOut.replace(/\/[^/]+$/, '')
    const finalOut = `${dir}/${name.replace(/\.zip$/i, '')}.zip`
    setPackRunning({ pct: 0, message: t('正在打包') })
    try {
      const r = await wd.pack.create({ worldIds: packIds, outPath: finalOut })
      setPackRunning(null)
      setPackDone(r)
      setPackMode(false)
      setPackIds([])
    } catch (e: any) {
      setPackRunning(null)
      push(cleanErr(e), 'err')
    }
  }

  const moveWorld = async (worldId: string, targetId: string, side: 'before' | 'after') => {
    const from = worlds.findIndex((w) => w.id === worldId)
    let to = worlds.findIndex((w) => w.id === targetId)
    if (from < 0 || to < 0) return
    if (side === 'after') to += 1
    if (from < to) to -= 1
    if (from === to) return
    const next = [...worlds]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    setWorlds(next)
    try { await wd.worlds.reorder({ worldId, toIndex: to }) } catch {}
  }

  const changeVersion = async (world: World, mcVersion: string) => {
    setMigrate({ world, running: true, message: t('准备迁移'), pct: 0, report: null })
    try {
      const res = await wd.worlds.changeVersion({ worldId: world.id, mcVersion })
      if (res?.cancelled) {
        setMigrate((prev) => (prev ? { ...prev, running: false, message: t('已终止') } : prev))
        if (res.world) setWorlds((prev) => prev.map((x) => (x.id === res.world.id ? res.world : x)))
        return
      }
      setWorlds((prev) => prev.map((x) => (x.id === res.world.id ? res.world : x)))
      setMigrate((prev) => (prev ? { ...prev, running: false, world: res.world, message: t('迁移完成'), pct: 1, report: res.report } : prev))
      // 迁移前挂起的模组，版本对上之后自动装上
      if (pendingInstall && pendingInstall.worldId === world.id) {
        const hit = pendingInstall.hit
        setPendingInstall(null)
        try {
          const r = await wd.worlds.addProject({
            worldId: world.id, projectId: hit.projectId, title: hit.title, iconUrl: hit.iconUrl,
          })
          if (r.world) setWorlds((prev) => prev.map((x) => (x.id === r.world.id ? r.world : x)))
          if (r.conflicts?.length) {
            setConflict({ worldId: world.id, conflicts: r.conflicts, pending: hit })
          } else {
            push(tf('已加入「{0}」', hit.title))
          }
        } catch (e: any) {
          push(cleanErr(e), 'err')
        }
      }
    } catch (e: any) {
      setMigrate((prev) => (prev ? { ...prev, running: false, message: cleanErr(e) } : prev))
    }
  }

  // 打包模式里对多个选中世界批量迁移：逐个执行，弹窗里显示当前正在迁的世界
  const runBatchMigrate = async (targets: World[], v: string) => {
    let done = 0
    for (const w of targets) {
      setMigrate({ world: w, running: true, message: t('准备迁移'), pct: 0, report: null })
      try {
        const res = await wd.worlds.changeVersion({ worldId: w.id, mcVersion: v })
        if (!res?.cancelled) {
          setWorlds((prev) => prev.map((x) => (x.id === res.world.id ? res.world : x)))
          done++
        }
      } catch (e: any) {
        // 单个失败不影响后面的
      }
    }
    setMigrateBatch(null)
    setMigrate(null)
    setPackMode(false)
    setPackIds([])
    push(tf('已迁移 {0} 个世界', done), 'ok')
  }

  const runPackDelete = async () => {
    const targets = worlds.filter((w) => packIds.includes(w.id))
    for (const w of targets) await removeWorld(w)
    setPackMode(false)
    setPackIds([])
  }

  const disableSuspects = async () => {
    if (!crash) return
    const files = crash.suspects.map((s) => s.path)
    setCrash(null)
    try {
      const res = await wd.worlds.recover({ worldId: crash.worldId, files })
      setWorlds((prev) => prev.map((x) => (x.id === res.world.id ? res.world : x)))
      push(tf('已禁用 {0} 个可疑模组，可再次尝试启动', res.disabled.length))
    } catch (e: any) {
      push(cleanErr(e), 'err')
    }
  }

  useEffect(() => {
    const off = wd.onJavaProgress((p: any) => { if (p?.message) setJavaBusy(pmsg(p)) })
    return off
  }, [])

  const refreshJava = async () => {
    try { setJavas(await wd.java.list()) } catch {}
  }

  const installJava = async () => {
    setJavaBusy(t('准备中…'))
    try {
      await wd.java.install(21)
      await refreshJava()
      setJavaBusy(null)
      push(t('Java 安装完成，可以启动游戏'))
    } catch (e: any) {
      setJavaBusy(null)
      push(cleanErr(e), 'err')
    }
  }

  const loadVersions = async () => {
    try {
      const v = await wd.meta.versions()
      if (v?.length) {
        setVersions(v)
        setVersionsFallback(false)
      }
    } catch {
      // 拉不到就保留内置列表，但要让用户知道，而不是安静地显示旧版本
      setVersionsFallback(true)
    }
  }

  const changeSetting = async (patch: {
    theme?: 'light' | 'dark'
    lang?: 'zh' | 'en'
    playerName?: string
    memoryMB?: number
  }) => {
    if (patch.theme) {
      setTheme(patch.theme)
      document.documentElement.dataset.theme = patch.theme
    }
    if (patch.lang) {
      setLang(patch.lang)
      setLangGlobal(patch.lang)
    }
    if (patch.playerName !== undefined) {
      setPlayerName(patch.playerName)
    }
    if (patch.memoryMB !== undefined) setMemoryMB(patch.memoryMB)
    try { await wd.settings.set(patch) } catch {}
  }

  const openTray = (world: World, rect: DOMRect) => {
    if (trayTimer.current) window.clearTimeout(trayTimer.current)
    setTray({ world, rect })
  }

  const keepTray = () => {
    if (trayTimer.current) window.clearTimeout(trayTimer.current)
  }

  const closeTraySoon = () => {
    // 正在拖东西时绝不能收起托盘：拖拽源一旦从 DOM 里消失，浏览器会直接取消这次拖拽
    if (dragItem) return
    if (trayTimer.current) window.clearTimeout(trayTimer.current)
    trayTimer.current = window.setTimeout(() => setTray(null), 220)
  }

  const removeItemNow = async (item: { worldId: string; filename: string; bucket: string; title: string }) => {
    try {
      const res = await wd.worlds.removeItem({
        worldId: item.worldId, filename: item.filename, bucket: item.bucket,
      })
      setWorlds((prev) => prev.map((x) => (x.id === res.world.id ? res.world : x)))
      setTray((cur) => (cur && cur.world.id === res.world.id ? { ...cur, world: res.world } : cur))
      if (res.impact?.length) {
        setRemoval({ worldId: res.world.id, title: item.title, impact: res.impact })
      } else {
        push(tf('已移除「{0}」', item.title))
      }
    } catch (e: any) {
      push(cleanErr(e), 'err')
    }
  }



  const confirmRemoveModule = async () => {
    const m = moduleConfirm
    if (!m) return
    setModuleConfirm(null)
    try {
      await wd.modules.remove(m.id)
      if (activeModule?.id === m.id) setActiveModule(null)
      await refreshModules()
      push(tf('已删除模块「{0}」', m.name))
    } catch (err: any) {
      push(cleanErr(err), 'err')
    }
  }



  const forceInstall = async () => {
    if (!conflict) return
    const { worldId, items, pending } = conflict as any
    setConflict(null)
    setBusy(worldId)
    try {
      if (pending) {
        const r = await wd.worlds.addProject({
          worldId, projectId: pending.projectId, title: pending.title, iconUrl: pending.iconUrl, force: true,
        })
        setWorlds((prev) => prev.map((x) => (x.id === r.world.id ? r.world : x)))
        push(t('已放入，但可能不会在游戏中生效'))
        return
      }
      const res = await wd.worlds.install({ worldId, items, force: true })
      setWorlds((prev) => prev.map((x) => (x.id === res.world.id ? res.world : x)))
      push(t('已放入，但不会在游戏中生效'))
    } catch (e: any) {
      push(cleanErr(e), 'err')
    } finally {
      setBusy(null)
    }
  }

  const startWorld = async (w: World, allowMismatch = false) => {
    if (!allowMismatch && identity) {
      if (w.accountMode === 'premium') {
        if (identity.type !== 'premium') {
          setNotice({
            title: t('离线状态无法打开'),
            body: t('这个存档创建于正版模式，登录正版账号后即可打开。'),
            action: 'login',
          })
          return
        }
        if (w.premiumUuid && identity.uuid !== w.premiumUuid) {
          setNotice({
            title: t('账号不匹配'),
            body: t('这个存档属于另一个正版账号。可以用右键菜单把它复制一份给当前账号。'),
          })
          return
        }
      } else if (identity.type === 'premium') {
        setIdentityWarn({ world: w, kind: 'offlineWorldPremium' })
        return
      }
    }
    if (runningIds.includes(w.id)) {
      await wd.worlds.stop(w.id)
      setRunningIds((ids) => ids.filter((x) => x !== w.id))
      push(t('已请求关闭游戏'))
      return
    }
    // 先本地置顶，和主进程落盘保持一致，避免启动后列表跳一下
    setWorlds((prev) => [w, ...prev.filter((x) => x.id !== w.id)])
    setLaunching((prev) => ({ ...prev, [w.id]: { message: t('准备启动') } }))
    try {
      await wd.worlds.launch(w.id, { allowMismatch })
    } catch (e: any) {
      const msg = cleanErr(e)
      setLaunching((prev) => {
        const next = { ...prev }
        delete next[w.id]
        return next
      })
      push(msg, 'err')
    }
  }

  const bestJava = javas.length ? Math.max(...javas.map((j) => j.major)) : 0

  const targetWorld = worlds.find((w) => w.id === targetId) || worlds[0] || null

  if (booting) {
    return (
      <div className="boot">
        <Logo />
      </div>
    )
  }

  if (!onboarded) {
    return (
      <Onboarding
        lang={lang}
        onLang={(l) => { void changeSetting({ lang: l }) }}
        javas={javas}
        versions={versions}
        onImported={async () => { setWorlds(await wd.worlds.list()) }}
        onError={(msg) => push(msg, 'err')}
        onRefreshJava={async () => setJavas(await wd.java.list())}
        onDone={async () => {
          await wd.onboarding.done()
          setOnboarded(true)
        }}
      />
    )
  }

  return (
    <div
      className={`app ${searchOpen ? 'panel-open' : ''} ${activeModule ? 'module-active' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={async (e) => {
        // 落在 header 等非 stage 区域时，也只有模块文件夹会在这里安装
        if (e.defaultPrevented || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        const paths = Array.from(e.dataTransfer.files || []).map((f) => wd.pathForFile(f)).filter(Boolean)
        if (!paths.length) return
        try {
          const items = await wd.sniff(paths)
          const mods = items.filter((i: any) => i.kind === 'module')
          if (!mods.length) return
          setBusy('module')
          for (const m of mods) await wd.modules.install({ path: m.path })
          await refreshModules()
          push(tf('已安装 {0} 个模块', mods.length))
          setModuleMenu(true)
        } catch (err: any) {
          push(cleanErr(err), 'err')
        } finally {
          setBusy(null)
        }
      }}
    >
      <header className="bar">
        <div className={`launcher ${modules.length > 2 ? 'dense' : ''}`}>
          <div className="app-logo worl">
            <button
              className="app-logo-hit"
              title={activeModule ? t('回到世界') : t('模块管理器')}
              onClick={() => {
                setModuleOverflowOpen(false)
                if (activeModule) {
                  setActiveModule(null)
                  setModuleMenu(false)
                  return
                }
                setModuleMenu((v) => !v)
              }}
            >
              <Logo />
              <span className="wordmark">worlDrop</span>
              <em className="tag">{`v${__APP_VERSION__}`}</em>
            </button>
            {!online && (
              <span className="net-badge" title={t('未联网')}>
                <i className="net-dot" />
                {t('离线中')}
              </span>
            )}
            {moduleMenu && (
              <div className="module-menu" onClick={(e) => e.stopPropagation()}>
                <div className="module-menu-head">
                  <strong>{t('模块')}</strong>
                  <span>{modules.length}</span>
                </div>
                {modules.length === 0 && (
                  <p className="module-menu-empty">{t('还没有模块')}</p>
                )}
                {modules.map((m) => (
                  <div className="module-item" key={m.id}>
                    <button className="module-open" onClick={() => openModule(m)}>
                      <span className="module-icon">
                        {m.icon ? <img src={`wdmod://${m.id}/${m.icon}`} alt="" /> : m.name.slice(0, 1)}
                      </span>
                      <span className="module-name">
                        <strong>{m.name}</strong>
                        <em>{m.version || m.id}</em>
                      </span>
                    </button>
                    <button
                      className="module-remove"
                      title={t('删除模块')}
                      aria-label={t('删除模块')}
                      onClick={async () => {
                        setModuleConfirm(m)
                      }}
                    >
                      <span className="module-x">✕</span>
                    </button>
                  </div>
                ))}
                <p className="module-menu-hint">{t('把模块文件夹拖到窗口里即可安装')}</p>
              </div>
            )}
          </div>
          {(modules.length > 2 ? modules.slice(0, 2) : modules).map((m) => (
            <button
              key={m.id}
              className={`app-logo mod ${activeModule?.id === m.id ? 'active' : ''}`}
              title={m.name}
              onClick={() => openModule(m)}
            >
              <span className="app-logo-icon">
                {(m.logo || m.icon) ? <img src={`wdmod://${m.id}/${m.logo || m.icon}`} alt="" /> : m.name.slice(0, 1)}
              </span>
              <span className="wordmark">{m.name}</span>
              <em className="tag module-tag">{m.version}</em>
            </button>
          ))}
          {modules.length > 2 && (
            <button
              className={`module-more ${moduleOverflowOpen ? 'open' : ''}`}
              onClick={toggleModuleOverflow}
              aria-expanded={moduleOverflowOpen}
              aria-label={moduleOverflowOpen ? t('收起其他模块') : t('显示其他模块')}
              title={moduleOverflowOpen ? t('收起其他模块') : t('显示其他模块')}
            >
              <span className="module-more-dots"><i /><i /><i /></span>
            </button>
          )}
          {moduleOverflowOpen && modules.slice(2).map((m, i) => (
            <button
              key={m.id}
              className={`app-logo mod module-extra ${activeModule?.id === m.id ? 'active' : ''}`}
              style={{ animationDelay: `${i * 45}ms` }}
              title={m.name}
              onClick={() => openModule(m)}
            >
              <span className="app-logo-icon">
                {(m.logo || m.icon) ? <img src={`wdmod://${m.id}/${m.logo || m.icon}`} alt="" /> : m.name.slice(0, 1)}
              </span>
              <span className="wordmark">{m.name}</span>
              <em className="tag module-tag">{m.version}</em>
            </button>
          ))}
        </div>
        {!activeModule && (
          <button className={`omni ${moduleOverflowOpen ? 'omni-hidden' : ''}`} onClick={() => setSearchOpen((v) => !v)}>
            <IconSearch />
            <span>{t('搜索模组、光影…')}</span>
            <kbd>⌘K</kbd>
          </button>
        )}
        <div className="bar-right">
          <button
            className={`offline-chip ${account ? 'premium' : ''}`}
            title={account ? t('已登录正版账号') : t('离线模式：只能单人游戏')}
            onClick={() => { if (account) setAuthOpen(true); else setAuthOpen(true) }}
          >
            <span className="dot" />
            {account ? tf('正版 · {0}', account.name)
              : playerName ? tf('离线 · {0}', playerName) : t('离线模式')}
          </button>
          <button
            className={`offline-chip java-chip ${bestJava ? '' : 'warn'}`}
            onClick={() => setJavaOpen(true)}
            title={t('查看或安装 Java')}
          >
            <span className="dot" />
            {bestJava ? `Java ${bestJava}` : t('无 Java')}
          </button>
          <button className="ghost" onClick={() => setSettingsOpen(true)}>{t('设置')}</button>
        </div>
      </header>

      <div className={`workspace ${activeModule ? 'module-open' : ''}`}>
        <div className="workspace-pane home">
          <main
            className={`stage ${stageDrag ? 'stage-drop' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          // 拖到世界卡片上时不显示整页的虚线框，避免以为落点在空白处
          if (!(e.target as HTMLElement).closest('.world')) setStageDrag(true)
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return
          setStageDrag(false)
        }}
        onDrop={async (e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          setStageDrag(false)
          // 从世界卡片冒泡上来的不处理，卡片自己已经装过了
          if ((e.target as HTMLElement).closest('.world')) return
          e.preventDefault()
          const paths = Array.from(e.dataTransfer.files || []).map((f) => wd.pathForFile(f)).filter(Boolean)
          if (!paths.length) return
          const items = await wd.sniff(paths)
          const mods = items.filter((i: any) => i.kind === 'module')
          if (mods.length) {
            setBusy('module')
            try {
              for (const m of mods) await wd.modules.install({ path: m.path })
              await refreshModules()
              push(tf('已安装 {0} 个模块', mods.length))
              setModuleMenu(true)
            } catch (err: any) {
              push(cleanErr(err), 'err')
            } finally {
              setBusy(null)
            }
            return
          }
          const skins = items.filter((i: any) => i.kind === 'skin')
          if (skins.length === 1) {
            // 拖进来的是一张皮肤：问一下要装到哪里
            const dataUrl = await wd.readAsDataUrl(skins[0].path).catch(() => null)
            if (skins.length && identity?.type === 'premium') {
              setRipple({ x: e.clientX, y: e.clientY })
              window.setTimeout(() => setRipple(null), 900)
              setSkinOfficial(true)
              return
            }
            if (dataUrl) {
              // 落点开始蔓延，然后和"全选"一样勾选世界
              setRipple({ x: e.clientX, y: e.clientY })
              setSkinMode({ dataUrl, fileName: skins[0].filename || 'skin.png' })
              setPackMode(false)
              setPackIds(worlds.map((w) => w.id))
              return
            }
          }
          const packs = items.filter((i: any) => i.kind === 'modpack').map((i: any) => i.path)
          if (packs.length) {
            setBusy('import')
            try {
              for (const p of packs) {
                const w = await wd.worlds.importModpack({ path: p })
                setWorlds((prev) => [w, ...prev])
              }
              push(tf('已导入 {0} 个整合包', packs.length))
            } catch (err: any) {
              push(cleanErr(err), 'err')
            } finally {
              setBusy(null)
            }
            return
          }
          const bundles = items.filter((i: any) => ['worldbundle', 'worldbundlezip'].includes(i.kind)).map((i: any) => i.path)
          if (bundles.length) {
            setBusy('import')
            try {
              const made = await wd.worlds.importBundle({ paths: bundles })
              setWorlds((prev) => [...made, ...prev])
              push(tf('已从世界包导入 {0} 个世界', made.length))
            } catch (err: any) {
              push(cleanErr(err), 'err')
            } finally {
              setBusy(null)
            }
            return
          }
          const saveDirs = items.filter((i: any) => ['savedir', 'savedirset', 'savezip'].includes(i.kind)).map((i: any) => i.path)
          if (!saveDirs.length) {
            push(t('把模组或光影拖到世界卡片上；这里只接受存档文件夹'), 'err')
            return
          }
          setBusy('import')
          try {
            let count = 0
            for (const p of saveDirs) {
              const made = await wd.worlds.createFromSave({ path: p })
              const list = Array.isArray(made) ? made : [made]
              count += list.length
              setWorlds((prev) => [...list, ...prev])
            }
            push(tf('已从存档创建 {0} 个世界', count))
          } catch (err: any) {
            push(cleanErr(err), 'err')
          } finally {
            setBusy(null)
          }
        }}
      >
        <div className="stage-head">
          <h1>{t('我的世界')}</h1>
          <span className="count">{worlds.length}</span>
          <p className="hint">{t('将 .jar 或 .zip 文件拖至任意世界卡片即可加入')}</p>
        </div>

        <div className="grid" ref={gridRef}>
          {!searchOpen && (
          <button
            className={`world new ${holdNew ? 'holding' : ''}`}
            onClick={() => {
              if (holdFired.current) { holdFired.current = false; return }
              // 按住了 80% 以上的时长才松手，也按长按处理
              const held = Date.now() - holdStartAt.current
              if (holdStartAt.current && held >= HOLD_NEAR_DONE) {
                setCreating(false)
                setImportOpen(true)
                return
              }
              setCreating(true)
            }}
            onPointerDown={startHold}
            onPointerUp={cancelHold}
            onPointerCancel={cancelHold}
          >
            {holdNew > 0 && <HoldFill duration={HOLD_SWEEP} />}
            <span className="plus"><IconPlus /></span>
            <strong>{t('新建世界')}</strong>
            <small>{t('选择游戏版本，从空世界开始')}</small>
            <span className="hold-hint">{t('长按可导入已有世界')}</span>
          </button>
          )}
          {worlds.map((w) => (
            <div key={`slot-${w.id}`} className={`world-slot ${(packMode || skinMode) ? 'picking' : ''} ${packIds.includes(w.id) ? 'selected' : ''}`}>
            <WorldCard
              world={w}
              blocked={blockReason(w)}
              busy={busy === w.id}
              busyPct={busy === w.id ? busyPct[w.id] : undefined}
              dragOver={dragOver === w.id}
              onDragOver={(e) => {
                e.preventDefault()
                if (e.dataTransfer.types.includes('application/x-wd-world')) {
                  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
                  const side = e.clientX < box.left + box.width / 2 ? 'before' : 'after'
                  setDropHint({ id: w.id, side })
                  e.dataTransfer.dropEffect = 'move'
                  return
                }
                e.dataTransfer.dropEffect = 'copy'
                setDragOver(w.id)
              }}
              onDragLeave={() => setDragOver((cur) => (cur === w.id ? null : cur))}
              onDrop={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setStageDrag(false)
                setDragOver(null)
                if (e.dataTransfer.types.includes('application/x-wd-world')) {
                  const id = e.dataTransfer.getData('application/x-wd-world')
                  const side = dropHint?.side || 'before'
                  setDropHint(null)
                  setDragWorld(null)
                  if (id && id !== w.id) moveWorld(id, w.id, side)
                  return
                }
                const raw = e.dataTransfer.getData('application/x-wd-project')
                if (raw) { dropProject(w, JSON.parse(raw)); return }
                const files = Array.from(e.dataTransfer.files || [])
                const png = files.find((f) => /\.png$/i.test(f.name))
                if (png && files.length === 1) {
                  const path = wd.pathForFile(png)
                  void (async () => {
                    const items = await wd.sniff([path])
                    const item = items[0]
                    if (item?.kind !== 'skin') { dropFiles(w, files); return }
                    if (identity?.type === 'premium') { setSkinOfficial(true); return }
                    const dataUrl = await wd.readAsDataUrl(path)
                    const r = await wd.skin.applyLocal({ worldIds: [w.id], dataUrl, fileName: item.filename })
                    const ok = r.written?.length || 0
                    push(ok ? `已把皮肤写入「${w.name}」` : `「${w.name}」缺少皮肤模组，没装上`)
                    setWorlds(await wd.worlds.list())
                  })()
                  return
                }
                dropFiles(w, files)
              }}
              launching={launching[w.id]}
              running={runningIds.includes(w.id)}
              onTrayEnter={openTray}
              onTrayLeave={closeTraySoon}
              onPlay={() => startWorld(w)}
              onRemove={() => setConfirmDelete(w)}
              onChangeVersion={() => setMigrate({ world: w, running: false, message: '', pct: 0, report: null })}
              onWorldDragStart={(e) => {
                e.dataTransfer.setData('application/x-wd-world', w.id)
                e.dataTransfer.effectAllowed = 'move'
                setDragWorld(w.id)
              }}
              onWorldDragEnd={() => { setDragWorld(null); setDropHint(null) }}
              onContextMenu={(e: React.MouseEvent) => setCardMenu({ x: e.clientX, y: e.clientY, world: w })}
              dropSide={dropHint?.id === w.id ? dropHint.side : null}
              dragging={dragWorld === w.id}
            />
            {(packMode || skinMode) && (
              <>
                <div
                  className="pack-veil"
                  onClick={() =>
                    setPackIds((prev) => (prev.includes(w.id) ? prev.filter((x) => x !== w.id) : [...prev, w.id]))
                  }
                />
                <span className={`pack-check ${packIds.includes(w.id) ? 'on' : ''}`}>
                  {packIds.includes(w.id) ? <IconCheck /> : null}
                </span>
              </>
            )}
            </div>
          ))}
        </div>
          </main>
        </div>

        <div className={`workspace-pane module ${activeModule ? 'on' : ''}`}>
          {modulePane && (
            <iframe
              key={modulePane.id}
              ref={moduleFrameRef}
              className="module-frame"
              title={modulePane.name}
              src={`wdmod://${modulePane.id}/${modulePane.entry}?lang=${lang}`}
              onLoad={sendModuleInit}
            />
          )}
        </div>
      </div>

      {moduleConfirm && (
        <div className="overlay" onClick={() => setModuleConfirm(null)}>
          <div className="dialog module-confirm" onClick={(e) => e.stopPropagation()}>
            <div className="module-confirm-head">
              <span className="module-confirm-icon">
                {(moduleConfirm.logo || moduleConfirm.icon)
                  ? <img src={`wdmod://${moduleConfirm.id}/${moduleConfirm.logo || moduleConfirm.icon}`} alt="" />
                  : moduleConfirm.name.slice(0, 1)}
              </span>
              <div>
                <h3>{t('删除模块？')}</h3>
                <strong className="module-confirm-name">{moduleConfirm.name}</strong>
              </div>
            </div>
            <p className="dialog-note">
              {tf('模块「{0}」的文件会被删除，之后可以重新拖入安装。', moduleConfirm.name)}
            </p>
            <div className="dialog-actions">
              <button className="ghost" onClick={() => setModuleConfirm(null)}>{t('取消')}</button>
              <HoldButton label={t('删除')} ms={1300} onComplete={() => void confirmRemoveModule()} />
            </div>
          </div>
        </div>
      )}

      {moduleSkin && (
        <div className="overlay" onClick={() => { if (!moduleSkinBusy) setModuleSkin(null) }}>
          <div className="dialog module-import" onClick={(e) => e.stopPropagation()}>
            <h3>{t('导入到哪个世界？')}</h3>
            <p className="dialog-note">{t('选一个世界，皮肤会直接写进它的 CustomSkinLoader。')}</p>
            {worlds.length === 0 ? (
              <p className="dialog-note">{t('还没有世界，先去新建一个。')}</p>
            ) : (
              <div className="module-world-list">
                {worlds.map((w) => (
                  <button
                    key={w.id}
                    className="module-world"
                    disabled={Boolean(moduleSkinBusy)}
                    onClick={async () => {
                      setModuleSkinBusy(w.id)
                      try {
                        const r = await wd.skin.applyLocal({ worldIds: [w.id], dataUrl: moduleSkin.dataUrl, fileName: moduleSkin.fileName })
                        push(r?.message || tf('皮肤已导入「{0}」', w.name))
                        setModuleSkin(null)
                      } catch (err: any) {
                        push(cleanErr(err), 'err')
                      } finally {
                        setModuleSkinBusy('')
                      }
                    }}
                  >
                    <strong>{w.name}</strong>
                    <span>{w.mcVersion} · {LOADER_LABEL[w.loader] || w.loader}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="actions">
              <button className="ghost" onClick={() => setModuleSkin(null)} disabled={Boolean(moduleSkinBusy)}>{t('取消')}</button>
            </div>
          </div>
        </div>
      )}

      <SearchPanel
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        versions={versions}
        target={targetWorld}
        worldLoader={targetWorld?.loader}
        worlds={worlds}
        onTargetChange={setTargetId}
        onAdd={(hit) => targetWorld && dropProject(targetWorld, hit)}
      />

      {tray && (
        <ModTray
          world={worlds.find((w) => w.id === tray.world.id) || tray.world}
          rect={tray.rect}
          onToggle={(item) => toggleItem(tray.world, item)}
          onMove={(item, dir) => moveItem(tray.world, item, dir)}
          onEnter={keepTray}
          onLeave={closeTraySoon}
          onDragStart={(item, e) => {
            setDragItem(item)
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', item.filename)
          }}
          onDragEnd={() => { setDragItem(null); setTrashHot(false) }}
        />
      )}

      {dragItem && (
        <div
          className={`trash-zone ${trashHot ? 'hot' : ''}`}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setTrashHot(true) }}
          onDragEnter={(e) => { e.preventDefault(); setTrashHot(true) }}
          onDragLeave={() => setTrashHot(false)}
          onDrop={(e) => {
            e.preventDefault()
            const item = dragItem
            setDragItem(null)
            setTrashHot(false)
            if (item) setAskRemove(item)
          }}
        >
          <IconTrash />
          <span>{trashHot ? t('松开以移除') : t('拖至此处移除')}</span>
        </div>
      )}

      {migrate && (
        <MigrateDialog
          state={migrate}
          versions={versions}
          onStart={(v: string) => {
            if (migrateBatch) runBatchMigrate(migrateBatch.targets, v)
            else changeVersion(migrate.world, v)
          }}
          onCancel={() => wd.job.cancel()}
          onClose={() => { setMigrate(null); setMigrateBatch(null) }}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title={t('删除世界')}
          body={tf('「{0}」及其中的存档、模组与配置将一并删除，删除后可以从回收站找回', confirmDelete.name)}
          confirmLabel={t('删除')}
          hold
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => {
            const w = confirmDelete
            setConfirmDelete(null)
            await removeWorld(w)
          }}
        />
      )}

      {removal && (
        <RemovalDialog
          removal={removal}
          onRestore={restoreRemoval}
          onClose={() => { push(tf('已移除「{0}」', removal.title)); setRemoval(null) }}
        />
      )}

      {replaced && (
        <ReplacedDialog replaced={replaced} onClose={() => setReplaced(null)} />
      )}


      {packMode && <div className="pack-overlay" aria-hidden="true" />}

      {/* 右下角打包入口 */}
      {!packMode && !packRunning && (
        <button
          className="pack-fab"
          onClick={() => {
            setPackIds(worlds.map((w) => w.id))
            setPackMode(true)
          }}
        >
          <IconBox />
          <span>{t('全选')}</span>
        </button>
      )}

      {skinOfficial && (
        <div className="overlay" onClick={() => setSkinOfficial(false)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>正版账号请到官网换皮肤</h3>
            <p className="dialog-note">
              你登录的是正版账号。皮肤由微软账号管理，启动器不替你改。
            </p>
            <p className="dialog-note">打开下面的页面，上传图片即可立即生效。</p>
            <div className="dialog-actions">
              <button className="ghost" onClick={() => setSkinOfficial(false)}>知道了</button>
              <button
                className="primary"
                onClick={() => {
                  wd.openExternal('https://www.minecraft.net/en-us/msa/minecraft/profile/skins')
                  setSkinOfficial(false)
                }}
              >
                打开官网
              </button>
            </div>
          </div>
        </div>
      )}

      {skinMode && (
        <div className="pack-bar skin-bar">
          <img className="skin-bar-thumb" src={skinMode.dataUrl} alt="" />
          <span className="pack-count">{tf('已选 {0} 个世界', packIds.length)}</span>
          <button
            className="pack-start"
            disabled={!packIds.length || Boolean(skinBusy)}
            onClick={async () => {
              setSkinBusy('local')
              try {
                const r = await wd.skin.applyLocal({ worldIds: packIds, dataUrl: skinMode.dataUrl, fileName: skinMode.fileName })
                const ok = r.written?.length || 0
                const miss = r.missingMod?.length || 0
                push(`已写入 ${ok} 个世界${miss ? `，${miss} 个没装上皮肤模组` : ''}`)
                setWorlds(await wd.worlds.list())
                setSkinMode(null); setPackIds([]); setRipple(null)
              } catch (e: any) { push(cleanErr(e), 'err') } finally { setSkinBusy('') }
            }}
          >
            {skinBusy === 'local' ? '写入中…' : '写入世界'}
          </button>
          <button className="pack-cancel" onClick={() => { setSkinMode(null); setPackIds([]); setRipple(null) }}>取消</button>
        </div>
      )}

      {packMode && (
        <div className="pack-bar">
          {packRunning ? (
            <div className="pack-progress">
              <div className="pack-progress-head">
                <strong>{t(packRunning.message || '正在打包')}</strong>
                <span>{packRunning.pct}%</span>
              </div>
              <div className="pack-progress-track">
                <i style={{ width: `${packRunning.pct}%` }} />
              </div>
            </div>
          ) : packIds.length === 0 ? (
            <>
              <button
                className="pack-start"
                onClick={() => {
                  const all = worlds.filter((w) => !packIds.includes(w.id)).map((w) => w.id)
                  setPackIds(all)
                }}
              >
                {t('全选')}
              </button>
              <button
                className="pack-cancel"
                onClick={() => { setPackMode(false); setPackIds([]) }}
              >
                {t('取消全选')}
              </button>
            </>
          ) : (
            <>
              <span className="pack-count">{tf('已选 {0} 个世界', packIds.length)}</span>
              <button className="pack-start" onClick={beginPack}>{t('打包')}</button>
              <button
                className="pack-start"
                onClick={() => {
                  const selected = worlds.filter((w) => packIds.includes(w.id))
                  if (selected.length === 1) {
                    setMigrateBatch(null)
                    setMigrate({ world: selected[0], running: false, message: '', pct: 0, report: null })
                  } else {
                    setMigrateBatch({ targets: selected })
                    setMigrate({ world: selected[0], running: false, message: '', pct: 0, report: null })
                  }
                }}
              >
                {t('升级世界')}
              </button>
              <HoldButton label={t('删除')} onComplete={runPackDelete} />
              <button
                className="pack-cancel"
                onClick={() => { setPackMode(false); setPackIds([]) }}
              >
                {t('取消全选')}
              </button>
            </>
          )}
        </div>
      )}

      {/* 命名 */}
      {packAsk && (
        <div className="overlay" onClick={() => setPackAsk(false)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t('打包世界')}</h3>
            <label>
              {t('文件名')}
              <input
                value={packName}
                onChange={(e) => setPackName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') runPack() }}
              />
            </label>
            <p className="dialog-note">{tf('将保存到：{0}', packOut.replace(/\/[^/]+$/, ''))}</p>
            <div className="dialog-actions">
              <button className="linkish" onClick={async () => {
                const p = await wd.pack.pickOut({ defaultName: packName })
                if (p) { setPackOut(p); setPackName(p.split('/').pop().replace(/\.zip$/i, '')) }
              }}>{t('更改位置')}</button>
              <span style={{ flex: 1 }} />
              <button className="ghost" onClick={() => setPackAsk(false)}>{t('取消')}</button>
              <button className="primary" disabled={!packName.trim()} onClick={runPack}>{t('开始打包')}</button>
            </div>
          </div>
        </div>
      )}

      {/* 没有选中世界 */}
      {offlineDrop && (
        <div className="overlay" onClick={() => setOfflineDrop(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t('当前未联网')}</h3>
            <p className="dialog-note">
              {tf('无法下载「{0}」需要的运行环境，只能使用本机已有的文件是否仍然加入？', offlineDrop.world.name)}
            </p>
            <label className="offline-check">
              <input type="checkbox" checked={offlineSkip} onChange={(e) => setOfflineSkip(e.target.checked)} />
              <span>{t('在下次未联网前不再提示，默认加入')}</span>
            </label>
            <div className="dialog-actions">
              <button className="ghost" onClick={() => setOfflineDrop(null)}>{t('移出')}</button>
              <button
                className="primary"
                onClick={async () => {
                  const { world, files } = offlineDrop
                  setOfflineDrop(null)
                  await doInstallFiles(world, files)
                }}
              >
                {t('加入')}
              </button>
            </div>
          </div>
        </div>
      )}

      {packEmpty && (
        <div className="overlay" onClick={() => { setPackEmpty(false); setPackMode(false) }}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t('没有可打包文件')}</h3>
            <p className="dialog-note">{t('先勾选至少一个世界')}</p>
            <div className="dialog-actions">
              <button className="primary" onClick={() => { setPackEmpty(false); setPackMode(false) }}>{t('知道了')}</button>
            </div>
          </div>
        </div>
      )}

      {/* 打包完成 */}
      {packDone && (
        <div className="overlay" onClick={() => setPackDone(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t('打包完成')}</h3>
            <div className="pack-result">
              <div>
                <em>{t('世界数量')}</em>
                <strong>{packDone.worlds}</strong>
              </div>
              <div>
                <em>{t('文件大小')}</em>
                <strong>{formatBytes(packDone.bytes)}</strong>
              </div>
            </div>
            <p className="pack-path">{packDone.path}</p>
            <div className="dialog-actions">
              <button className="linkish" onClick={() => wd.reveal(packDone.path)}>{t('在 Finder 中显示')}</button>
              <span style={{ flex: 1 }} />
              <button className="primary" onClick={() => setPackDone(null)}>{t('完成')}</button>
            </div>
          </div>
        </div>
      )}

      <button
        className={`undo-fab ${undoStack.length ? '' : 'off'}`}
        title={undoStack.length ? tf('撤回：{0}', undoStack[undoStack.length - 1].label) : t('没有可撤回的操作')}
        aria-label={t('撤回')}
        onClick={runUndo}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 4 3 9l5 5" />
          <path d="M3 9h11a5.5 5.5 0 0 1 0 11h-3" />
        </svg>
      </button>

      {cardMenu && (
        <div
          className="ctx-backdrop"
          onClick={() => setCardMenu(null)}
          onContextMenu={(e) => { e.preventDefault(); setCardMenu(null) }}
        >
          <div
            className="ctx-menu"
            style={{
              left: Math.min(cardMenu.x, window.innerWidth - 180),
              top: Math.min(cardMenu.y, window.innerHeight - 120),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button onClick={() => { const w = cardMenu.world; setCardMenu(null); startWorld(w) }}>
              {runningIds.includes(cardMenu.world.id) ? t('关闭游戏') : t('运行')}
            </button>
            <button onClick={() => {
              const w = cardMenu.world
              setCardMenu(null)
              setMigrate({ world: w, running: false, message: '', pct: 0, report: null })
            }}>{t('升级世界')}</button>
            <button onClick={() => {
              const w = cardMenu.world
              setCardMenu(null)
              setPackIds([w.id])
              setPackMode(true)
            }}>{t('打包')}</button>
            <button onClick={() => {
              const w = cardMenu.world
              setCardMenu(null)
              setRenaming({ world: w, value: w.name, error: null })
            }}>{t('重命名')}</button>
            {cardMenu.world.accountMode === 'premium' ? (
              <button onClick={() => { const w = cardMenu.world; setCardMenu(null); duplicateWorld(w, 'offline') }}>
                {t('复制为离线世界')}
              </button>
            ) : (
              <button
                disabled={identity?.type !== 'premium'}
                onClick={() => { const w = cardMenu.world; setCardMenu(null); duplicateWorld(w, 'premium') }}
              >
                {t('复制为正版世界')}
              </button>
            )}
            <button className="danger" onClick={() => { const w = cardMenu.world; setCardMenu(null); setConfirmDelete(w) }}>
              {t('删除')}
            </button>
          </div>
        </div>
      )}

      {ripple && (
        <div
          className="skin-ripple"
          style={{ ['--rx' as any]: `${ripple.x}px`, ['--ry' as any]: `${ripple.y}px` }}
        />
      )}

      {false && skinDrop && (
        <div className="overlay" onClick={() => { setSkinDrop(null); setSkinResult(null) }}>
          <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
            <h3>这张皮肤装到哪儿</h3>
            <div className="skin-drop">
              <img src={skinDrop.dataUrl} alt="" className="skin-drop-img" />
              <div className="skin-drop-body">
                {identity?.type === 'premium' ? (
                  <div className="skin-official">
                    <p className="dialog-note">
                      你登录的是正版账号。官方换肤入口在这里：
                    </p>
                    <button
                      className="ghost small"
                      onClick={() => wd.openExternal('https://www.minecraft.net/en-us/msa/minecraft/profile/skins')}
                    >
                      打开官网换肤页 ↗
                    </button>
                    <p className="dialog-note">
                      也可以直接用右边两个按钮：写进本地世界，或者上传到你自己的正版账号。
                    </p>
                  </div>
                ) : (
                  <div className="skin-official">
                    <p className="dialog-note">
                      当前是离线身份，游戏本身不认本地图片。需要装 CustomSkinLoader 才能显示，
                      装好后把皮肤写进世界就行。
                    </p>
                    <button
                      className="primary"
                      disabled={!skinPick.length || Boolean(skinBusy)}
                      onClick={async () => {
                        setSkinBusy('csl')
                        try {
                          const r = await wd.skin.ensureCSL({ worldIds: skinPick })
                          const ok = r.installed?.length || 0
                          const bad = r.failed?.length || 0
                          setSkinResult(`装好 ${ok} 个世界${bad ? `，${bad} 个失败（没有对应版本）` : ''}`)
                          setWorlds(await wd.worlds.list())
                        } catch (e: any) { setSkinResult(cleanErr(e)) } finally { setSkinBusy('') }
                      }}
                    >
                      {skinBusy === 'csl' ? '正在下载皮肤模组…' : '自动下载皮肤模组'}
                    </button>
                  </div>
                )}
                <div className="skin-worlds">
                  {worlds.length === 0 && <p className="dialog-note">还没有世界。</p>}
                  {worlds.map((w) => (
                    <label key={w.id} className="skin-world">
                      <input
                        type="checkbox"
                        checked={skinPick.includes(w.id)}
                        onChange={(e) => setSkinPick((prev) => e.target.checked ? [...prev, w.id] : prev.filter((x) => x !== w.id))}
                      />
                      <span>{w.name}</span>
                      <em>{w.mcVersion} · {w.accountMode === 'premium' ? '正版' : '离线'}</em>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            {skinResult && <p className="dialog-note">{skinResult}</p>}
            <div className="dialog-actions">
              <button className="ghost" onClick={() => { setSkinDrop(null); setSkinResult(null) }}>取消</button>
              <button
                className="ghost"
                disabled={!skinPick.length || Boolean(skinBusy)}
                onClick={async () => {
                  setSkinBusy('local')
                  try {
                    const r = await wd.skin.applyLocal({ worldIds: skinPick, dataUrl: skinDrop.dataUrl, fileName: skinDrop.fileName })
                    const lines = []
                    if (r.written?.length) lines.push(`已写入 ${r.written.length} 个世界`)
                    if (r.missingMod?.length) lines.push(`${r.missingMod.length} 个世界没装 CustomSkinLoader，需要装上才会显示`)
                    setSkinResult(lines.join('；'))
                    setWorlds(await wd.worlds.list())
                  } catch (e: any) { setSkinResult(cleanErr(e)) } finally { setSkinBusy('') }
                }}
              >
                {skinBusy === 'local' ? '写入中…' : '写入选中的世界'}
              </button>
              <button
                className="primary"
                disabled={Boolean(skinBusy) || identity?.type !== 'premium'}
                title={identity?.type === 'premium' ? '会覆盖账号当前皮肤' : '需要先登录正版账号'}
                onClick={async () => {
                  setSkinBusy('premium')
                  try {
                    const r = await wd.skin.uploadPremium({ dataUrl: skinDrop.dataUrl, variant: 'classic' })
                    setSkinResult(`已上传到账号 ${r.name}，所有服务器都会用这张皮肤`)
                  } catch (e: any) { setSkinResult(cleanErr(e)) } finally { setSkinBusy('') }
                }}
              >
                {skinBusy === 'premium' ? '上传中…' : '上传到微软账号'}
              </button>
            </div>
          </div>
        </div>
      )}

      {shaderCrash && (
        <div className="overlay" onClick={() => setShaderCrash(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>光影包和游戏版本不匹配</h3>
            <p className="dialog-note">
              这个光影包用到了当前版本没有的地形 ID，Iris 建管线时会直接崩掉——关光影、进游戏都会触发。
            </p>
            <p className="dialog-note">
              可以关掉这个光影继续玩，或者换一个支持当前版本的版本。
            </p>
            <p className="dialog-note">
              下次启动会自动关闭这个光影，避免再次触发。
            </p>
            <div className="dialog-actions">
              <button className="ghost" onClick={() => setShaderCrash(null)}>知道了</button>
              <button
                className="primary"
                onClick={async () => {
                  const w = shaderCrash.worldId
                  setShaderCrash(null)
                  try {
                    await wd.worlds.disableShaders(w)
                    setWorlds(await wd.worlds.list())
                    push(t('已关闭这个世界的光影'))
                  } catch (e: any) { push(cleanErr(e), 'err') }
                }}
              >
                关掉这个光影
              </button>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div className="overlay" onClick={() => setNotice(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{notice.title}</h3>
            <p className="dialog-note">{notice.body}</p>
            <div className="dialog-actions">
              {notice.action === 'login' && (
                <button
                  className="primary"
                  onClick={() => { setNotice(null); setSettingsOpen(false); setAuthOpen(true) }}
                >
                  {t('登录正版')}
                </button>
              )}
              <button
                className={notice.action === 'login' ? 'ghost' : 'primary'}
                onClick={() => setNotice(null)}
              >
                {t('知道了')}
              </button>
            </div>
          </div>
        </div>
      )}

      {identityWarn && (
        <div className="overlay" onClick={() => setIdentityWarn(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>
              {t('这是离线存档')}
            </h3>
            {identityWarn.kind === 'offlineWorldPremium' ? (
              <>
                <p className="dialog-note">
                  {tf('该存档创建于离线模式。继续将以离线身份「{0}」启动，不使用当前正版账号。', identityWarn.world.offlineName || '')}
                </p>
                <p className="dialog-note">
                  {t('游戏内不会显示正版皮肤，正版账号在该存档中的角色进度也不会出现')}
                </p>
              </>
            ) : (
              <>
                <p className="dialog-note">
                  {identityWarn.kind === 'premiumWorldOffline'
                    ? tf('该存档属于正版账号。当前未登录该账号，继续将以离线身份「{0}」启动，游戏会创建一名新角色。', identity?.name || '')
                    : tf('该存档属于另一个正版账号。继续将以当前账号「{0}」启动，游戏会创建一名新角色。', identity?.name || '')}
                </p>
                <p className="dialog-note">
                  {t('原角色的物品、坐标与进度保留在存档中，本次不会显示')}
                </p>
              </>
            )}
            <div className="dialog-actions">
              <button className="ghost" onClick={() => setIdentityWarn(null)}>{t('取消')}</button>
              <button
                className="primary"
                onClick={() => {
                  const w = identityWarn.world
                  setIdentityWarn(null)
                  void startWorld(w, true)
                }}
              >
                {t('继续启动')}
              </button>
            </div>
          </div>
        </div>
      )}

      {askRemove && (
        <ConfirmDialog
          title={t('移除这个模组？')}
          body={tf('「{0}」移除后，如果其它模组依赖它，这个世界可能启动失败或崩溃移除的文件会放进该世界的 .trash 目录，可以找回', askRemove.title)}
          confirmLabel={t('移除')}
          onCancel={() => setAskRemove(null)}
          onConfirm={async () => { const it = askRemove; setAskRemove(null); await removeItemNow(it) }}
        />
      )}

      {renaming && (
        <div className="overlay" onClick={() => setRenaming(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t('重命名世界')}</h3>
            <label>
              {t('名称')}
              <input
                autoFocus
                value={renaming.value}
                onChange={(e) => setRenaming({ ...renaming, value: e.target.value, error: null })}
                onKeyDown={async (e) => { if (e.key === 'Enter') await submitRename() }}
              />
            </label>
            {renaming.error && <em className="name-error">{renaming.error}</em>}
            <div className="dialog-actions">
              <button className="ghost" onClick={() => setRenaming(null)}>{t('取消')}</button>
              <button className="primary" onClick={submitRename}>{t('保存')}</button>
            </div>
          </div>
        </div>
      )}

      {importOpen && (
        <div className="overlay" onClick={() => setImportOpen(false)}>
          <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
            <h3>{t('把已有的世界带进来')}</h3>
            <p className="dialog-note">{t('从官方启动器的存档目录导入，地形与进度都会保留')}</p>
            <ImportPanel
              initial={savesCache}
              onDone={async () => {
                setWorlds(await wd.worlds.list())
                setSavesCache(null)
                setImportOpen(false)
                push(t('导入完成'))
              }}
            />
          </div>
        </div>
      )}

      {authOpen && (
        <AuthDialog
          clientId={clientId}
          builtin={clientIdBuiltin}
          account={account}
          onClientId={async (v) => { setClientId(v); await wd.auth.setClientId(v) }}
          onSignedIn={(acc) => {
            setAccount(acc)
            if (acc?.name) void changeSetting({ playerName: acc.name })
            // 身份变了，世界卡片的可打开状态要立刻刷新
            wd.identity().then((id: Identity) => setIdentity(id)).catch(() => {})
            wd.worlds.list().then((list: World[]) => setWorlds(list)).catch(() => {})
          }}
          onSignOut={async () => {
            await wd.auth.signout()
            setAccount(null)
            wd.identity().then((id: Identity) => setIdentity(id)).catch(() => {})
            wd.worlds.list().then((list: World[]) => setWorlds(list)).catch(() => {})
          }}
          onClose={() => setAuthOpen(false)}
        />
      )}

      {javaOpen && (
        <JavaDialog
          javas={javas}
          busy={javaBusy}
          onRefresh={refreshJava}
          onInstall={installJava}
          onClose={() => setJavaOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          theme={theme}
          lang={lang}
          onChange={changeSetting}
          playerName={playerName}
          account={account}
          onOpenAuth={() => { setSettingsOpen(false); setAuthOpen(true) }}
          onSignOut={async () => {
            await wd.auth.signout()
            setAccount(null)
            wd.identity().then((id: Identity) => setIdentity(id)).catch(() => {})
            wd.worlds.list().then((list: World[]) => setWorlds(list)).catch(() => {})
            push(t('已退出正版账号'))
          }}
          onRenameLocked={() => setRenameLocked(true)}
          memoryMB={memoryMB}
          memMin={memMin}
          memMax={memMax}
          totalMem={totalMem}
          onClose={() => setSettingsOpen(false)}
          onReplay={async () => {
            setSettingsOpen(false)
            await wd.settings.set({ onboarded: false })
            setOnboarded(false)
          }}
        />
      )}

      {crash && (
        <CrashDialog
          crash={crash}
          onClose={() => setCrash(null)}
          onDisable={disableSuspects}
          onCopy={async () => {
            try {
              const r = await wd.crash.copy({ worldId: crash.worldId, crash })
              push(tf('已复制 {0} 字，可以直接粘贴给 AI 分析', r.length), 'ok')
            } catch (e: any) {
              push(cleanErr(e), 'err')
            }
          }}
          onRaiseMemory={async () => {
            const next = Math.min(memMax, memoryMB + 1024)
            setCrash(null)
            await changeSetting({ memoryMB: next })
            push(tf('内存已提高到 {0} GB，重新启动即可', Math.round(next / 512) / 2), 'ok')
          }}
        />
      )}

      {conflict && (
        <ConflictDialog
          onReplace={(c) => installReplacement(conflict.worldId, c)}
          conflicts={conflict.conflicts}
          world={worlds.find((w) => w.id === conflict.worldId)}
          onCancel={() => setConflict(null)}
          onForce={forceInstall}
          onDrop={() => setConflict(null)}
          onMigrate={(v) => {
            const w = worlds.find((x) => x.id === conflict.worldId)
            setConflict(null)
            if (w) {
              setMigrate({ world: w, running: false, message: '', pct: 0, report: null, suggested: v })
              setPendingInstall({ worldId: w.id, hit: conflict.pending })
            }
          }}
        />
      )}

      {creating && (
        <NewWorldDialog
          versions={versions}
          versionsFallback={versionsFallback}
          onRetryVersions={loadVersions}
          onCancel={() => setCreating(false)}
          onCreate={tryCreateWorld}
          existingNames={worlds.map((w: World) => w.name)}
        />
      )}

      {renameLocked && (
        <ConfirmDialog
          title={t('名字由微软账号管理')}
          body={t('正版账号的游戏名需要在 Minecraft 官网修改，改完重新登录这里会自动更新')}
          confirmLabel={t('打开官网')}
          tone="primary"
          onCancel={() => setRenameLocked(false)}
          onConfirm={() => { setRenameLocked(false); wd.openExternal('https://www.minecraft.net/profile') }}
        />
      )}

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>
        ))}
      </div>
    </div>
  )
}

/* ─────────────────────────── world card ─────────────────────────── */

function WorldCard(props: {
  world: World
  busy: boolean
  busyPct?: number | null
  dragOver: boolean
  launching?: { message: string; pct?: number }
  running: boolean
  onTrayEnter: (world: World, rect: DOMRect) => void
  onTrayLeave: () => void
  onDragOver: (e: React.DragEvent) => void
  onDragLeave: () => void
  onDrop: (e: React.DragEvent) => void
  onContextMenu: (e: React.MouseEvent) => void
  onPlay: () => void
  onRemove: () => void
  onChangeVersion: () => void
  onWorldDragStart: (e: React.DragEvent) => void
  onWorldDragEnd: () => void
  dropSide: 'before' | 'after' | null
  dragging: boolean
  /** 不适合当前身份时给出原因，卡片会变灰并禁用运行 */
  blocked?: string | null
}) {
  const { world, busy, busyPct, dragOver, launching, running } = props
  const mods = world.mods.length
  const shaders = world.shaderpacks.length
  const packs = (world.resourcepacks || []).length

  return (
    <article
      draggable
      onDragStart={props.onWorldDragStart}
      onDragEnd={props.onWorldDragEnd}
      className={`world ${props.dragging ? 'dragging' : ''} ${props.dropSide ? 'drop-' + props.dropSide : ''} ${dragOver ? 'is-over' : ''} ${busy ? 'is-busy' : ''}`}
      onDragOver={props.onDragOver}
      onDragEnter={props.onDragOver}
      onDragLeave={props.onDragLeave}
      onDrop={props.onDrop}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        props.onContextMenu?.(e)
      }}
    >
      <div className="cover" style={{ ['--h' as any]: world.hue }}>
        <span className="glyph">{world.name.slice(0, 1)}</span>

        <div className="badges">
          <span className="badge mc">{world.mcVersion}</span>
          <span className={`badge loader ${world.loader === 'auto' ? 'auto' : ''}`}>
            {LOADER_LABEL[world.loader] || t('未定')}
          </span>
          <span className={`badge mode ${world.accountMode === 'premium' ? 'premium' : 'offline'}`}>
            {world.accountMode === 'premium' ? t('正版') : t('离线')}
          </span>
          {running && <span className="live">{t('运行中')}</span>}
        </div>

        <div className="card-actions">
          <button
            className="icon-btn"
            title={props.running ? t('关闭游戏') : t('运行')}
            onClick={props.onPlay}
          >
            {props.running ? <IconStop /> : <IconPlay />}
          </button>
          <button className="icon-btn" title={t('升级世界')} onClick={props.onChangeVersion}>
            <IconSwap />
          </button>
          <button className="icon-btn danger" title={t('删除')} onClick={props.onRemove}>
            <IconTrash />
          </button>
        </div>

        <div className="scrim" />

        <footer className="meta">
          <h2>{world.name}</h2>
          <div className="cl">
            <div className="counts">
              <span className={mods ? '' : 'dim'}>{mods} {t('模组')}</span>
              <i />
              <span className={shaders ? '' : 'dim'}>{shaders} {t('光影')}</span>
              {packs > 0 && (
                <>
                  <i />
                  <span>{packs} {t('资源包')}</span>
                </>
              )}
            </div>
            <ChipRow
              world={world}
              onEnter={(e) => props.onTrayEnter(world, e.currentTarget.getBoundingClientRect())}
              onLeave={props.onTrayLeave}
            />
          </div>
        </footer>

        {launching && (
          <div className="launching">
            <span className="spinner" />
            <div className="launch-body">
              <div className="launch-msg">{launching.message}</div>
              <div className="pbar">
                <span style={{ width: `${Math.round((launching.pct ?? 0) * 100)}%` }} />
              </div>
            </div>
            <button className="stop-prep" onClick={() => wd.job.cancel(world.id)}>{t('终止')}</button>
          </div>
        )}

        {busy && (
          <div className="busy">
            <div className="busy-row">
              <span className="spinner" />
              <span>{t('正在下载…')}{typeof busyPct === 'number' ? ` ${Math.round(busyPct * 100)}%` : ''}</span>
            </div>
            <div className={`pbar busy-bar ${typeof busyPct === 'number' ? '' : 'indeterminate'}`}>
              <span style={typeof busyPct === 'number' ? { width: `${Math.round(busyPct * 100)}%` } : undefined} />
            </div>
          </div>
        )}
        {dragOver && <div className="drop-hint">{t('松开以加入')}</div>}
      </div>
    </article>
  )
}

/* ─────────────────────────── search panel ─────────────────────────── */

function SearchPanel(props: {
  open: boolean
  onClose: () => void
  versions: string[]
  worldLoader?: string
  target: World | null
  worlds: World[]
  onTargetChange: (id: string) => void
  onAdd: (hit: SearchHit) => void
}) {
  const [tab, setTab] = useState<'mod' | 'shader'>('mod')
  const [version, setVersion] = useState('1.20.1')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [loader, setLoader] = useState<string>('all')
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!props.target) return
    setVersion(props.target.mcVersion)
    // 世界的加载器就是这里的默认值；世界还没定就放开筛选
    setLoader(props.target.loader && props.target.loader !== 'auto' ? props.target.loader : 'all')
  }, [props.target?.id, props.target?.loader, props.target?.mcVersion])

  useEffect(() => {
    if (props.open) setTimeout(() => inputRef.current?.focus(), 120)
  }, [props.open])

  useEffect(() => {
    if (!props.open) return
    setLoading(true)
    const t = setTimeout(() => {
      wd.modrinth
        .search({
          query,
          mcVersion: version,
          loader: loader === 'all' ? null : loader,
          type: tab,
        })
        .then((r: SearchHit[]) => setHits(r))
        .catch(() => setHits([]))
        .finally(() => setLoading(false))
    }, 280)
    return () => clearTimeout(t)
  }, [query, version, tab, props.open, loader])

  return (
    <aside className={`panel ${props.open ? 'open' : ''}`}>
      <header className="panel-head">
        <div className="tabs">
          <button className={tab === 'mod' ? 'on' : ''} onClick={() => setTab('mod')}>{t('模组')}</button>
          <button className={tab === 'shader' ? 'on' : ''} onClick={() => setTab('shader')}>{t('光影')}</button>
        </div>
        <button className="icon-btn" onClick={props.onClose}><IconX /></button>
      </header>

      <div className="panel-controls">
        <div className="field">
          <IconSearch />
          <input
            ref={inputRef}
            value={query}
            placeholder={tab === 'mod' ? t('搜索 Modrinth 模组') : t('搜索光影')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select value={version} onChange={(e) => setVersion(e.target.value)}>
          {props.versions.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
      </div>

      {tab === 'mod' && (
        <div className="loader-filter">
          {[
            ['all', t('全部')],
            ['fabric', 'Fabric'],
            ['forge', 'Forge'],
            ['neoforge', 'NeoForge'],
          ].map(([value, label]) => (
            <button
              key={value}
              className={loader === value ? 'on' : ''}
              onClick={() => setLoader(value)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === 'mod' && (
        <div className="scope-note">
          {loader === 'all' ? (
            <>
              <span>{t('当前检索范围：')}<strong>{t('全部加载器')}</strong>{t('的模组')}</span>
              {props.worldLoader && props.worldLoader !== 'auto' && (
                <button onClick={() => setLoader(props.worldLoader!)}>
                  {t('仅查看')} {LOADER_LABEL[props.worldLoader] || props.worldLoader}
                </button>
              )}
            </>
          ) : (
            <>
              <span>
                {t('当前仅检索')} <strong>{LOADER_LABEL[loader] || loader}</strong> {t('模组')}
              </span>
              <button onClick={() => setLoader('all')}>{t('检索全部模组')}</button>
            </>
          )}
        </div>
      )}

      <div className="into">
        {t('加入')}
        <select
          value={props.target?.id || ''}
          onChange={(e) => props.onTargetChange(e.target.value)}
        >
          {props.worlds.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <span className="tip">{t('也可直接拖至左侧世界卡片')}</span>
      </div>

      <div className="results">
        {loading && <div className="empty-line">{t('搜索中…')}</div>}
        {!loading && hits.length === 0 && <div className="empty-line">{t('未找到结果')}</div>}
        {hits.map((h) => (
          <div
            key={h.projectId}
            className="hit"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-wd-project', JSON.stringify(h))
              e.dataTransfer.effectAllowed = 'copy'
            }}
          >
            <div className="hit-icon">
              {h.iconUrl ? (
                <img src={h.iconUrl} alt="" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
              ) : null}
              <span className="fallback">{h.title.slice(0, 1)}</span>
            </div>
            <div className="hit-body">
              <div className="hit-title">
                {h.title}
                {h.loaders?.length ? (
                  <span className={`hit-loaders ${props.worldLoader && props.worldLoader !== 'auto' && !compatibleLoaders(props.worldLoader, h.loaders) ? 'bad' : ''}`}>
                    {h.loaders.filter((l) => l !== 'iris').map((l) => LOADER_LABEL[l] || l).join(' / ')}
                  </span>
                ) : null}
              </div>
              <div className="hit-desc">{h.description}</div>
              <div className="hit-meta">
                <span>{fmt(h.downloads)} {t('下载')}</span>
                <span>{h.author}</span>
              </div>
            </div>
            <button className="add" onClick={() => props.onAdd(h)} title={t('加入所选世界')}>
              <IconPlus />
            </button>
          </div>
        ))}
      </div>
    </aside>
  )
}

/* ─────────────────────────── new world ─────────────────────────── */

function NewWorldDialog(props: {
  versions: string[]
  versionsFallback: boolean
  existingNames: string[]
  onRetryVersions: () => void
  onCancel: () => void
  onCreate: (form: { name: string; mcVersion: string; loader: string }) => Promise<string | null>
}) {
  const [name, setName] = useState('')
  // 默认跟着列表最新的走；用户手动选过之后就不再自动改
  const [mcVersion, setMcVersion] = useState(props.versions[0] || '')
  const [versionTouched, setVersionTouched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [needsRedirect, setNeedsRedirect] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [showCode, setShowCode] = useState(false)
  const [success, setSuccess] = useState(false)
  const [embedded, setEmbedded] = useState(false)
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (versionTouched) return
    if (props.versions[0]) setMcVersion(props.versions[0])
  }, [props.versions, versionTouched])

  const trimmed = name.trim()
  const duplicated =
    trimmed.length > 0 &&
    props.existingNames.some((n) => n.trim().toLowerCase() === trimmed.toLowerCase())

  const submit = async () => {
    if (duplicated) {
      setError(t('该名称已被使用'))
      return
    }
    const err = await props.onCreate({ name, mcVersion, loader: 'auto' })
    if (err) setError(err)
  }

  useEffect(() => { ref.current?.focus() }, [])

  return (
    <div className="overlay" onClick={props.onCancel}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{t('新建世界')}</h3>
        <label>
          {t('名称')}
          <input
            ref={ref}
            value={name}
            placeholder={t('例如：暮色农场')}
            onChange={(e) => { setName(e.target.value); setError(null) }}
            onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
          />
          {(duplicated || error) && <em className="name-error">{error || t('该名称已被使用')}</em>}
        </label>
        <label>
          {t('游戏版本')}
          <select
            value={mcVersion}
            onChange={(e) => { setMcVersion(e.target.value); setVersionTouched(true) }}
          >
            {props.versions.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        <p className="dialog-note">{t('无需选择模组加载器，其由首个拖入的模组决定')}</p>
        {props.versionsFallback && (
          <p className="dialog-warn">
            {t('版本列表获取失败，当前显示的是内置列表（可能缺少较新版本）')}
            <button className="linkish" onClick={props.onRetryVersions}>{t('重试')}</button>
          </p>
        )}
        <div className="dialog-actions">
          <button className="ghost" onClick={props.onCancel}>{t('取消')}</button>
          <button className="primary" onClick={submit} disabled={duplicated}>
            {t('创建')}
          </button>
        </div>
      </div>
    </div>
  )
}

function MigrateDialog(props: {
  state: { world: World; running: boolean; message: string; pct: number; report: any; suggested?: string }
  versions: string[]
  onStart: (v: string) => void
  onCancel: () => void
  onClose: () => void
}) {
  const { world, running, message, pct, report } = props.state
  const [target, setTarget] = useState(props.state.suggested || world.mcVersion)
  const done = Boolean(report)
  const changed = target !== world.mcVersion
  // 目标版本比当前低就是降级：存档可能打不开
  const cmpVersion = (x: string, y: string) => {
    const px = String(x).split('.').map(Number)
    const py = String(y).split('.').map(Number)
    for (let i = 0; i < Math.max(px.length, py.length); i++) {
      const d = (px[i] || 0) - (py[i] || 0)
      if (d) return d
    }
    return 0
  }
  const downgrade = cmpVersion(target, world.mcVersion) < 0

  return (
    <div className="overlay" onClick={running ? undefined : props.onClose}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h3>{t('更改游戏版本')}</h3>
        <p className="dialog-note">
          {tf('世界「{0}」当前是 {1}', world.name, world.mcVersion)}
        </p>

        {!running && !done && (
          <>
            <label className="field-label">{t('目标版本')}</label>
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {Array.from(new Set([...(props.versions.includes(target) ? [] : [target]), ...props.versions])).map((v) => (
                <option key={v} value={v} disabled={v === world.mcVersion}>
                  {v}{v === world.mcVersion ? t('（当前）') : ''}
                </option>
              ))}
            </select>
            {downgrade ? (
              <div className="ob-status bad migrate-warn">
                <strong>{t('降级可能损坏存档')}</strong>
                <p>{t('新版本保存过的存档，旧版本游戏通常打不开建议先备份再降级模组与光影同样会换成目标版本对应的构建')}</p>
              </div>
            ) : (
              <div className="ob-status bad migrate-warn">
                <strong>{t('存档会被升级，且无法回退')}</strong>
                <p>{t('所有模组与光影会换成新版本对应的构建；没有对应版本的项目会被列为失败并保留原文件')}</p>
              </div>
            )}
          </>
        )}

        {(running || done) && (
          <>
            <div className="migrate-progress">
              <div className="launch-msg">{message}</div>
              <div className="pbar"><span style={{ width: `${Math.round((pct ?? 0) * 100)}%` }} /></div>
            </div>

            {done && report && (
              <div className="migrate-report">
                <div className="ok-line">{tf('已迁移 {0} 个', report.moved.length)}</div>
                {report.missing?.length > 0 && (
                  <div className="warn-line">
                    {tf('没有对应版本 {0} 个', report.missing.length)}
                    <em>{report.missing.join('、')}</em>
                  </div>
                )}
                {(report as any).disabled?.length > 0 && (
                  <div className="warn-line">
                    {tf('其中光影已自动禁用 {0} 个', (report as any).disabled.length)}
                    <em>{(report as any).disabled.join('、')}</em>
                  </div>
                )}
                {report.local?.length > 0 && (
                  <div className="warn-line">
                    {tf('本地文件无法迁移 {0} 个', report.local.length)}
                    <em>{report.local.join('、')}</em>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        <div className="dialog-actions">
          {running ? (
            <button className="danger-btn" onClick={props.onCancel}>{t('终止')}</button>
          ) : (
            <>
              <button className="ghost" onClick={props.onClose}>{done ? t('完成') : t('取消')}</button>
              {!done && (
                <button className="primary" disabled={!changed} onClick={() => props.onStart(target)}>
                  {t('开始迁移')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** 需要长按才能触发的按钮：红色从左往右填满才算数，松手即取消 */
function HoldButton(props: { label: string; ms?: number; dwell?: number; resetAfter?: number; onComplete: () => void }) {
  const ms = props.ms || 1300
  const dwell = props.dwell ?? 300
  const [holding, setHolding] = useState(false)
  const [full, setFull] = useState(false)
  const [done, setDone] = useState(false)
  const fillTimer = useRef<number | null>(null)
  const doneTimer = useRef<number | null>(null)

  const clear = () => {
    if (fillTimer.current) { clearTimeout(fillTimer.current); fillTimer.current = null }
    if (doneTimer.current) { clearTimeout(doneTimer.current); doneTimer.current = null }
  }
  const stop = () => {
    clear()
    setHolding(false)
    setFull(false)
  }

  useEffect(() => () => clear(), [])

  return (
    <button
      className={`hold-btn ${holding ? 'holding' : ''} ${full ? 'full' : ''} ${done ? 'done' : ''}`}
      style={{ ['--hold-ms' as any]: `${ms}ms` }}
      onPointerDown={(e) => {
        if (done) return
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
        setHolding(true)
        setFull(false)
        // 1.3 秒填满，再停 0.3 秒才真正删除
        fillTimer.current = window.setTimeout(() => setFull(true), ms)
        doneTimer.current = window.setTimeout(() => {
          setHolding(false)
          setFull(false)
          setDone(true)
          props.onComplete()
          // 有些地方（比如退出登录）按钮不会立刻消失，完成后自动复位
          if (props.resetAfter) {
            window.setTimeout(() => setDone(false), props.resetAfter)
          }
        }, ms + dwell)
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
    >
      <span className="hold-fill-red" aria-hidden="true" />
      <span className="hold-label dark">{props.label}</span>
      <span className="hold-label light" aria-hidden="true">{props.label}</span>
    </button>
  )
}

function ConfirmDialog(props: {
  title: string
  body: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
  hold?: boolean
  tone?: 'danger' | 'primary'
}) {
  return (
    <div className="overlay" onClick={props.onCancel}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{props.title}</h3>
        <p className="dialog-note">{props.body}</p>
        <div className="dialog-actions">
          <button className="ghost" onClick={props.onCancel}>{t('取消')}</button>
          {props.hold ? (
            <HoldButton label={props.confirmLabel} ms={1300} onComplete={props.onConfirm} />
          ) : (
            <button className={props.tone === 'primary' ? 'primary' : 'danger-btn'} onClick={props.onConfirm}>
              {props.confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function RemovalDialog(props: {
  removal: { title: string; impact: any[] }
  onRestore: () => void
  onClose: () => void
}) {
  const names = [...new Set(props.removal.impact.map((i) => i.title))].slice(0, 3)
  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h3>{tf('已移除「{0}」', props.removal.title)}</h3>
        <div className="ob-status bad removal-warn">
          <strong>{t('可能导致启动失败')}</strong>
          <p>{tf('{0} 依赖此模组缺少该前置将导致游戏在模组加载阶段终止', names.join('、'))}</p>
        </div>
        {versionOnly && downgrade && (
          <div className="ob-status bad migrate-warn">
            <strong>{t('降级可能损坏存档')}</strong>
            <p>{t('新版本保存过的存档，旧版本游戏通常打不开建议先备份再降级')}</p>
          </div>
        )}
        <div className="conflict-list">
          {props.removal.impact.map((i, idx) => (
            <div className="conflict-row" key={idx}>
              <div className="conflict-icon"><span>{(i.title || '?').slice(0, 1)}</span></div>
              <div className="conflict-body">
                <div className="conflict-title">{i.title}</div>
                <div className="conflict-meta">
                  <span>{t('需要')}</span>
                  <em className="req">{i.needs}</em>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="dialog-actions">
          <button className="ghost" onClick={props.onClose}>{t('仍然移除')}</button>
          <button className="primary" onClick={props.onRestore}>{t('恢复')}</button>
        </div>
      </div>
    </div>
  )
}

function ReplacedDialog(props: { replaced: any[]; onClose: () => void }) {
  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h3>{t('已替换为适配版本')}</h3>
        <p className="dialog-note">
          {t('下列文件与这个世界的版本不匹配，已自动换成对应版本，无需手动处理')}
        </p>
        <div className="conflict-list">
          {props.replaced.map((r, i) => (
            <div className="conflict-row" key={i}>
              <div className="conflict-icon"><span>{(r.title || '?').slice(0, 1)}</span></div>
              <div className="conflict-body">
                <div className="conflict-title">{r.title}</div>
                <div className="conflict-meta">
                  <span>{r.from}</span>
                  <span className="vs">→</span>
                  <em className="req">{r.version}</em>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="dialog-actions">
          <button className="primary" onClick={props.onClose}>{t('知道了')}</button>
        </div>
      </div>
    </div>
  )
}

/** 导入已有世界：引导第三步和「长按新建世界」共用 */
/** 长按时半透明绿色从下往上盖满卡片 */
function HoldFill(props: { duration: number }) {
  return <span className="hold-fill" style={{ animationDuration: `${props.duration}ms` }} aria-hidden="true" />
}

function ImportPanel(props: {
  onDone: () => void
  onSkip?: () => void
  initial?: { dir: string | null; saves: any[] } | null
}) {
  const [saves, setSaves] = useState<{ dir: string | null; saves: any[] } | null>(props.initial || null)
  const [chosen, setChosen] = useState<Record<string, boolean>>({})
  const [importing, setImporting] = useState<string | null>(null)
  const [hover, setHover] = useState<{ save: any; rect: DOMRect; dialog: DOMRect | null } | null>(null)
  const count = Object.values(chosen).filter(Boolean).length

  const fmtDate = (ms: number) => {
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  useEffect(() => {
    if (props.initial) { setSaves(props.initial); return }
    wd.saves.scan({}).then((r: any) => setSaves(r)).catch(() => setSaves({ dir: null, saves: [] }))
  }, [props.initial])

  useEffect(() => {
    const off = wd.onProgress((p: any) => {
      if (p?.phase === 'import' && p?.message) setImporting(pmsg(p))
    })
    return off
  }, [])

  const doImport = async () => {
    if (!saves?.saves?.length) return
    setImporting(t('正在导入…'))
    try {
      const items = saves.saves
        .filter((s: any) => chosen[s.path || s.dirName])
        .map((s: any) => ({ path: s.path, dirName: s.dirName }))
      await wd.saves.import({ items })
      setImporting(null)
      props.onDone()
    } catch (e: any) {
      setImporting(null)
    }
  }

  return (
    <>
      {importing && <div className="ob-status ok"><strong>{importing}</strong></div>}
      {!importing && saves === null && <p className="ob-hint">{t('正在扫描…')}</p>}

      {!importing && saves && saves.saves.length === 0 && (
        <div className="ob-status bad">
          <strong>{t('没有找到存档')}</strong>
          <p>{t('已检查官方启动器和常见的第三方启动器目录；也可以直接把存档文件夹拖进来')}</p>
        </div>
      )}

      {!importing && saves && saves.saves.length > 0 && (
        <div className="save-list">
          {saves.saves.map((s: any) => {
            const key = s.path || s.dirName
            return (
              <label
                key={key}
                className={`save-row ${chosen[key] ? 'on' : ''}`}
                onMouseEnter={(e) => {
                  const row = e.currentTarget.getBoundingClientRect()
                  const dlg = e.currentTarget.closest('.dialog')?.getBoundingClientRect()
                  setHover({ save: s, rect: row, dialog: dlg || null })
                }}
                onMouseLeave={() => setHover((h) => (h?.save === s ? null : h))}
              >
                <input
                  type="checkbox"
                  checked={Boolean(chosen[key])}
                  onChange={(e) => setChosen((c) => ({ ...c, [key]: e.target.checked }))}
                />
                <span className="save-name">{s.name}</span>
                {s.sourceLabel && <span className="save-source">{s.sourceLabel}</span>}
                <span className="save-meta">
                  {s.version || '?'} · {s.lastPlayed ? `${fmtDate(s.lastPlayed)}` : ''}
                </span>
              </label>
            )
          })}
        </div>
      )}

      {hover && (
        <div
          className="save-preview"
          style={(() => {
            const W = 248
            // 优先放在弹窗右侧，右边放不下就放左侧，都没有就贴着窗口边
            const right = hover.dialog ? hover.dialog.right + 14 : hover.rect.right + 14
            const left = right + W <= window.innerWidth - 12
              ? right
              : (hover.dialog ? hover.dialog.left - W - 14 : hover.rect.left - W - 14)
            const top = Math.min(
              Math.max(12, hover.rect.top + hover.rect.height / 2 - 150),
              window.innerHeight - 330,
            )
            return { left: Math.max(12, left), top }
          })()}
        >
          {hover.save.icon ? (
            <img src={hover.save.icon} alt="" />
          ) : (
            <div className="save-preview-empty">{t('这个存档没有截图')}</div>
          )}
          <div className="save-preview-meta">
            <strong>{hover.save.name}</strong>
            <span>{hover.save.version || '?'} · {hover.save.lastPlayed ? fmtDate(hover.save.lastPlayed) : ''}</span>
          </div>
        </div>
      )}

      <div className="import-actions">
        <span style={{ flex: 1 }} />
        {props.onSkip && <button className="ghost" onClick={props.onSkip}>{t('跳过')}</button>}
        {saves && saves.saves.length > 0 && (
          <button className="primary" disabled={!count || Boolean(importing)} onClick={doImport}>
            {tf('导入 {0} 个世界', count)}
          </button>
        )}
      </div>
    </>
  )
}

function AuthDialog(props: {
  clientId: string
  builtin: boolean
  account: { name: string; uuid: string } | null
  onClientId: (v: string) => Promise<void>
  onSignedIn: (acc: any) => void
  onSignOut: () => Promise<void>
  onClose: () => void
}) {
  const [draftId, setDraftId] = useState(props.clientId)
  const [phase, setPhase] = useState<'idle' | 'waiting' | 'done' | 'error'>('idle')
  const [code, setCode] = useState<string | null>(null)
  const [uri, setUri] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [needsRedirect, setNeedsRedirect] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [showCode, setShowCode] = useState(false)
  const [success, setSuccess] = useState(false)
  const [embedded, setEmbedded] = useState(false)

  useEffect(() => {
    const off = wd.auth.onProgress((p: any) => {
      if (p?.phase === 'browser') setStatus(t('已在浏览器中打开，请选好账号后回到这里'))
      else if (p?.phase === 'embedded') { setStatus(t('请在登录窗口里输入微软账号')); setEmbedded(true) }
      else if (p?.phase === 'fallback') setNeedsRedirect(Boolean(p.needsRedirect))
      else if (p?.phase === 'hint') setHint(p.message)
      else if (p?.phase === 'code') { setCode(p.userCode); setUri(p.verificationUri); setLink(p.link || null) }
      else if (p?.phase === 'status') setStatus(t(p.message))
      else if (p?.phase === 'error') { setPhase('error'); setError(p.message) }
      else if (p?.phase === 'cancelled') setPhase('idle')
    })
    return off
  }, [])

  const start = async () => {
    setError(null)
    setCode(null)
    setStatus('')
    setPhase('waiting')
    try {
      const res = await wd.auth.start(draftId.trim())
      if (res?.cancelled) { setPhase('idle'); return }
      // 登录成功后直接收尾：短暂显示成功，再自动关掉弹窗
      setPhase('idle')
      setSuccess(true)
      props.onSignedIn(res.account)
      window.setTimeout(() => props.onClose(), 900)
    } catch (e: any) {
      setPhase('error')
      setError(cleanErr(e))
    }
  }

  const needsClientId = !props.builtin && !props.clientId.trim() && !draftId.trim()

  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h3>
          {success ? t('登录成功') : props.account && phase === 'idle' ? t('正版已登录') : t('正版登录')}
        </h3>

        {success && (
          <p className="dialog-note">
            {tf('已登录：{0}', props.account?.name || '')}
          </p>
        )}

        {!success && props.account && phase === 'idle' ? (
          <>
            <p className="dialog-note">
              {tf('当前账号：{0}', props.account.name)}
            </p>
            <p className="dialog-note">
              {t('用这个账号启动的世界会使用微软服务器上的皮肤，其他服务器也能看到')}
            </p>
            <div className="dialog-actions">
              <button className="primary" onClick={props.onClose}>{t('知道了')}</button>
            </div>
          </>
        ) : (
          <>
            {!props.builtin && (
              <>
                <label className="field-label">{t('Azure 应用 ID')}</label>
                <input
                  value={draftId}
                  placeholder="00000000-0000-0000-0000-000000000000"
                  onChange={(e) => setDraftId(e.target.value)}
                  onBlur={() => { if (draftId.trim()) props.onClientId(draftId.trim()) }}
                />
                <p className="auth-hint">
                  {t('微软要求每个启动器注册自己的应用 ID（免费）没有它无法登录')}
                  <button className="linkish" onClick={() => wd.openExternal('https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade')}>
                    {t('去注册')}
                  </button>
                </p>
              </>
            )}

            {phase === 'idle' && !props.account && (
              <>
                <p className="dialog-note">
                  {t('用微软账号登录后，可以进入正版服务器，并使用微软服务器上的皮肤。')}
                </p>
                <p className="dialog-note">
                  {t('登录信息只保存在本机，启动器不会上传到任何第三方。')}
                </p>
              </>
            )}

            {phase === 'waiting' && (
              <div className="auth-wait">
                {embedded ? (
                  <p className="auth-status">{status || t('请在登录窗口里输入微软账号')}</p>
                ) : code ? (
                  <>
                    <p className="auth-code-label">{t('在浏览器里输入这个代码')}</p>
                    <div className="auth-code">{code}</div>
                    <p className="auth-status">{status || t('等待授权…')}</p>
                    <button className="ghost small" onClick={() => wd.openExternal(uri || 'https://www.microsoft.com/link')}>
                      {t('打开登录页')}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="auth-status">{status || t('已在浏览器中打开，请选好账号后回到这里')}</p>
                    {hint && <p className="auth-hint">{t(hint)}</p>}
                  </>
                )}
              </div>
            )}

            {needsRedirect && (
              <div className="auth-error">
                {t('浏览器登录需要先在 Azure 里加一个重定向地址：http://localhost（平台选「移动和桌面应用程序」）加了之后就能直接登录，不用输代码')}
              </div>
            )}

            {error && (
              <div className="auth-error">
                {error}
                {error.includes('审核') && (
                  <button className="linkish" onClick={() => wd.openExternal('https://aka.ms/AppRegInfo')}>
                    {t('了解详情')}
                  </button>
                )}
                {error.includes('购买') && (
                  <button className="linkish" onClick={() => wd.openExternal('https://www.minecraft.net/store/minecraft-java-bedrock-edition')}>
                    {t('去购买')}
                  </button>
                )}
              </div>
            )}

            <div className="dialog-actions">
              <button className="ghost" onClick={props.onClose}>{t('取消')}</button>
              {phase === 'waiting' ? (
                <button className="danger-btn" onClick={async () => { await wd.auth.cancel(); setPhase('idle') }}>
                  {t('终止')}
                </button>
              ) : (
                <button className="primary" disabled={needsClientId} onClick={start}>
                  {t('登录')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function MemoryField(props: { value: number; min: number; max: number; onCommit: (v: number) => void }) {
  // 自己画滑块：原生 range 的拇指中心到不了轨道两端，右侧永远剩一截没填充
  // 这里用 left + translateX(-pct%) 让拇指左缘贴 0%、右缘贴 100%
  const [draft, setDraft] = useState(props.value)
  const dragging = useRef(false)
  const trackRef = useRef<HTMLDivElement>(null)

  useEffect(() => { setDraft(props.value) }, [props.value])

  const pct = props.max > props.min
    ? ((draft - props.min) / (props.max - props.min)) * 100
    : 0

  const valueAt = (clientX: number) => {
    const el = trackRef.current
    if (!el) return draft
    const r = el.getBoundingClientRect()
    const t = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)))
    const raw = props.min + t * (props.max - props.min)
    return Math.min(props.max, Math.max(props.min, Math.round(raw / 512) * 512))
  }

  const commit = () => {
    if (draft !== props.value) props.onCommit(draft)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragging.current = true
    setDraft(valueAt(e.clientX))
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragging.current) setDraft(valueAt(e.clientX))
  }
  const onPointerUp = () => {
    dragging.current = false
    commit()
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = 512
    let next = draft
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = draft - step
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = draft + step
    else if (e.key === 'Home') next = props.min
    else if (e.key === 'End') next = props.max
    else return
    e.preventDefault()
    setDraft(Math.min(props.max, Math.max(props.min, next)))
  }

  return (
    <div className="mem-field">
      <span className="mem-end">{props.min / 1024} GB</span>
      <div
        className="mem-slider"
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-valuemin={props.min / 1024}
        aria-valuemax={props.max / 1024}
        aria-valuenow={draft / 1024}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onBlur={commit}
      >
        <div className="mem-fill" style={{ width: `${pct}%` }} />
        <div className="mem-thumb" style={{ left: `${pct}%`, transform: `translateX(-${pct}%)` }} />
      </div>
      <span className="mem-end">{props.max / 1024} GB</span>
      <span className="mem-value">{draft / 1024} GB</span>
    </div>
  )
}

function PlayerNameField(props: {
  value: string
  onCommit: (v: string) => void
  lockedName?: string | null
  onLockedClick?: () => void
}) {
  const [draft, setDraft] = useState(props.value)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { setDraft(props.value) }, [props.value])

  // 正版登录后名字由微软账号决定，不让在这里改
  if (props.lockedName) {
    return (
      <div className="name-field locked" onClick={props.onLockedClick} role="button" tabIndex={0}>
        <span className="name-locked-value">{props.lockedName}</span>
        <span className="name-locked-hint">{t('由微软账号管理')}</span>
      </div>
    )
  }

  const commit = () => {
    const v = draft.trim()
    if (v && !/^[A-Za-z0-9_]{3,16}$/.test(v)) {
      setError(t('需为 3-16 位字母、数字或下划线'))
      return
    }
    setError(null)
    if (v !== props.value) props.onCommit(v)
  }

  return (
    <div className="name-field">
      <input
        value={draft}
        placeholder="Player"
        onChange={(e) => { setDraft(e.target.value); setError(null) }}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      />
      {error && <em className="name-error">{error}</em>}
    </div>
  )
}

function JavaDialog(props: {
  javas: { major: number; path: string; verified?: boolean }[]
  busy: string | null
  onRefresh: () => void
  onInstall: () => void
  onClose: () => void
}) {
  const ready = props.javas.some((j) => j.major >= 17)
  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h3>{t('Java 环境')}</h3>
        <p className="dialog-note">
          {t('启动器会实际执行一次 java -version 以确认其可运行，而非仅检查文件是否存在')}
        </p>

        <div className="conflict-list">
          {props.javas.length === 0 && (
            <div className="java-empty">{t('未检测到可用的 Java')}</div>
          )}
          {props.javas.map((j) => (
            <div className="conflict-row" key={j.path}>
              <div className="conflict-icon java-badge">J{j.major}</div>
              <div className="conflict-body">
                <div className="conflict-title">
                  Java {j.major}
                  {j.verified && <span className="java-ok">{t('已验证')}</span>}
                </div>
                <div className="conflict-meta"><span className="java-path">{j.path}</span></div>
              </div>
            </div>
          ))}
        </div>

        <div className={`ob-status ${ready ? 'ok' : 'bad'}`}>
          <strong>{ready ? t('运行环境就绪') : t('缺少可用的 Java')}</strong>
          <p>
            {ready
              ? t('启动时将根据游戏版本的要求自动选择')
              : t('缺少 Java 时无法启动任何世界可由启动器自动下载，并存放于其自身目录')}
          </p>
          {props.busy && <p className="ob-busy">{props.busy}</p>}
        </div>

        <div className="dialog-actions">
          <button className="ghost" onClick={props.onRefresh}>{t('重新检测')}</button>
          <button
            className="linkish java-manual"
            onClick={() => wd.openExternal('https://adoptium.net/temurin/releases/?version=21')}
          >
            {t('手动下载')}
          </button>
          <button className="primary" onClick={props.onInstall} disabled={Boolean(props.busy)}>
            {props.busy ? props.busy : t('自动安装 Java 21')}
          </button>
        </div>
      </div>
    </div>
  )
}

function SettingsDialog(props: {
  theme: 'light' | 'dark'
  lang: 'zh' | 'en'
  playerName: string
  account: { name: string; uuid: string } | null
  onOpenAuth: () => void
  onSignOut: () => Promise<void>
  onRenameLocked?: () => void
  memoryMB: number
  memMin: number
  memMax: number
  totalMem: number
  onChange: (patch: {
    theme?: 'light' | 'dark'
    lang?: 'zh' | 'en'
    playerName?: string
    memoryMB?: number
  }) => void
  onClose: () => void
  onReplay: () => void
}) {
  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>{t('设置')}</h3>

        <div className="setting-row">
          <div className="setting-label">
            <strong>{t('外观')}</strong>
            <p>{t('浅色或深色，立刻生效')}</p>
          </div>
          <div className="seg">
            <button
              className={props.theme === 'light' ? 'on' : ''}
              onClick={() => props.onChange({ theme: 'light' })}
            >
              {t('浅色')}
            </button>
            <button
              className={props.theme === 'dark' ? 'on' : ''}
              onClick={() => props.onChange({ theme: 'dark' })}
            >
              {t('深色')}
            </button>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-label">
            <strong>{t('语言')}</strong>
            <p>{t('界面语言')}</p>
          </div>
          <div className="seg">
            <button
              className={props.lang === 'zh' ? 'on' : ''}
              onClick={() => props.onChange({ lang: 'zh' })}
            >
              {t('中文')}
            </button>
            <button
              className={props.lang === 'en' ? 'on' : ''}
              onClick={() => props.onChange({ lang: 'en' })}
            >
              English
            </button>
          </div>
        </div>

        <div className="setting-row">
          <div className="setting-label">
            <strong>{t('账号')}</strong>
            <p>
              {props.account
                ? tf('已登录正版：{0}', props.account.name)
                : t('未登录正版，当前使用离线身份')}
            </p>
          </div>
          {props.account ? (
            <HoldButton label={t('退出登录')} resetAfter={700} onComplete={async () => { await props.onSignOut(); }} />
          ) : (
            <button className="ghost" onClick={props.onOpenAuth}>{t('登录正版')}</button>
          )}
        </div>

        <div className="setting-row">
          <div className="setting-label">
            <strong>{t('玩家名')}</strong>
            <p>
              {props.account
                ? t('游戏名由微软账号决定，改名需要到 Minecraft 官网')
                : t('离线模式下的角色名，3-16 位字母、数字或下划线修改后，已有存档中的角色数据不会跟随')}
            </p>
          </div>
          <PlayerNameField
            value={props.playerName}
            onCommit={(v) => props.onChange({ playerName: v })}
            lockedName={props.account?.name || null}
            onLockedClick={props.onRenameLocked}
          />
        </div>

        <div className="setting-row stack">
          <div className="setting-label">
            <strong>{t('游戏内存')}</strong>
            <p>{t('下次启动生效')}</p>
          </div>
          <MemoryField
            value={props.memoryMB}
            min={props.memMin}
            max={props.memMax}
            onCommit={(v) => props.onChange({ memoryMB: v })}
          />
        </div>

        <div className="dialog-actions">
          <button className="primary" onClick={props.onClose}>{t('完成')}</button>
        </div>
      </div>
    </div>
  )
}

function ModTray(props: {
  world: World
  rect: DOMRect
  onEnter: () => void
  onLeave: () => void
  onDragStart: (item: { worldId: string; filename: string; bucket: string; title: string }, e: React.DragEvent) => void
  onDragEnd: () => void
  onAskRemove?: (item: { worldId: string; filename: string; bucket: string; title: string }) => void
}) {
  const items = [
    ...props.world.mods.map((m) => ({ ...m, bucket: 'mods' })),
    ...props.world.shaderpacks.map((m) => ({ ...m, bucket: 'shaderpacks' })),
    ...props.world.resourcepacks.map((m) => ({ ...m, bucket: 'resourcepacks' })),
  ]
  if (items.length === 0) return null

  const width = 260
  const left = Math.max(12, Math.min(props.rect.left, window.innerWidth - width - 12))
  const top = props.rect.top - 10

  return (
    <div
      className="tray"
      style={{ left, top, width }}
      onMouseEnter={props.onEnter}
      onMouseLeave={props.onLeave}
    >
      <div className="tray-head">
        <span>{props.world.name}</span>
        <em>{tf('{0} 项', items.length)}</em>
      </div>
      <div className="tray-list">
        {items.map((item) => (
          <div
            key={item.id}
            className={`tray-item ${item.enabled === false ? 'off' : ''}`}
            draggable
            title={t('拖至底部垃圾桶可移除')}
            onDragStart={(e) => props.onDragStart(
              { worldId: props.world.id, filename: item.filename, bucket: item.bucket, title: item.title },
              e,
            )}
            onDragEnd={props.onDragEnd}
          >
            <span className="tray-icon">
              {item.icon ? <img src={item.icon} alt="" /> : (item.title || '?').slice(0, 1)}
            </span>
            <span className="tray-name">{item.title}</span>
            <span className="tray-kind">
              {item.bucket === 'shaderpacks' ? t('光影') : item.bucket === 'resourcepacks' ? t('资源包') : ''}
            </span>
            <span className={`tray-ver ${item.staleFor ? 'stale' : item.mcRange && !(item.gameVersions || []).length ? 'unknown' : ''}`}>
              {versionLabel(item)}
            </span>
            {item.bucket === 'resourcepacks' && props.onMove && (
              <span className="tray-arrows">
                <button draggable={false} onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); props.onMove!(item, 'up') }} title={t('上移')}>↑</button>
                <button draggable={false} onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); props.onMove!(item, 'down') }} title={t('下移')}>↓</button>
              </span>
            )}
            <button
              draggable={false}
              className={`tray-toggle ${item.enabled === false ? 'off' : ''}`}
              title={item.enabled === false ? t('启用') : t('停用')}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); props.onToggle?.(item) }}
            >
              {item.enabled === false ? '○' : '●'}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

function Onboarding(props: {
  lang: 'zh' | 'en'
  onLang: (l: 'zh' | 'en') => void
  javas: { major: number; path: string }[]
  versions: string[]
  onRefreshJava: () => Promise<void>
  onDone: () => void
  onImported?: () => Promise<void>
  onError?: (msg: string) => void
}) {
  const [step, setStep] = useState(0)
  const [installing, setInstalling] = useState<string | null>(null)
  const [saves, setSaves] = useState<{ dir: string | null; saves: any[] } | null>(null)
  const [chosen, setChosen] = useState<Record<string, boolean>>({})
  const [importing, setImporting] = useState<string | null>(null)
  const [hover, setHover] = useState<{ save: any; rect: DOMRect; dialog: DOMRect | null } | null>(null)
  const count = Object.values(chosen).filter(Boolean).length

  const fmtDate = (ms: number) => {
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  // 一进引导就扫描存档目录，走到这一步时列表已经就绪，不会「先空后长」
  useEffect(() => {
    if (saves) return
    wd.saves.scan({}).then((r: any) => setSaves(r)).catch(() => setSaves({ dir: null, saves: [] }))
  }, [saves])

  useEffect(() => {
    const off = wd.onProgress((p: any) => {
      if (p?.phase === 'import' && p?.message) setImporting(pmsg(p))
    })
    return off
  }, [])

  const doImport = async () => {
    if (!saves?.saves?.length) return
    setImporting(t('正在导入…'))
    try {
      const items = saves.saves
        .filter((s: any) => chosen[s.path || s.dirName])
        .map((s: any) => ({ path: s.path, dirName: s.dirName }))
      await wd.saves.import({ items })
      await props.onImported?.()
      setImporting(null)
      props.onDone()
    } catch (e: any) {
      setImporting(null)
      props.onError?.(cleanErr(e))
    }
  }
  const best = Math.max(0, ...props.javas.map((j) => j.major))
  const ready = best >= 17

  const autoInstall = async () => {
    setInstalling(t('准备中…'))
    try {
      await wd.java.install(21)
      await props.onRefreshJava()
      setInstalling(null)
    } catch (e: any) {
      setInstalling(t('安装失败：') + cleanErr(e))
    }
  }

  useEffect(() => {
    const off = wd.onJavaProgress((p: any) => {
      if (p?.message) setInstalling(pmsg(p))
    })
    return off
  }, [])

  return (
    <div className="onboarding">
      <div className="ob-card">
        <div className="ob-dots">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={i === step ? 'on' : i < step ? 'done' : ''} />
          ))}
        </div>

        {step === 0 && (
          <>
            <div className="ob-lang">
              <button
                className={props.lang === 'zh' ? 'on' : ''}
                onClick={() => props.onLang('zh')}
              >{t('中文')}</button>
              <button
                className={props.lang === 'en' ? 'on' : ''}
                onClick={() => props.onLang('en')}
              >English</button>
            </div>
            <h1 className="ob-title">{t('将模组拖入世界，其余交由启动器处理')}</h1>
            <p className="ob-sub">{t('与其他启动器相比，本启动器有三点不同')}</p>
            <ul className="ob-points">
              <li>
                <span className="ob-ico">1</span>
                <div>
                  <strong>{t('拖入即完成安装')}</strong>
                  <p>{t('模组、光影与资源包均可直接拖至世界卡片，无需选择目录，也无需手动解压')}</p>
                </div>
              </li>
              <li>
                <span className="ob-ico">2</span>
                <div>
                  <strong>{t('加载器自动选择')}</strong>
                  <p>{t('世界的加载器由首个拖入的模组决定，Fabric、Forge 与 NeoForge 均自动识别')}</p>
                </div>
              </li>
              <li>
                <span className="ob-ico">3</span>
                <div>
                  <strong>{t('依赖自动补全')}</strong>
                  <p>{t('前置依赖、Iris、Sodium 与 Fabric API 等组件均会自动安装')}</p>
                </div>
              </li>
            </ul>
            <div className="ob-actions">
              <button className="primary" onClick={() => setStep(1)}>{t('下一步')}</button>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h1 className="ob-title">{t('检查运行环境')}</h1>
            <p className="ob-sub">{t('Minecraft 需要 Java 运行环境不同游戏版本要求的 Java 版本不同，启动时将自动选择')}</p>

            {!ready ? (
              <div className={`ob-status ${props.javas.length === 0 ? 'bad' : 'warn'}`}>
                <strong>{props.javas.length === 0 ? t('未检测到 Java') : t('Java 版本过低')}</strong>
                <p>
                  {t('缺少 Java 时无法启动任何世界点击下方按钮，启动器将下载 Java 21 并存放于自身目录，不影响系统中已安装的版本')}
                </p>
                {props.javas.length > 0 && (
                  <div className="ob-javas">
                    {props.javas.map((j) => (
                      <span key={j.major} className="ob-java-chip">Java {j.major}</span>
                    ))}
                  </div>
                )}
                <div className="ob-install">
                  <button className="primary" onClick={autoInstall} disabled={Boolean(installing)}>
                    {installing ? installing : t('自动安装 Java 21')}
                  </button>
                  <button
                    className="linkish"
                    onClick={() => wd.openExternal('https://adoptium.net/temurin/releases/?version=21')}
                  >
                    {t('手动下载')}
                  </button>
                </div>
                {installing && installing.startsWith(t('安装失败')) && (
                  <p className="ob-err">{installing}</p>
                )}
              </div>
            ) : (
              <div className={`ob-status ${ready ? 'ok' : 'warn'}`}>
                <strong>{ready ? t('运行环境就绪') : t('Java 版本过低')}</strong>
                <div className="ob-javas">
                  {props.javas.map((j) => (
                    <span key={j.major} className="ob-java-chip">Java {j.major}</span>
                  ))}
                </div>
                <p>
                  {ready
                    ? t('当前环境可运行绝大多数游戏版本1.20.1 要求 Java 17，未安装时使用更高版本替代')
                    : t('当前仅支持 1.16.5 及更早版本，建议安装 Java 21')}
                </p>
              </div>
            )}

            <div className="ob-actions">
              <button className="ghost" onClick={() => props.onRefreshJava()}>{t('重新检测')}</button>
              <button className="primary" onClick={() => setStep(2)}>
                {ready ? t('下一步') : t('暂时跳过')}
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="ob-title">{t('把已有的世界带进来')}</h1>
            <p className="ob-sub">{t('从官方启动器的存档目录导入，地形与进度都会保留')}</p>
            <ImportPanel
              initial={saves}
              onSkip={() => setStep(3)}
              onDone={async () => {
                await props.onImported?.()
                setStep(3)
              }}
            />
          </>
        )}

        {step === 3 && (
          <>
            <h1 className="ob-title">{t('准备就绪')}</h1>
            <p className="ob-sub">
              {t('新建世界后，将模组或光影拖至其卡片即可，整个过程中无需点击任何按钮')}
            </p>
            <div className="ob-demo">
              <span className="ob-demo-item">
                <span className="ob-demo-card" />
                <em>{t('世界卡片')}</em>
              </span>
              <span className="ob-demo-arrow">←</span>
              <span className="ob-demo-item">
                <span className="ob-demo-file">sodium.jar</span>
                <em>{t('拖入文件')}</em>
              </span>
            </div>
            <p className="ob-hint">{t('首次启动将停留在标题界面创建存档后，后续启动可直接进入世界')}</p>
            <div className="ob-actions">
              <button className="primary" onClick={props.onDone}>{t('开始使用')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function CrashDialog(props: {
  crash: { summary?: string | null; suspects: any[]; kind?: string | null }
  onClose: () => void
  onDisable: () => void
  onRaiseMemory: () => void
  onCopy: () => void
}) {
  const oom = props.crash.kind === 'oom'
  return (
    <div className="overlay" onClick={props.onClose}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h3>{oom ? t('内存不足') : t('游戏异常终止')}</h3>
        <p className="dialog-note">
          {props.crash.summary ? tf('崩溃原因：{0}', props.crash.summary) : t('未能获取具体原因')}
          {oom
            ? t('Java 堆内存耗尽导致退出，与模组无关提高内存分配即可，禁用模组解决不了这个问题')
            : t('这些模组最可能导致了崩溃，禁用后通常可以正常启动')}
        </p>

        {!oom && (
          <div className="conflict-list">
            {props.crash.suspects.map((s) => (
              <div className="conflict-row" key={s.path}>
                <div className="conflict-icon"><span>{(s.title || '?').slice(0, 1)}</span></div>
                <div className="conflict-body">
                  <div className="conflict-title">{s.title}</div>
                  <div className="conflict-meta"><span>{s.file}</span></div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="dialog-actions">
          <button className="ghost" onClick={props.onCopy}>{t('复制崩溃信息')}</button>
          <button className="ghost" onClick={props.onClose}>{t('暂不处理')}</button>
          {oom ? (
            <button className="primary" onClick={props.onRaiseMemory}>{t('提高内存')}</button>
          ) : (
            <button className="primary" onClick={props.onDisable}>{t('禁用并重试')}</button>
          )}
        </div>
      </div>
    </div>
  )
}

function ConflictDialog(props: {
  conflicts: any[]
  world?: World
  onCancel: () => void
  onForce: () => void
  onReplace: (c: any) => void
  onDrop: () => void
  onMigrate: (version: string) => void
}) {
  // 只涉及版本、且有明确目标版本时，走「三选一」那套
  const versionOnly = props.conflicts.every((c) => c.reason === 'version') &&
    props.conflicts.some((c) => c.suggestedVersion)
  const target = props.conflicts.map((c) => c.suggestedVersion).find(Boolean) || null
  const downgrade = props.conflicts.some((c) => c.direction === 'down')
  return (
    <div className="overlay" onClick={props.onCancel}>
      <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
        <h3>
          {versionOnly && target
            ? t('模组版本与这个世界不符')
            : props.conflicts.every((c) => c.reason === 'shader')
            ? t('这些光影与当前版本不符')
            : t('这些模组无法加入')}
        </h3>
        <p className="dialog-note">
          {versionOnly && target && downgrade
            ? tf('「{0}」是 {1} 世界，这些模组只支持到 {2}没有找到 {1} 对应的替代版本可以把世界降级到 {2}，但降级后的存档可能打不开或损坏',
              props.world?.name || t('此世界'),
              props.conflicts[0]?.currentVersion || '',
              target)
            : versionOnly && target
            ? tf('「{0}」是 {1} 世界，这些模组需要 {2}没有找到 {1} 对应的替代版本是否把世界更新到 {2} 来适配？',
              props.world?.name || t('此世界'),
              props.conflicts[0]?.currentVersion || '',
              target)
            : props.conflicts.every((c) => c.reason === 'shader')
            ? tf('「{0}」是 {1} 世界，这些光影没有声明支持它强行放入可能加载失败，建议改装匹配版本',
              props.world?.name || t('此世界'),
              props.conflicts[0]?.currentVersion || '')
            : props.conflicts.every((c) => c.reason === 'version')
            ? tf('「{0}」是 {1} 世界，下列模组要求的是别的游戏版本放入后会被游戏忽略',
              props.world?.name || t('此世界'),
              props.conflicts[0]?.currentVersion || '')
            : tf('「{0}」当前为 {1} 世界，下列模组要求其他加载器放入后将被游戏忽略，不会报错，也不会生效',
              props.world?.name || t('此世界'),
              LOADER_LABEL[props.world?.loader || props.conflicts[0]?.currentLoader || 'auto'])}
        </p>
        {versionOnly && downgrade && (
          <div className="ob-status bad migrate-warn">
            <strong>{t('降级可能损坏存档')}</strong>
            <p>{t('新版本保存过的存档，旧版本游戏通常打不开建议先备份再降级')}</p>
          </div>
        )}
        <div className="conflict-list">
          {props.conflicts.map((c) => (
            <div className="conflict-row" key={c.filename}>
              <div className="conflict-icon">
                {c.icon ? <img src={c.icon} alt="" /> : <span>{(c.title || '?').slice(0, 1)}</span>}
              </div>
              <div className="conflict-body">
                <div className="conflict-title">{c.title}</div>
                <div className="conflict-meta">
                  {c.reason === 'shader' ? (
                    <>
                      {t('支持至')} <em className="req">{c.requiredGame}</em>
                      <span className="vs">·</span>
                      <span>{t('当前为')} {c.currentVersion}</span>
                    </>
                  ) : c.reason === 'loader' ? (
                    <>
                      {t('需要')} {(c.requiredLoaders || []).map((l: string) => (
                        <em key={l} className="req">{LOADER_LABEL[l] || l}</em>
                      ))}
                      <span className="vs">·</span>
                      <span>{t('当前为')} {LOADER_LABEL[c.currentLoader] || c.currentLoader}</span>
                    </>
                  ) : (
                    <>
                      {t('需要')} <em className="req">{c.requiredGame}</em>
                      <span className="vs">·</span>
                      <span>{t('当前为')} {c.currentVersion}</span>
                    </>
                  )}
                </div>
                {c.replacement && (
                  <button className="ghost small" onClick={() => props.onReplace(c)}>
                    {tf('改装 {0}', c.replacement.versionNumber)}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="dialog-actions">
          {versionOnly && target ? (
            <>
              <button className="ghost" onClick={props.onDrop}>{t('移出该模组')}</button>
              <button className="ghost" onClick={props.onForce}>{t('强行运行')}</button>
              <button className={downgrade ? 'primary danger-soft' : 'primary'} onClick={() => props.onMigrate(target)}>
                {downgrade ? tf('降低世界版本到 {0}', target) : tf('更新世界版本到 {0}', target)}
              </button>
            </>
          ) : (
            <>
              <button className="ghost" onClick={props.onCancel}>{t('取消')}</button>
              <button className="ghost danger" onClick={props.onForce}>
                {props.conflicts.every((c) => c.reason === 'shader')
                  ? t('仍然放入')
                  : t('仍然放入（将被忽略）')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/* ─────────────────────────── bits ─────────────────────────── */

function ChipRow({ world, onEnter, onLeave }: {
  world: World
  onEnter: (e: React.MouseEvent<HTMLDivElement>) => void
  onLeave: () => void
}) {
  const all = [...world.mods, ...world.shaderpacks, ...world.resourcepacks]
  const icons = all.filter((i) => i.icon).slice(0, 5)
  const total = all.length
  if (!total) return null
  return (
    <div className="chips" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {icons.map((i) => (
        <img key={i.id} src={i.icon!} alt="" title={i.title} />
      ))}
      {total > icons.length && <span className="more">+{total - icons.length}</span>}
    </div>
  )
}

function compatibleLoaders(worldLoader: string, modLoaders: string[]) {
  if (!worldLoader || worldLoader === 'auto') return true
  if (modLoaders.includes(worldLoader)) return true
  if (worldLoader === 'quilt' && modLoaders.includes('fabric')) return true
  if (worldLoader === 'neoforge' && modLoaders.includes('forge')) return true
  return false
}

function formatBytes(n: number) {
  if (!n) return '0 B'
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`
  if (n >= 1024) return `${Math.round(n / 1024)} KB`
  return `${n} B`
}


/** 托盘里显示「适配哪些游戏版本」的短标签 */

/** 常见版本的资源包格式号；表里没有的版本就不下结论 */
const PACK_FORMAT_BY_VERSION: Record<string, number> = {
  '1.16.5': 6, '1.17.1': 7, '1.18.2': 8, '1.19.4': 12,
  '1.20.1': 15, '1.20.4': 22, '1.20.6': 32,
  '1.21.1': 34, '1.21.4': 46, '1.21.5': 55, '1.21.6': 63,
}

function versionLabel(item: any): string {
  if (item.staleFor) return t('未适配') + ' ' + item.staleFor
  const list = Array.isArray(item.gameVersions) ? item.gameVersions.filter(Boolean) : []
  if (list.length) {
    if (list.length === 1) return list[0]
    const sorted = [...list].sort((x: string, y: string) => {
      const px = String(x).split('.').map(Number)
      const py = String(y).split('.').map(Number)
      for (let i = 0; i < Math.max(px.length, py.length); i++) {
        const d = (px[i] || 0) - (py[i] || 0)
        if (d) return d
      }
      return 0
    })
    return `${sorted[0]} – ${sorted[sorted.length - 1]}`
  }
  if (item.mcRange) return String(item.mcRange)
  return ''
}

function cleanErr(e: any) {
  return String(e?.message || e)
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^Error:\s*/, '')
}

function fmt(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`
  return String(n)
}

function Logo() {
  return (
    <svg className="logo" width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path d="M12 2 21 7v10l-9 5-9-5V7l9-5Z" fill="url(#g)" />
      <path d="m12 2 9 5-9 5-9-5 9-5Z" fill="#fff" fillOpacity=".85" />
      <path d="M12 12v10" stroke="#000" strokeOpacity=".35" strokeWidth="1.2" />
      <defs>
        <linearGradient id="g" x1="3" y1="2" x2="21" y2="22">
          <stop stopColor="#8ef0a0" />
          <stop offset="1" stopColor="#3fae6a" />
        </linearGradient>
      </defs>
    </svg>
  )
}

const IconCheck = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 8.5l3.2 3.2L13 4.8" />
  </svg>
)

const IconChevron = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 6l4 4 4-4" />
  </svg>
)

const IconBox = () => (
  <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 1.8l5.4 2.7v7L8 14.2 2.6 11.5v-7L8 1.8z" />
    <path d="M2.6 4.5L8 7.2l5.4-2.7M8 7.2v7" />
  </svg>
)

const IconSearch = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
  </svg>
)
const IconPlus = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
    <path d="M12 5v14M5 12h14" />
  </svg>
)
const IconPlay = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z" /></svg>
)
const IconSwap = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 6.5 6.5 4 9 6.5" />
    <path d="M6.5 4v8" />
    <path d="M12 9.5 9.5 12 7 9.5" />
    <path d="M9.5 12V4" />
  </svg>
)

const IconFolder = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
    <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h9A1.5 1.5 0 0 1 21 10v7.5A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-10Z" />
  </svg>
)
const IconTrash = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7">
    <path d="M4 7h16M9 7V5h6v2M6 7l1 12h10l1-12" />
  </svg>
)
const IconStop = () => (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
)
const IconX = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
)
