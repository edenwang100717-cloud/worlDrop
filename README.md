# worlDrop

把一个模组 / 光影拖进"世界"卡片，启动器自己搞定版本、加载器、下载、启动。

当前版本：**0.3.0** · 只发布 macOS 版（未签名）

## 现在真的能用的

- **设置**：浅色 / 深色主题、中文 / English，改完立刻生效并写进 `settings.json`
  （文案走 `src/i18n.ts`，共 112 条，引导页也在内）
- **游戏内存可调**：设置里一个滑块，区间是物理内存的 20%–80%（512MB 对齐），
  松手才提交，下次启动生效。内存耗尽导致崩溃时会单独识别（不再误报成"可疑模组"）
- **Java 随时可查**：顶栏有个 `Java 25` 这样的标签，点开就是环境面板——列出所有检测到的
  JVM（真的执行一次 `java -version`，不是只看文件在不在）、路径、以及一键自动安装
- **首次启动引导**：三页讲清楚这个启动器特殊在哪，并检查本机 Java
  （找到哪些版本、够不够用）。没有 Java 或版本太旧时，有一个按钮直接从 Adoptium
  下载 Temurin JRE 21（约 46MB，校验 sha256，解压到启动器自己的目录，不污染系统）。
  完成后写 `settings.json`，之后不再出现
- 世界网格：新建 / 删除世界，每个世界绑定自己的 MC 版本
- **加载器不用选**：世界建出来是"未定"，第一个拖进去的模组决定它是 Fabric 还是 Forge 世界
- 搜索面板自带加载器过滤（全部 / Fabric / Forge / NeoForge），默认跟随目标世界；
  结果行标出每个模组支持哪些加载器，跟当前世界不匹配的标红
- 拖错加载器 / 版本不匹配时拦下来弹窗说明（不会静默塞进去）
- 从 Modrinth 搜索模组和光影（带版本 / 加载器过滤，真实数据）
- **拖拽安装**：把 `.jar` 从 Finder 拖到卡片 → 读包内元数据认出它是什么 → 落到该世界的 `mods/`
- **拖拽安装（搜索面板）**：把搜索结果卡片拖到世界卡片（或点 +）→ 按世界的版本和加载器挑对应 build → 下载 + 校验 sha512 → 自动补 required 依赖
- 光影自动进 `shaderpacks/`（走 Iris 的 loader 标签）
- **移除模组**：鼠标移到卡片右下角的图标条上会弹出这个世界的全部条目，
  按住任意一条拖到屏幕底部的垃圾桶（拖起来才出现）就能删掉
  - 删除是"挪到 `.trash/`"而不是真删，所以能撤销
  - 如果被移除的东西还被别的模组依赖（读 jar 里的 `depends`），会弹窗提示
    "可能启动失败"，并提供「复原」按钮；不提示的话就是一次静默的启动失败
- **资源包会自动启用**：装完直接改 `options.txt` 的 `resourcePacks` 列表（末尾 = 最高优先级），
  游戏启动时真的会加载（日志里能看到 `Reloading ResourceManager: vanilla, file/xxx.zip`）
- **Fabric / Forge / NeoForge 都能启动**：Forge 和 NeoForge 都用官方 installer 的 `--installClient` 装
  （约 50 秒），启动时自动换用它们打过补丁的 client jar（否则会和原版 jar 抢 `net.minecraft.*` 模块）
- **点 ▶ 真的启动**：装原版 → 装加载器 → 挑 Java → 起进程，卡片上实时显示进度
  - 首次装 1.20.1 约 95 秒（58 个库 + 3600 个素材），之后走缓存是秒级
  - 只有一个存档时用 `--quickPlaySingleplayer` 直接进世界
- **光影加载器自动决定**：按光影声明的 `loaders`（iris / optifine / canvas）+ 普遍程度排序，
  选中 Iris 就自动补装 Iris + Sodium（世界还没定加载器时会因此定为 Fabric），
  再写 `config/iris.properties` 预先选中那个光影包
  —— 实测拖入 Complementary 后自动装好 Iris + Sodium，进游戏直接生效
