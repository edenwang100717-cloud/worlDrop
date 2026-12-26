export type Lang = 'zh' | 'en'

let current: Lang = 'zh'
export const getLang = (): Lang => current
export const setLangGlobal = (l: Lang) => { current = l }

/** 中文原文即 key；英文查这张表，查不到就退回中文 */
const en: Record<string, string> = {
  '需要用正版账号打开这个存档': 'This world needs a premium account',
  '这个存档属于另一个正版账号': 'This world belongs to a different premium account',
  '已复制为「{0}」': 'Copied as “{0}”',
  '已加入「{0}」': 'Added to “{0}”',
  '已放入，但可能不会在游戏中生效': 'Placed, but the game may ignore it',
  '离线状态无法打开': 'Cannot open while offline',
  '这个存档创建于正版模式，登录正版账号后即可打开。': 'This world was created in premium mode. Sign in to your premium account to open it',
  '账号不匹配': 'Account mismatch',
  '这个存档属于另一个正版账号。可以用右键菜单把它复制一份给当前账号。': 'This world belongs to another premium account. Right-click it to copy it to the current account',
  '复制为离线世界': 'Copy as offline world',
  '复制为正版世界': 'Copy as premium world',
  '这是离线存档': 'Offline world',
  '该存档创建于离线模式。继续将以离线身份「{0}」启动，不使用当前正版账号。': 'This world was created in offline mode. Continuing launches it as offline identity “{0}” and does not use your premium account',
  '游戏内不会显示正版皮肤，正版账号在该存档中的角色进度也不会出现': 'Your premium skin will not show in game, and the premium account\'s character progress in this world will not appear',
  '该存档属于正版账号。当前未登录该账号，继续将以离线身份「{0}」启动，游戏会创建一名新角色。': 'This world belongs to a premium account that is not signed in. Continuing launches it as offline identity “{0}” and the game creates a new character',
  '该存档属于另一个正版账号。继续将以当前账号「{0}」启动，游戏会创建一名新角色。': 'This world belongs to another premium account. Continuing launches it with the current account “{0}” and the game creates a new character',
  '原角色的物品、坐标与进度保留在存档中，本次不会显示': 'The original character\'s items, position and progress stay in the world; they just will not show this time',
  '继续启动': 'Continue',
  '已退出正版账号': 'Signed out',
  '这张皮肤装到哪儿': 'Where should this skin go?',
  '写到世界里需要该世界装了 CustomSkinLoader；上传到微软会覆盖账号皮肤，所有服务器都生效。': 'Writing into a world needs CustomSkinLoader installed there. Uploading to Microsoft replaces your account skin everywhere.',
  '写入选中的世界': 'Write to selected worlds',
  '上传到微软账号': 'Upload to Microsoft account',
  '已上传到账号 {0}，所有服务器都会用这张皮肤': 'Uploaded to {0}; every server will show this skin',
  '你登录的是正版账号。官方换肤入口在这里：': 'You are signed in with a premium account. The official skin page is here:',
  '打开官网换肤页 ↗': 'Open the official skin page ↗',
  '也可以直接用右边两个按钮：写进本地世界，或者上传到你自己的正版账号。': 'You can also use the two buttons below: write into a local world, or upload to your own premium account.',
  '当前是离线身份，游戏本身不认本地图片。需要装 CustomSkinLoader 才能显示，装好后把皮肤写进世界就行。': 'You are using an offline identity, and the game does not read local images by itself. CustomSkinLoader is required; install it, then write the skin into the world.',
  '自动下载皮肤模组': 'Download skin mod automatically',
  '正在下载皮肤模组…': 'Downloading skin mod…',
  '写入世界': 'Write to worlds',
  '写入中…': 'Writing…',
  '上传中…': 'Uploading…',
  '正版账号请到官网换皮肤': 'Premium account: change your skin on the official site',
  '你登录的是正版账号。皮肤由微软账号管理，启动器不替你改。': 'You are signed in with a premium account. Your skin is managed by your Microsoft account; the launcher does not change it for you.',
  '打开下面的页面，上传图片即可立即生效。': 'Open the page below and upload the image; it applies immediately.',
  '打开官网': 'Open official site',
  '注意': 'Heads up',
  '其中光影已自动禁用 {0} 个': '{0} shader pack(s) were disabled automatically',
  '已自动关闭兼容性有问题的光影：{0}': 'Automatically disabled incompatible shaders: {0}',
  '这个光影包和当前游戏版本不匹配，加载光影或按 K 切换时可能崩溃': 'This shader pack does not match the game version; loading or toggling shaders may crash',
  '光影包和游戏版本不匹配': 'This shader pack does not match the game version',
  '这个光影包用到了当前版本没有的地形 ID，Iris 建管线时会直接崩掉——关光影、进游戏都会触发。': 'The pack references terrain IDs that do not exist in this version, so Iris crashes while building the pipeline — both when loading the world and when toggling shaders.',
  '可以关掉这个光影继续玩，或者换一个支持当前版本的版本。': 'You can disable this shader pack and keep playing, or install a build that supports this version.',
  '关掉这个光影': 'Disable this shader pack',
  '下次启动会自动关闭这个光影，避免再次触发。': 'It will be disabled automatically on the next launch to prevent this.',
  '已关闭这个世界的光影': 'Shaders disabled for this world',
  '正版': 'Premium',
  '离线': 'Offline',
  '正在下载…': 'Downloading…',
  '正在打包': 'Packing',
  '正版已登录': 'Premium signed in',
  '登录成功': 'Signed in',
  '的模组': ' mods',
  '这些光影与当前版本不符': 'These shaders do not match this version',
  '用微软账号登录后，可以进入正版服务器，并使用微软服务器上的皮肤。': 'Signing in with a Microsoft account lets you join premium servers and use the skin stored on Mojang\'s servers.',
  '登录信息只保存在本机，启动器不会上传到任何第三方。': 'Your credentials stay on this machine; the launcher never sends them anywhere else.',
  '当前账号：{0}': 'Account: {0}',
  '用这个账号启动的世界会使用微软服务器上的皮肤，其他服务器也能看到': 'Worlds launched with this account use the skin stored on Mojang\'s servers, visible to other servers too',
  '已登录正版：{0}': 'Signed in: {0}',
  '未登录正版，当前使用离线身份': 'Not signed in — using an offline identity',
  '登录正版': 'Sign in',
  'Java 安装完成，可以启动游戏': 'Java installed — the game can now start',
  'Java 版本过低': 'Java version too old',
  'Java 环境': 'Java runtime',
  'Minecraft 需要 Java 运行环境不同游戏版本要求的 Java 版本不同，启动时将自动选择': 'Minecraft requires Java. Different game versions require different versions, and the correct one is selected automatically at launch',
  '{0} 个{1}': '{0} {1}',
  '{0} 依赖此模组缺少该前置将导致游戏在模组加载阶段终止': '{0} depends on it. Without this dependency the game terminates during mod loading',
  '{0} 项': '{0} items',
  '「{0}」当前为 {1} 世界，下列模组要求其他加载器放入后将被游戏忽略，不会报错，也不会生效': '“{0}” is a {1} world; the mods below require a different loader. If added, the game ignores them silently — no error, and they never take effect',
  '下一步': 'Next',
  '这些模组最可能导致了崩溃，禁用后通常可以正常启动':
    'These mods most likely caused the crash; disabling them usually lets the game start',
  '下载': 'downloads',
  '与其他启动器相比，本启动器有三点不同': 'Three things set this launcher apart',
  '世界卡片': 'World card',
  '世界的加载器由首个拖入的模组决定，Fabric、Forge 与 NeoForge 均自动识别': 'The first mod you drop decides the world\'s loader — Fabric, Forge or NeoForge, detected automatically',
  '中文': '中文',
  '也可直接拖至左侧世界卡片': 'or drag it onto a world card',
  '仅查看': 'Only',
  '仍然放入（将被忽略）': 'Add anyway (will be ignored)',
  '仍然移除': 'Remove anyway',
  '例如：暮色农场': 'e.g. Dusk Farm',
  '依赖自动补全': 'Dependencies are resolved',
  '光影': 'shaders',
  '全部': 'All',
  '全部加载器': 'all loaders',
  '关闭游戏': 'Stop game',
  '准备中': 'Preparing',
  '准备中…': 'Preparing…',
  '准备启动': 'Preparing to launch',
  '准备就绪': 'Ready to start',
  '创建': 'Create',
  '删除': 'Delete',
  '删除模块？': 'Delete module?',
  '显示其他模块': 'Show more modules',
  '收起其他模块': 'Show fewer modules',
  '模块「{0}」的文件会被删除，之后可以重新拖入安装。': 'The files for module "{0}" will be deleted. Drag it back in to reinstall.',
  '已删除模块「{0}」': 'Deleted module "{0}"',
  '「{0}」及其中的存档、模组与配置将一并删除，删除后可以从回收站找回': 'This deletes “{0}” along with its saves, mods and configuration. You can restore it from the trash afterwards',
  '删除世界': 'Delete world',
  '前置依赖、Iris、Sodium 与 Fabric API 等组件均会自动安装': 'Required dependencies, Iris, Sodium and Fabric API are installed automatically',
  '加入': 'Add to',
  '加入失败': 'Could not add',
  '加入所选世界': 'Add to the selected world',
  '加载器自动选择': 'The loader is chosen for you',
  '取消': 'Cancel',
  '去购买': 'Buy Minecraft',
  '这个微软账号还没有购买 Minecraft，正版登录无法完成；可以先购买，或继续使用离线模式':
    'This Microsoft account does not own Minecraft, so sign-in cannot complete; buy it first, or keep using offline mode',
  '登录凭据已失效，请重新登录': 'Your sign-in expired, please sign in again',

  '游戏名由微软账号决定，改名需要到 Minecraft 官网':
    'Your in-game name comes from your Microsoft account; rename it on the Minecraft website',

  '由微软账号管理': 'Managed by your Microsoft account',
  '名字由微软账号管理': 'Your name is managed by Microsoft',
  '正版账号的游戏名需要在 Minecraft 官网修改，改完重新登录这里会自动更新':
    'A premium account\'s in-game name is changed on the Minecraft website; sign in again afterwards and it updates here',
  '打开官网': 'Open website',

  '已登录正版账号': 'Signed in with a premium account',
  '离线模式：只能单人游戏': 'Offline: single-player only',

  '移除这个模组？': 'Remove this mod?',
  '「{0}」移除后，如果其它模组依赖它，这个世界可能启动失败或崩溃移除的文件会放进该世界的 .trash 目录，可以找回':
    'After removing "{0}", other mods that depend on it may make this world fail to start or crash. The file is moved to the world\'s .trash folder and can be restored.',
  '移除': 'Remove',

  '请在登录窗口里输入微软账号': 'Enter your Microsoft account in the sign-in window',

  '在浏览器里输入这个代码': 'Enter this code in your browser',
  '打开登录页': 'Open sign-in page',

  '等待浏览器授权': 'Waiting for authorisation in the browser',
  '正在获取设备码': 'Requesting a sign-in code',
  '正在验证 Xbox Live': 'Verifying with Xbox Live',
  '正在登录 Minecraft': 'Signing in to Minecraft',
  '正在读取账号信息': 'Reading your account',
  '正在换取访问令牌': 'Exchanging the authorisation code',

  '了解详情': 'Learn more',

  '已打开浏览器，选好账号即可': 'Browser opened — just pick an account',
  '浏览器没打开？': "Browser didn't open?",
  '在浏览器打开 microsoft.com/link 并输入上面的代码': 'Open microsoft.com/link and type the code above',

  '如果浏览器停在 redirect_uri 错误页，说明 Azure 里还没登记 http://localhost/callback':
    'If the browser shows a redirect_uri error, add http://localhost/callback in Azure',

  '点登录后会在浏览器里打开微软页面，选好账号即可，不用输入代码':
    'Sign-in opens in your browser — just pick an account, no code to type',
  '浏览器没打开？手动输入此代码': "Browser didn't open? Enter this code manually",
  '已在浏览器中打开，请选好账号后回到这里': 'Opened in your browser — come back once you have picked an account',
  '浏览器登录需要先在 Azure 里加一个重定向地址：http://localhost（平台选「移动和桌面应用程序」）加了之后就能直接登录，不用输代码':
    'Browser sign-in needs a redirect URI registered in Azure: http://localhost (platform: Mobile and desktop applications). After that, no code is needed',

  '下次启动生效': 'Applies on next launch',

  '已检查官方启动器和常见的第三方启动器目录；也可以直接把存档文件夹拖进来':
    'Checked the official launcher and common third-party launchers; you can also drag a save folder in',

  '取消全选': 'Clear selection',

  '全选': 'Select all',
  '将删除选中的 {0} 个世界，其中的存档、模组与配置无法撤销':
    'The {0} selected worlds and their saves, mods and configs will be deleted permanently',
  '已迁移 {0} 个世界': 'Migrated {0} worlds',

  '世界数量': 'Worlds',
  '文件大小': 'File size',

  '已导入 {0} 个整合包': 'Imported {0} modpack(s)',
  '下载整合包文件 {0}（{1}/{2}）': 'Downloading {0} ({1}/{2})',
  '整合包导入完成': 'Modpack imported',

  '重命名': 'Rename',
  '重命名世界': 'Rename world',
  '保存': 'Save',
  '已重命名': 'Renamed',
  '名字不能为空': 'Name cannot be empty',
  '这个名字已经被别的世界用了': 'That name is already used by another world',

  '运行': 'Run',
  '升级世界': 'Upgrade world',
  '删除': 'Delete',

  '未适配': 'Not updated',

  '上移': 'Move up',
  '下移': 'Move down',
  '启用': 'Enable',
  '停用': 'Disable',
  '已启用': 'Enabled',
  '已停用': 'Disabled',

  '「{0}」的资源包格式是 {1}，这个版本需要 {2}，可能不会生效':
    'The resource pack \u201c{0}\u201d is format {1}, but this version needs {2}; it may not apply',


  '离线中': 'Offline',

  '未联网': 'Offline',
  '当前未联网': 'You are offline',
  '无法下载「{0}」需要的运行环境，只能使用本机已有的文件是否仍然加入？':
    'The runtime \u201c{0}\u201d needs cannot be downloaded while offline; only local files can be used. Add it anyway?',
  '在下次未联网前不再提示，默认加入': 'Do not ask again until the next offline session; add by default',
  '加入': 'Add',
  '移出': 'Remove',

  '未联网，无法安装': 'You are offline, cannot install',

  '新版本保存过的存档，旧版本游戏通常打不开建议先备份再降级模组与光影同样会换成目标版本对应的构建':
    'Saves written by a newer version usually cannot be opened by an older one. Back it up before downgrading. Mods and shaders will also be switched to builds for the target version',

  '「{0}」是 {1} 世界，这些模组只支持到 {2}没有找到 {1} 对应的替代版本可以把世界降级到 {2}，但降级后的存档可能打不开或损坏':
    '\u201c{0}\u201d is a {1} world, but these mods only go up to {2}. No build for {1} was found. The world can be downgraded to {2}, but the save may fail to open or be damaged',
  '降低世界版本到 {0}': 'Downgrade world to {0}',
  '降级可能损坏存档': 'Downgrading can damage the save',
  '新版本保存过的存档，旧版本游戏通常打不开建议先备份再降级':
    'Saves written by a newer version usually cannot be opened by an older one. Back it up before downgrading',

  '模组版本与这个世界不符': 'This mod needs a different game version',
  '「{0}」是 {1} 世界，这些模组需要 {2}没有找到 {1} 对应的替代版本是否把世界更新到 {2} 来适配？':
    '\u201c{0}\u201d is a {1} world, but these mods require {2}. No build for {1} was found. Update the world to {2} to match them?',
  '移出该模组': 'Remove the mod',
  '强行运行': 'Force it anyway',
  '更新世界版本到 {0}': 'Update world to {0}',

  '已从世界包导入 {0} 个世界': 'Imported {0} world(s) from the pack',

  '打包': 'Pack',
  '开始打包': 'Start packing',
  '取消打包': 'Cancel',
  '打包世界': 'Pack worlds',
  '文件名': 'File name',
  '更改位置': 'Change location',
  '将保存到：{0}': 'Will be saved to: {0}',
  '没有可打包文件': 'Nothing to pack',
  '先勾选至少一个世界': 'Select at least one world first',
  '知道了': 'Got it',
  '打包完成': 'Packing finished',
  '已打包 {0} 个世界，{1}': 'Packed {0} world(s), {1}',
  '在 Finder 中显示': 'Show in Finder',
  '完成': 'Done',
  '已选 {0} 个世界': '{0} world(s) selected',
  '正在打包': 'Packing',
  '正在写入文件': 'Writing file',

  '已导入 {0} 个存档到「{1}」': 'Imported {0} save(s) into \u201c{1}\u201d',
  '把模组或光影拖到世界卡片上；这里只接受存档文件夹':
    'Drag mods or shaders onto a world card; only save folders are accepted here',
  '已从存档创建 {0} 个世界': 'Created {0} world(s) from saves',

  '导入已有世界': 'Import an existing world',

  '长按可导入已有世界': 'Hold to import a world',
  '导入完成': 'Import finished',

  '读取版本清单': 'Reading version manifest',
  '下载游戏本体': 'Downloading the game',
  '下载 {0} 个库': 'Downloading {0} libraries',
  '读取素材索引': 'Reading asset index',
  '下载 {0} 个素材': 'Downloading {0} assets',
  '下载 {0} 个加载器组件': 'Downloading {0} loader components',
  '下载 Forge {0} 安装器': 'Downloading the Forge {0} installer',
  '运行 Forge 安装器，需要执行大量 processor，较慢':
    'Running the Forge installer (many processors, this takes a while)',
  '下载 NeoForge {0} 安装器': 'Downloading the NeoForge {0} installer',
  '运行 NeoForge 安装器，需要执行大量 processor，较慢':
    'Running the NeoForge installer (many processors, this takes a while)',
  '查询 Fabric 加载器版本': 'Looking up Fabric loader versions',

  '检查 {0} 游戏本体': 'Checking base game {0}',
  '安装 Fabric 加载器': 'Installing Fabric loader',
  '安装 Forge 加载器': 'Installing Forge loader',
  '安装 NeoForge 加载器': 'Installing NeoForge loader',
  '检查模组依赖': 'Checking mod dependencies',
  '补装了 {0}': 'Installed {0}',
  '准备 Java {0}': 'Preparing Java {0}',
  '启动并进入「{0}」': 'Launching into \u201c{0}\u201d',
  '启动游戏': 'Launching the game',
  '已进入游戏': 'Game started',
  '已关闭游戏': 'Game closed',
  '游戏已退出': 'Game exited',
  '游戏异常退出（{0}）': 'Game crashed (exit code {0})',
  '迁移 {0}（{1}/{2}）': 'Migrating {0} ({1}/{2})',
  '替换文件': 'Swapping files',
  '迁移完成': 'Migration finished',
  '导入 {0}（{1}/{2}）': 'Importing {0} ({1}/{2})',
  '导入完成': 'Import finished',
  '查询最新 Java 版本': 'Looking up the latest Java',
  '下载 Java {0}（约 {1} MB）': 'Downloading Java {0} (~{1} MB)',
  '校验文件完整性': 'Verifying checksum',
  '解压中': 'Extracting',
  'Java {0} 装好了': 'Java {0} installed',

  '复制崩溃信息': 'Copy crash info',
  '已复制 {0} 字，可以直接粘贴给 AI 分析': 'Copied {0} characters \u2014 paste it into any AI to analyze',

  '已替换为适配版本': 'Replaced with a matching build',
  '下列文件与这个世界的版本不匹配，已自动换成对应版本，无需手动处理':
    'These files did not match this world\u2019s version and were exchanged for matching builds automatically',

  '这些光影与当前版本不符': "These shaders don't match this version",
  '支持至': 'Supports up to',
  '「{0}」是 {1} 世界，这些光影没有声明支持它强行放入可能加载失败，建议改装匹配版本':
    '\u201c{0}\u201d is a {1} world and these shaders do not declare support for it. Loading may fail \u2014 installing a matching build is safer',
  '仍然放入': 'Add anyway',

  '改装 {0}': 'Install {0}',
  '「{0}」是 {1} 世界，下列模组要求的是别的游戏版本放入后会被游戏忽略':
    '\u201c{0}\u201d is a {1} world; the mods below target a different game version and will be ignored',
  '已改装 {0} 的 {1}': '{0} replaced with {1}',

  '正版登录': 'Microsoft sign-in',
  '登录后可进入正版服务器并显示皮肤': 'Sign in to join official servers and show your skin',
  '已登录：{0}': 'Signed in as {0}',
  '账号': 'Account',
  '登录': 'Sign in',
  '登录后可进入正版服务器并显示皮肤': 'Sign in to join online servers and show your skin',

  '退出登录': 'Sign out',
  '使用微软账号登录，设备码会显示在这里，浏览器中确认即可':
    'Sign in with a Microsoft account. A device code appears here; confirm it in your browser',
  'Azure 应用 ID': 'Azure application ID',
  '微软要求每个启动器注册自己的应用 ID（免费）没有它无法登录':
    'Microsoft requires every launcher to register its own application ID (free). Sign-in does not work without it',
  '去注册': 'Register',
  '在浏览器中输入此代码': 'Enter this code in your browser',
  '打开 {0}': 'Open {0}',
  '等待授权…': 'Waiting for authorization\u2026',
  '正在获取设备码…': 'Requesting device code\u2026',
  '正版 · {0}': 'Microsoft \u00b7 {0}',

  '游戏内存': 'Game memory',
  '分配给游戏的堆大小，下次启动生效（{0}–{1} GB，物理内存 {2} GB）':
    'Heap size for the game, applied on next launch ({0}\u2013{1} GB; physical memory {2} GB)',
  '提高内存': 'Increase memory',
  '内存已提高到 {0} GB，重新启动即可': 'Memory raised to {0} GB. Restart the game to apply',
  'Java 堆内存耗尽导致退出，与模组无关提高内存分配即可，禁用模组解决不了这个问题':
    'The Java heap was exhausted; this is not a mod issue. Raise the memory allocation \u2014 disabling mods will not help',

  'Java 堆内存耗尽导致退出，与模组无关内存已自动分配，如仍不足，只能减少模组或关闭其他程序':
    'The Java heap was exhausted; this is not a mod issue. Memory is allocated automatically. If that is still not enough, reduce mods or close other apps',
  '知道了': 'Got it',

  '内存不足': 'Out of memory',
  'Java 堆内存耗尽导致退出，与模组无关提高内存分配即可，禁用模组解决不了这个问题':
    'The game exited because the Java heap was exhausted. This is not a mod issue \u2014 raise the memory allocation; disabling mods will not help',
  '提高内存': 'Increase memory',
  '内存已提高到 {0} GB，重新启动即可': 'Memory raised to {0} GB. Restart the game to apply',

  '把已有的世界带进来': 'Bring your existing worlds over',
  '从官方启动器的存档目录导入，地形与进度都会保留':
    'Import from the official launcher\u2019s saves folder. Terrain and progress are preserved',
  '没有找到存档': 'No saves found',
  '扫描位置：{0}': 'Scanned: {0}',
  '未检测到': 'not detected',
  '正在扫描…': 'Scanning\u2026',
  '选择其他文件夹': 'Choose another folder',
  '跳过': 'Skip',
  '导入 {0} 个世界': 'Import {0} worlds',
  '正在导入…': 'Importing\u2026',

  '更改游戏版本': 'Change game version',
  '目标版本': 'Target version',
  '（当前）': ' (current)',
  '存档会被升级，且无法回退': 'Saves are upgraded and cannot be rolled back',
  '所有模组与光影会换成新版本对应的构建；没有对应版本的项目会被列为失败并保留原文件':
    'Every mod and shader is replaced with a build for the new version. Items without one are reported and left as-is',
  '准备迁移': 'Preparing migration',
  '迁移完成': 'Migration finished',
  '开始迁移': 'Start migration',
  '世界「{0}」当前是 {1}': '“{0}” is currently on {1}',
  '已迁移 {0} 个': '{0} migrated',
  '没有对应版本 {0} 个': '{0} without a matching build',
  '本地文件无法迁移 {0} 个': '{0} local files skipped',

  '已自动安装 Fabric API': 'Fabric API installed automatically',
  '终止': 'Stop',
  '已终止': 'Cancelled',

  '该名称已被使用': 'That name is already taken',
  '已存在名为': 'A world named',

  '版本列表获取失败，当前显示的是内置列表（可能缺少较新版本）':
    'Could not fetch the version list; showing a built-in list that may miss newer versions. ',
  '重试': 'Retry',

  '玩家名': 'Player name',
  '离线 · {0}': 'Offline · {0}',
  '离线模式下的角色名，3-16 位字母、数字或下划线修改后，已有存档中的角色数据不会跟随':
    'Character name used in offline mode (3–16 letters, digits or underscores). Changing it does not carry over existing player data',
  '需为 3-16 位字母、数字或下划线': 'Must be 3–16 letters, digits or underscores',

  '可能导致启动失败': 'The game may fail to start',
  '可重新查看拖拽操作的说明': 'Review the drag-and-drop basics',
  '名称': 'Name',
  '启动': 'Launch',
  '启动器会实际执行一次 java -version 以确认其可运行，而非仅检查文件是否存在': 'The launcher runs java -version to confirm the runtime actually works, rather than only checking that the files exist',
  '启动失败': 'Launch failed',
  '启动时将根据游戏版本的要求自动选择': 'At launch the appropriate version is selected automatically',
  '在 Finder 中显示': 'Show in Finder',
  '外观': 'Appearance',
  '安装失败': 'Install failed',
  '安装失败：': 'Install failed: ',
  '完成': 'Done',
  '将 .jar 或 .zip 文件拖至任意世界卡片即可加入': 'Drag a .jar or .zip onto any world card to add it',
  '将模组拖入世界，其余交由启动器处理': 'Drag mods into a world. The rest is handled for you',
  '崩溃原因：{0}': 'Crash cause: {0}',
  '已创建「{0}」': 'Created “{0}”',
  '已删除「{0}」': 'Deleted “{0}”',
  '已加入 {0}{1}{2}': 'Added {0}{1}{2}',
  '已加入「{0}」{1}': 'Added “{0}”{1}',
  '已恢复': 'Restored',
  '已放入，但不会在游戏中生效': 'Added, but it will not take effect in game',
  '已禁用 {0} 个可疑模组，可再次尝试启动': 'Disabled {0} suspect mod(s); try launching again',
  '已移除「{0}」': 'Removed “{0}”',
  '已请求关闭游戏': 'Closing the game',
  '已验证': 'verified',
  '开始使用': 'Get started',
  '当前为': 'currently',
  '当前仅支持 1.16.5 及更早版本，建议安装 Java 21': 'Only 1.16.5 and earlier are supported. Installing Java 21 is recommended',
  '当前仅检索': 'Showing only',
  '当前检索范围：': 'Scope: ',
  '当前环境可运行绝大多数游戏版本1.20.1 要求 Java 17，未安装时使用更高版本替代': 'Most game versions can run. 1.20.1 requires Java 17 and falls back to a newer release if absent',
  '恢复': 'Restore',
  '我的世界': 'My worlds',
  '手动下载': 'Download manually',
  '拖入即完成安装': 'Drag to install',
  '拖入文件': 'Drag this',
  '拖至底部垃圾桶可移除': 'Drag to the trash at the bottom to remove',
  '拖至此处移除': 'Drop here to remove',
  '搜索 Modrinth 模组': 'Search Modrinth mods',
  '搜索中…': 'Searching…',
  '搜索光影': 'Search shaders',
  '搜索模组、光影…': 'Search mods, shaders…',
  '新建世界': 'New world',
  '新建世界后，将模组或光影拖至其卡片即可，整个过程中无需点击任何按钮': 'Create a world, then drag mods or shaders onto its card — no buttons to press at any point',
  '新手引导': 'Onboarding',
  '无 Java': 'No Java',
  '无法识别这些文件（支持 .jar 模组、.zip 光影与资源包）': 'These files could not be recognized (supported: .jar mods, .zip shaders and resource packs)',
  '无需选择模组加载器，其由首个拖入的模组决定': 'No loader needs to be selected; it is decided by the first mod you drop',
  '暂不处理': 'Not now',
  '暂时跳过': 'Skip for now',
  '撤回': 'Undo',
  '撤回：{0}': 'Undo: {0}',
  '没有可撤回的操作': 'Nothing to undo',
  '删除「{0}」': 'deleted “{0}”',
  '重命名为「{0}」': 'renamed to “{0}”',
  '已撤回：{0}': 'Undone: {0}',
  '未定': 'Auto',
  '这个存档没有截图': 'No screenshot for this world',
  '原版': 'Vanilla',
  '未找到结果': 'No results',
  '未检测到 Java': 'No Java detected',
  '未检测到可用的 Java': 'No usable Java was found',
  '未能获取具体原因': 'No specific cause was captured',
  '松开以加入': 'Release to add',
  '松开以移除': 'Release to remove',
  '查看或安装 Java': 'Check or install Java',
  '检查运行环境': 'Check the runtime',
  '检索全部模组': 'Search all mods',
  '模组': 'mods',
  '模组、光影与资源包均可直接拖至世界卡片，无需选择目录，也无需手动解压': 'Mods, shaders and resource packs are dragged straight onto a world card. No folders to pick, nothing to unzip',
  '正版登录功能尚未接入': 'Microsoft sign-in is not available yet',
  '此世界': 'this world',
  '浅色': 'Light',
  '浅色或深色，立刻生效': 'Light or dark, applied instantly',
  '深色': 'Dark',
  '游戏已退出': 'Game closed',
  '游戏异常终止': 'The game terminated unexpectedly',
  '游戏版本': 'Game version',
  '界面语言': 'Interface language',
  '的模组': "' mods",
  '禁用并重试': 'Disable and retry',
  '离线模式': 'Offline mode',
  '离线模式：可进行单人游戏，但无法连接正版服务器，且不显示皮肤正版登录需配置微软应用 ID 后启用': 'Offline mode: single-player works, but official servers and skins are unavailable. Microsoft sign-in requires an Azure app ID',
  '缺少 Java 时无法启动任何世界可由启动器自动下载，并存放于其自身目录': 'Without Java, no world can start. The launcher can download one into its own directory',
  '缺少 Java 时无法启动任何世界点击下方按钮，启动器将下载 Java 21 并存放于自身目录，不影响系统中已安装的版本': 'Without Java, no world can start. Use the button below to download Java 21 into the launcher\'s own directory; existing system installations are left untouched',
  '缺少可用的 Java': 'No usable Java',
  '自动安装 Java 21': 'Install Java 21',
  '设置': 'Settings',
  '语言': 'Language',
  '资源包': 'resource pack',
  '运行中': 'Running',
  '运行环境就绪': 'Runtime ready',
  '这些模组无法加入': 'These mods cannot be added',
  '选择游戏版本，从空世界开始': 'Pick a version and start empty',
  '重新播放': 'Replay',
  '重新检测': 'Check again',
  '需要': 'requires',
  '首次启动将停留在标题界面创建存档后，后续启动可直接进入世界': 'The first launch stops at the title screen. Once a save exists, later launches go straight in',
  '（已确定为 {0} 世界，检索范围已限定为该加载器）': ' (now a {0} world; search is limited to it)',
  '，已跳过 {0} 个文件': ', skipped {0} file(s)',
}

export function t(zh: string): string {
  if (current === 'zh') return zh
  return en[zh] ?? zh
}

/** 带占位符的模板：tf('已加入 {0}', name) */
export function tf(zh: string, ...args: Array<string | number>): string {
  const template = current === 'zh' ? zh : (en[zh] ?? zh)
  return template.replace(/\{(\d+)\}/g, (m, i) => {
    const v = args[Number(i)]
    return v === undefined ? m : String(v)
  })
}

export { en as dictionary }
