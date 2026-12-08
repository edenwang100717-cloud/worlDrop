# worlDrop

把模组、光影、资源包、存档直接拖到一张「世界」卡片上，启动器自己搞定版本、加载器、Java 和启动参数。

> 目标很简单：**让不懂技术的人也能玩上模组，而且全程免费。**

当前版本：**0.4.0 系列** · macOS · 未签名（ad-hoc）· Windows 尚未支持

---

## 为什么和别的启动器不一样

传统启动器以**版本**为单位：选版本 → 装加载器 → 把模组塞进全局 `mods/` → 启动 → 进游戏选世界。
玩家脑子里要维护一张「版本 × 加载器 × 兼容性」的表。

worlDrop 以**世界**为单位：

```
拖一个 jar 到世界卡片上
  → 读 jar 里的元数据，认出它是什么、要哪个版本、哪个加载器
  → 装到这个世界自己的 mods/ 里
  → 点卡片就是启动，不用再选版本
```

三个变化：

- **主操作从"配置"变成"拖"** —— 不需要理解加载器是什么
- **一切属于世界** —— 模组、光影、资源包、存档都在一个自包含的容器里，可以整体复制、备份、搬走
- **默认值优先** —— 版本、加载器、Java、内存都自动推断，用户只在推断错时才需要动手

---

## 现在真的能用的

### 世界

- 新建 / 删除 / 重命名 / 拖拽排序世界，每个世界绑定自己的 MC 版本
- **最近启动的世界自动排到最前**
- **删除进回收站**，左下角有撤回键（保留最近 3 步），删除弹窗也写明了"可以从回收站找回"
- **世界身份绑定**：创建时是正版还是离线就定死，正版世界只能用创建它的账号打开，离线世界永远用离线身份启动
- **复制世界**：右键把世界复制一份给另一个身份，角色数据一起搬过去（复制走临时目录，失败不留半成品）

### 模组与资源

- 拖 `.jar` 进卡片，自动落位到该世界的 `mods/`
- 加载器不用选：第一个拖进去的模组决定它是 Fabric / Forge / NeoForge 世界
- 拖错加载器或版本不匹配会拦下来说明原因，不会静默塞进去
- 从 Modrinth 搜索模组与光影，按世界版本 / 加载器过滤，下载后校验 sha512
- 自动补 `required` 依赖；启动前再查一遍，缺前置直接告诉你缺什么
- 光影自动进 `shaderpacks/`，并按声明自动补装 Iris + Sodium
- 资源包装完自动写进 `options.txt` 的 `resourcePacks`，进游戏就生效
- 移除模组是"挪到 `.trash/`"，可复原

### 存档

- **从官方启动器导入存档**：列出所有存档，悬停可看 `icon.png` 大图预览
- 世界卡片的存档显示，导入后直接进游戏

### 启动

- 原版 / Fabric / Forge / NeoForge 都能启动，Forge 系用官方 installer 安装
- Java 自动检测（真的执行一次 `java -version`），找不到可一键下载 Temurin JRE
- 内存可调（物理内存 20%–80%），改动下次启动生效
- 启动进度实时显示在卡片上；只有一个存档时用 `--quickPlaySingleplayer` 直达

### 崩溃与修复

- 每次装东西记一个变更集；崩溃后读 `crash-reports/` 里的 `Mod File:` 行，认出可疑模组并一键禁用
- 内存耗尽导致的崩溃单独识别，不会误报成"可疑模组"
- **光影与版本不匹配单独识别**：Iris 报 `Unknown variable: BIOME_*` 时先弹提醒，退出后给「一键关掉这个光影」（改名为 `.disabled` 并清空 `iris.properties` 的选择）

### 皮肤

- 拖一张 64×64 PNG 进窗口：嗅探 → 勾选世界 → 写入
- 缺 CustomSkinLoader 时**按世界版本自动安装**，不需要用户动手
- PNG 直接拖到某张世界卡上：只对这个世界生效，不进勾选模式
- **正版身份走官网**：拖入后直接给官方换肤页入口，启动器不代改账号皮肤
- 离线身份写 `CustomSkinLoader/LocalSkin/skins/<玩家名>.png`，文件名与启动时用的玩家名严格一致

### 模块

- 点左上角 worlDrop 图标打开模块管理器，可以打开已装模块
- 模块在模块管理器里点 ✕ 删除，确认弹窗显示模块自己的图标；删除键长按 1.3 秒
- 模组不再有行内 ✕，统一拖到底部垃圾桶删除
- 把模块文件夹拖进窗口即可安装；模块格式见 `skindrop/module/module.json`
- 模块页面通过 `wdmod://` 协议加载，顶部 logo 或三指左右滑在「世界 / 模块」之间切换
- 模块语言跟随 worlDrop：中文/English 会通过 URL `?lang=` 和 `worlDrop:lang` 同步给模块
- **skinDrop 已经是模块**：`skindrop/module`（或桌面 `skinDrop-module`）拖进来即可
- 模块里导出皮肤时选「导入 worlDrop 世界」，直接写进选中世界的 `CustomSkinLoader/LocalSkin/skins/`

