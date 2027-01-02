# Deng-Yx Workstation（桌面版）

中考五科专项刷题工作台的 **Windows 桌面软件**：数学、语文、英语、物理、化学五科专项练习，四档难度，每题提交后公布完整答案并定位具体错因，做完自动写入本地做题记录。

- 软件版本：**1.1.0**
- 页面版本：**build82 / 迭代 82**
- 运行环境：Windows 10 / 11 64 位
- 技术栈：Electron 45.8.2 + 内置 Node 本地服务（127.0.0.1:5178）
- 软件体积：约 371 MB（含 Electron 运行时）

## 怎么用

### 方式一：安装包（推荐）

1. 打开右侧 **Releases**，下载 `Deng-Yx-Workstation-1.1.0-Setup.exe`（117 MB 左右）
2. 双击它，安装向导会立即开始：可选安装目录（想装 D 盘就在这一步点「浏览」）
3. 装完自动在桌面和开始菜单建好快捷方式，可以直接勾选「运行 Deng-Yx Workstation」
4. 要卸载：设置 → 应用 → Deng-Yx Workstation → 卸载，或用安装目录里的 `Uninstall Deng-Yx Workstation.exe`

安装版默认装到当前用户目录（`%LOCALAPPDATA%\Programs\Deng-Yx Workstation`），不需要管理员权限；做题记录写在安装目录里，覆盖安装时软件会先把记录备份到临时目录、装完再放回去。

### 方式二：绿色版

1. 打开右侧 **Releases**，下载对应版本的 `win64.zip`
2. 解压到任意目录（例如 `D:\中考冲刺工作台`）
3. 双击 `Deng-Yx Workstation.exe` 即可运行
4. 需要桌面图标就把压缩包里的 `快捷方式\Deng-Yx Workstation.lnk` 复制到桌面；若它指向的盘符与你不同，右键 exe →「发送到 → 桌面快捷方式」重建一个即可

软件是绿色版，不写注册表、不需要安装，删掉文件夹即可卸载。

### 更新

「关于」页的**检查更新**会连本仓库 Releases 比对版本：已是最新就提示无需更新；发现更高版本会自动下载安装包（多段并发下载，比单连接快一倍多）、静默覆盖安装原目录，装完自动重启，做题记录先备份再恢复。

下载速度说明：GitHub 的下载节点在部分地区单连接只有 30 KB/s 左右，1.1.0 起把安装包切成 16 段同时下载，本机实测从 0.033 MB/s 提到 0.082 MB/s（约 2.5 倍），118 MB 的包从近一小时缩短到二十多分钟。若仍嫌慢，可在本机开启代理后重试。

「关于」页下有 **检查更新** 按钮：点一下会去本仓库的 Releases 比对版本号。已是最新时提示「已是最新版本，无需更新」；发现更高版本则自动下载安装包、静默覆盖安装当前目录，装完自动重启，做题记录会先备份再恢复。

## 数据在哪

做题记录写在 **exe 同目录**：

- `做题记录.txt`：人类可读的完整存档
- `做题记录_备份.json`：页面同步用的结构化备份

本仓库中的这两份文件是**清零版**（0 条记录 / 0 道题），可以直接覆盖到软件目录使用。软件界面底部会显示「记录文件：已写入 做题记录.txt（N 条记录）」。

## 仓库内容

| 目录 | 说明 |
| --- | --- |
| `桌面软件源码/` | Electron 工程源码：`main.js`（窗口 / 单实例 / 端口复用 / 检查更新）、`server.js`（静态服务与记录 API）、`app-preload.js`（更新桥）、`dialog.html` + `dialog-preload.js`（软件专属对话框）、`package.json`、`图标/` |
| `工作台页面/` | 软件内加载的网页应用（index、五科页面、题库、自动刷题页、样式、动效 `motion.css`、对话框 `zk-dialog.js`、assets） |
| `做题记录（已清零）/` | 0 条记录的 `做题记录.txt` 与 `做题记录_备份.json` |
| `快捷方式/` | 桌面快捷方式 `Deng-Yx Workstation.lnk` |

完整的可运行软件体积 371 MB，超过 GitHub 单文件 100 MB 的限制，因此放在 **Releases** 里，不进 git 历史：安装包 `Setup.exe`（约 117 MB）与绿色版 `win64.zip`（约 157 MB）。

## 自己构建

```bat
cd 桌面软件源码
npm install
:: 绿色版
npx @electron/packager . "Deng-Yx Workstation" --platform=win32 --arch=x64 --out=dist ^
  --overwrite --no-asar --prune=true --icon=图标\app.ico --app-version=1.1.0
:: 安装包
npm run dist:installer
```

安装包用 electron-builder（NSIS）生成，产物在 `dist-installer\Deng-Yx-Workstation-1.1.0-Setup.exe`；构建配置写在 `package.json` 的 `build` 字段里。图标可用 `图标/make-icon.ps1` 重新生成（需 PowerShell 7）。

## 说明

- 每个专项每种难度题量不少于 500 道（语文不少于 300 道），做题时先出 50 道，剩 5 道时自动续题。
- 服务端口固定 5178；若被占用，软件会提示端口被占用并退出。网页版与桌面版不要同时运行，避免记录写进对方目录。
- 本仓库仅作备份与源码留存，做题记录不含任何个人信息。