- 世界运行时卡片上显示「运行中」，再点按钮是关闭游戏（SIGTERM 不会误报崩溃）
- **崩溃回退**：每次装东西都记一个变更集；崩了以后读 `crash-reports/` 里的
  `Mod File:` 行认出可疑模组，弹窗一键改名成 `.jar.disabled`（两个加载器都会忽略）
- **依赖自愈**：扫 `mods/` 里每个 jar 的 `fabric.mod.json` / `mods.toml`，把缺的前置补上
  （Modrinth 的作者元数据经常漏写依赖，jar 里写的才是真的）。启动前还会再查一遍，
  补不上就直接告诉你缺什么，而不是让游戏崩在 `FormattedException` 里

实测日志：

```
Loading Minecraft 1.20.1 with Fabric Loader 0.20.1
Loading 64 mods:
  - fabric-api 0.92.12+1.20.1
  ...
```

## 还是占位的

- 新世界第一次启动会停在标题界面，要手动点一次「创建世界」（之后就能直达）
- Forge / NeoForge 加载器
- 每个版本自动下载对应 JDK（现在借用系统已装的 Java，17 → 21 回退）
- 设置页（内存、窗口大小、JVM 参数）
- `.mrpack` 导入 / 导出
- 崩溃诊断与一键回退
- 搜索面板还没有资源包 tab（现在只能靠拖文件加资源包）

## 打包成 macOS dmg

```bash
bash scripts/build-dmg.sh      # → build/worlddrop.dmg（约 125MB）
```

做的是：复制 Electron 骨架 → 改名成 worlddrop.app → 改 Info.plist（名字、包名、图标）
→ 把 `dist/` 和 `electron/` 塞进 `Contents/Resources/app/` → ad-hoc 签名 → `hdiutil` 打包。
dmg 里带一个指向 `/Applications` 的快捷方式，拖过去就能装。

注意：**没有苹果开发者证书，所以是 ad-hoc 签名，也没有公证**。别人第一次打开要右键 →「打开」，
或者 `xattr -dr com.apple.quarantine /Applications/worlddrop.app`。要正式分发得买 $99/年的
Apple Developer 账号做签名和公证。

## 自己做一个版本

代码使用 **PolyForm Noncommercial 1.0.0**：个人使用、学习、研究、非营利都可以；**不能用于商业目的**。
想商用请联系作者。改完自己打包发布是允许的，前提同样是非商业。

```bash
git clone https://github.com/edenwang100717-cloud/worlDrop.git
cd worlDrop
pnpm install
bash scripts/build-dmg.sh        # → build/worlDrop.dmg
```

改完之后：

- 想自己留着用：直接装，不用告诉任何人
- 想公开分享：提一个 [社区构建](../../issues/new?template=community-build.yml) Issue，填名称、说明、源码和下载地址，
  通过后会出现在下载页的「社区构建」列表里（含你的署名和源码链接）

两点提醒：

- **别用别人打包的来路不明的版本**。启动器要处理微软令牌，改过的二进制可以把它发出去。
- **要正式分发就自己签名**。`build-dmg.sh` 用的是 ad-hoc 签名，别人打开会提示「已损坏」，需要自己的 Apple 开发者证书 + 公证。

## 跑起来

```bash
pnpm install
pnpm start          # 构建 + 打开窗口
```

> 如果 `node_modules/electron/dist` 不存在（pnpm 默认不跑 postinstall），
> `pnpm start` 会先执行 `scripts/ensure-electron.mjs`，从 `.cache/electron.zip` 解压恢复。

### 在 DSH 里调试时注意

DSH 自己就是 Electron 应用，环境里带着 `ELECTRON_RUN_AS_NODE=1`，
直接跑 Electron 会退化成纯 Node 并报 `Cannot read properties of undefined (reading 'whenReady')`。
用 `env -u ELECTRON_RUN_AS_NODE` 启动，`scripts/shot.mjs` 里已经处理了。

## 自测 + 截图

```bash
pnpm shot
```

会启动真实窗口，做一遍端到端检查（读 jar → 装进世界 → 从 Modrinth 拉 Sodium / Fabric API / Iris / 光影），
把结果打印成 ok / FAIL，然后在 `shots/` 下生成截图。