### 账号

- 正版登录已打通：应用内窗口完成微软授权，Mojang 审核已通过，可进正版服务器
- 令牌用系统钥匙串加密，磁盘上只有密文；明文只在主进程内存里，退出登录立刻清空
- 设置里可以登录 / 退出正版；未登录时用离线身份

### 界面

- 浅色 / 深色，中文 / English（文案走 `src/i18n.ts`，中英对照齐全）

---

## 还没做的

- **Windows 版**（当前最大短板）
- 代码签名 + 公证（未签名导致首次打开会提示）
- 自动更新
- `.mrpack` 导入导出

---

## 安装

从 [Releases](../../releases) 下载 dmg，拖进「应用程序」。

未签名，首次打开会被系统拦一次：

```
右键点图标 → 打开 → 仍要打开
```

或者：

```bash
xattr -dr com.apple.quarantine /Applications/worlDrop.app
```

---

## 自己构建

```bash
pnpm install
bash scripts/build-dmg.sh      # → build/worlDrop.dmg
```

打包做的事：复制 Electron 骨架 → 改名 → 改 Info.plist → 塞入 `dist/` 和 `electron/` →
带上 `LICENSE` 与 `THIRD-PARTY-NOTICES.txt` → ad-hoc 签名 → `hdiutil` 打成 dmg。

> 构建必须在 `/tmp` 里进行。工作目录在 iCloud Drive 下时，系统会给 bundle 挂上
> `com.apple.FinderInfo` 之类的属性，`codesign` 会直接拒绝，而且清不掉。

开发时：

```bash
pnpm start          # 构建 + 打开窗口
```

> DSH 本身是 Electron 应用，环境里带着 `ELECTRON_RUN_AS_NODE=1`，直接跑会退化成纯 Node。
> 用 `env -u ELECTRON_RUN_AS_NODE` 启动。

自测：

```bash
pnpm shot           # 真实窗口跑一遍端到端检查，结果写到 shots/
```

---

## 结构

```
electron/main.cjs      主进程：世界存储、嗅探、Modrinth、下载、启动、身份校验
electron/preload.cjs   contextBridge 暴露的最小 API
electron/mc/           版本清单、下载、安装、启动、Java、NBT、JAR 元数据、认证
src/App.tsx            界面与拖拽逻辑
src/styles.css         全部样式
src/i18n.ts            中英文案（中文原文当 key）
skindrop/              独立皮肤编辑器；skindrop/module 是可拖入 worlDrop 的模块文件夹
site/                  落地页
scripts/build-dmg.sh   打包
scripts/bump-version.mjs  版本号自增（0.4.0.N）
```

数据目录：

```
~/Library/Application Support/worlddrop/
  worlds.json            世界清单（原子写 + .bak 备份）
  worlds/<id>/           每个世界独立的 gameDir：mods/ shaderpacks/ saves/ config/ logs/
  worlds-trash/          删掉的世界（可撤回、可手动找回）
  mc/                    所有世界共享：versions/ libraries/ assets/ natives/
  settings.json          设置与账号（令牌为钥匙串密文）
```

---

## 一些踩过的坑

- **Vite 8 用不了**：依赖的 rolldown 原生模块在这台机器上签名校验失败，改用 esbuild 直接打包
- **Electron ESM 主进程**：`import { app } from 'electron'` 拿不到具名导出，退回 CJS
- **Electron 45 移除了 `File.path`**：拖拽取路径必须走 `webUtils.getPathForFile`
- **`safeStorage` 会反复弹钥匙串**：每次 `readSettings` 都解密、每次写都重新加密，所以进程内缓存明文与密文
- **`setPointerCapture` 会吃掉子元素的 click**：场景拖拽与按钮点击要在 `pointerup` 里做命中测试区分

---

## 路线图

```
1. Windows 支持（先能跑原版世界，再补模组与加载器）
2. 代码签名 + 公证
3. 崩溃归因做成可复用的弹窗
4. 模块市场与模块更新（现在靠本地文件夹拖入）
```

---

## 许可

本项目以 **PolyForm Noncommercial License 1.0.0** 授权：可以自由阅读、修改、自己使用，
学校、慈善机构和政府机构也可以使用。

**不授予商业许可，今后也不会授予。** 销售、付费分发、集成进收费产品、作为收费服务的
一部分、或在营利性业务中使用，一律禁止，且不接受商业授权申请。

worlDrop 是非官方项目，与 Mojang Studios / Microsoft 无关。
第三方组件（Electron、React、adm-zip 等）保留其原有许可，见 `THIRD-PARTY-NOTICES.txt`。
