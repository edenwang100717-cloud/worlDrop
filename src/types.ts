export type Loader = 'fabric' | 'quilt' | 'forge' | 'neoforge' | 'vanilla'

export interface InstalledItem {
  id: string
  filename: string
  title: string
  icon?: string | null
  enabled: boolean
  projectId?: string
  versionId?: string
  versionNumber?: string
  required?: boolean
  addedAt?: string
  /** Modrinth 声明的游戏版本；光影兼容检查用 */
  gameVersions?: string[]
  mcRange?: string | null
  /** Iris 曾因这个包崩溃过；下次启动前自动停用 */
  crashed?: boolean
  disabledByShaderGuard?: boolean
}

export interface World {
  id: string
  name: string
  mcVersion: string
  loader: Loader
  hue: number
  createdAt: string
  mods: InstalledItem[]
  shaderpacks: InstalledItem[]
  resourcepacks: InstalledItem[]
}

export interface SearchHit {
  projectId: string
  slug: string
  title: string
  description: string
  iconUrl: string | null
  downloads: number
  author: string
  categories: string[]
  clientSide: string
  loaders?: string[]
}

export interface DropItem {
  path: string
  filename: string
  kind: 'mod' | 'shaderpack' | 'resourcepack' | 'datapack' | 'modpack' | 'plugin' | 'unknown'
  title: string
  icon?: string | null
  loaderHint?: string
  modIds?: string[]
}

export const LOADER_LABEL: Record<string, string> = {
  fabric: 'Fabric',
  quilt: 'Quilt',
  forge: 'Forge',
  neoforge: 'NeoForge',
  vanilla: '原版',
  auto: '',           // 留空，界面上走 t('未定') 才能跟着语言变
}

export const KIND_LABEL: Record<string, string> = {
  mod: '模组',
  shaderpack: '光影',
  resourcepack: '资源包',
  datapack: '数据包',
  modpack: '整合包',
  plugin: '插件',
  unknown: '未知文件',
}