```
  ok   jar 被识别为模组 — Sodium
  ok   从 jar 里抽出了图标
  ok   文件落到了 mods/ 目录 — sodium.jar
  ok   添加 Fabric API — 2 mods in world, 1512ms
  ok   光影进了 shaderpacks/ — ComplementaryReimagined_r5.10.zip
ALL CHECKS PASSED
```

## 结构

```
electron/main.cjs     主进程：worlds 存储、zip 嗅探、Modrinth 客户端、下载
electron/preload.cjs  contextBridge 暴露的最小 API
src/App.tsx           界面 + 拖拽逻辑
src/styles.css        全部样式
src/i18n.ts           中英文案（中文原文当 key）
electron/mc/          版本清单、下载、安装、启动、Java、NBT、JARMeta 等
brand/                worlDrop 品牌资产
brand-skindrop/       skinDrop 品牌资产
build.mjs             esbuild 打包 renderer（不用 vite，见下）
scripts/shot.mjs      Playwright 端到端 + 截图
spike/install.mjs     最小原版安装器（1.20.1，58 库 + 3600 素材，94 秒）
spike/launch.mjs      用 @xmcl/core 启动刚装好的原版
mc/                   spike 装出来的共享 assets/libraries
```

数据目录：

```
~/Library/Application Support/worlddrop/
  worlds.json            世界清单（原子写 + .bak 备份）
  worlds/<id>/           每个世界独立的 gameDir：mods/ shaderpacks/ saves/ config/ logs/
  mc/                    所有世界共享：versions/ libraries/ assets/ natives/
```

## 一些踩过的坑

- **Vite 8 用不了**：它依赖的 rolldown 原生模块在这台机器上 code signature 校验失败
  （`different Team IDs`），改用 esbuild 直接打包，产物一样。
- **Electron ESM 主进程**：`import { app } from 'electron'` 拿不到具名导出，退回 CJS。
- **pnpm 不跑 postinstall**：Electron 二进制要手动补，见上面的 `ensure-electron.mjs`。
- **Electron 45 移除了 `File.path`**：拖拽取路径必须走 `webUtils.getPathForFile`（preload 里）。

## 正版登录现状

微软账号登录已经打通：应用内弹窗加载微软登录页，用户输入账号密码即可完成授权，
之后的 Xbox Live / XSTS 两步都正常。

应用 ID 已通过 Mojang 审核，`login_with_xbox` 正常返回令牌，**正版账号可以直接登录并进入正版服务器**。
登录凭据（access / refresh token）用系统钥匙串加密后保存，磁盘上只有密文。

## 下一步

1. 等 Mojang 审核通过（应用 ID 已提交）
2. **皮肤**：拖入 `.skin` / PNG → 粉色蔓延选中世界 → 自动装 CustomSkinLoader 并把皮肤写到
   `CustomSkinLoader/LocalSkin/skins/<玩家名>.png`（技术验证已通过，功能未实现）
2. **skinDrop**：独立的网页版皮肤编辑器，导出 `.skin` 容器给 worlDrop 使用
3. Windows 版（暂缓，先做完 macOS）
4. 代码签名 + 公证，去掉"已损坏"提示
5. 下载页（`site/`）

## 已知限制

- 未签名，首次打开需要在"隐私与安全性"里点"仍要打开"
- 皮肤功能尚未接入（品牌资产已在 `brand-skindrop/`）
- 正版登录需要自备 Microsoft 应用 ID
- 只测过 macOS，Windows 版未经完整验证

## 许可

本项目以 **PolyForm Noncommercial License 1.0.0** 授权：可以自由阅读、修改、自己使用，
学校、慈善机构和政府机构也可以使用。

**不授予商业许可，今后也不会授予。** 销售、付费分发、集成进收费产品、作为收费服务的
一部分、或在营利性业务中使用，一律禁止，且不接受商业授权申请。

worlDrop 是非官方项目，与 Mojang Studios / Microsoft 无关。
第三方组件（Electron、React、adm-zip 等）保留其原有许可，见 `THIRD-PARTY-NOTICES.txt`。

