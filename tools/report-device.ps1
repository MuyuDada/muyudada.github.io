# =============================================================================
#  Muyu 主页 · 电脑状态上报脚本
# -----------------------------------------------------------------------------
#  把「当前前台应用 + 在线状态」POST 到 Cloudflare Worker。
#
#  用法：
#    powershell -ExecutionPolicy Bypass -File tools\report-device.ps1          # 常驻循环
#    powershell -ExecutionPolicy Bypass -File tools\report-device.ps1 -Once    # 只上报一次
#
#  配置：把下面的 $Endpoint 换成你的 Worker 地址；口令写进 tools\report-token.local
#        （已被 .gitignore 忽略）或设置环境变量 MUYU_REPORT_TOKEN，不要写进本脚本。
#
#  ── 省额度设计（重要）────────────────────────────────────────────────────────
#  Cloudflare KV 免费额度里**写**是瓶颈：每天只有 1000 次，读有 10 万次。
#  固定 30 秒上报 = 2880 次/天，直接爆额度。
#
#  所以这里不按固定间隔上报，而是：
#    1. 本机每 15 秒轮询一次前台窗口（纯本地调用，不产生任何网络请求）；
#    2. 只有当「前台应用身份」发生变化（state / app / process 任一变了）才立刻上报；
#    3. 身份没变时，只发心跳保活：在线 5 分钟一次，离开/锁屏 10 分钟一次。
#
#  实测：桌面挂机时约 288 次/天，正常使用约 400~600 次/天，稳稳低于 1000。
#
#  注意：窗口**标题**单独变化不会触发上报（浏览器翻页时标题一直在变，会疯狂消耗
#  额度），标题会在下一次心跳时顺带刷新。想让它跟着标题走就把 -TitleTriggersUpdate
#  打开，代价是额度消耗显著上升。
#
#  ── 备用通道：同时写一份快照到 GitHub Gist ──────────────────────────────────
#  Cloudflare 那一段并非永远可靠（自定义域名被污染、Worker 故障、KV 额度耗尽）。
#  所以每次成功上报后，本脚本会把同一份记录再 PATCH 到自己的一个 secret gist；
#  页面在主通道读不到新鲜数据时，就退回去读这个快照。
#
#  两条通道互相独立，同时挂掉的概率很低。快照写入是**尽力而为**：失败只打一行
#  黄字，绝不影响主通道，也不会让上报循环退出。
#
#  凭据与 gist id 都不进仓库：
#    · gist id  → tools\gist-id.local
#    · token    → 环境变量 MUYU_GITHUB_TOKEN，或 tools\github-token.local，
#                 或自动从 git 凭据管理器里取（需要 gist scope）
#  用 -NoSnapshot 可以整体关掉这条通道。
# =============================================================================

param(
    [switch]$Once,

    # 本机轮询间隔（秒）。只读本机窗口，不联网，很便宜。
    [int]$PollSeconds = 15,

    # 身份没变时的心跳间隔（秒）：在线时用这个
    [int]$HeartbeatSeconds = 300,

    # 身份没变时的心跳间隔（秒）：离开/锁屏时用这个（人不在，画面本来就不变）
    [int]$IdleHeartbeatSeconds = 600,

    # 打开后，窗口标题变化也会触发上报（费额度）
    [switch]$TitleTriggersUpdate,

    # 兼容旧用法：显式传了就退化成「固定间隔上报」
    [int]$IntervalSeconds = 0,

    # 快照最快写入间隔（秒）。每次上报都写会让 gist 的修订历史涨得很快
    # （gist 保留全部历史），所以加个下限；60 秒与前端轮询节奏对齐，
    # 正常使用下几乎不会成为瓶颈，频繁切应用时也不会一秒一条。
    [int]$SnapshotIntervalSeconds = 60,

    # 关掉 GitHub 备用通道（只走 Cloudflare）
    [switch]$NoSnapshot
)

# --------------------------- 需要配置的地址与口令 ---------------------------
# Worker 的上报地址。
# 不要用 *.workers.dev —— 该域名在部分网络下会被 DNS 污染，解析到不可达的 IP，
# 表现为「关掉代理就上报失败」。这里和博客同域（muyudada.dpdns.org），
# 少一个域名要解析，也不再多一次 TLS 握手。
# 2026-11 起原 muyuhome.cc.cd 那条自定义域名不再使用。
$Endpoint = "https://muyudada.dpdns.org/api/device/report"

# 上报口令：必须与 Worker 的 REPORT_TOKEN 一致。
# 这个仓库是公开的，所以口令不要写死在这里，按下面的顺序查找：
#   1) 环境变量 MUYU_REPORT_TOKEN
#   2) 同目录下的 report-token.local（已在 .gitignore 中忽略）
#   3) 下面的 $Token 兜底（留空即可，仅在本地临时调试时填）
$Token = ""
# ---------------------------------------------------------------------------

$ErrorActionPreference = "Stop"

# --------------------------- TLS 版本 ---------------------------
# PowerShell 5.1 的 .NET Framework 默认只协商 TLS 1.0，而 Cloudflare 与 GitHub
# 早已只用 TLS 1.2+。表现就是「未能为 SSL/TLS 安全通道建立信任关系」这种看起来
# 像证书问题、实际是协议版本对不上的报错。显式打开 1.2（有 1.3 就一并开）。
try {
    [Net.ServicePointManager]::SecurityProtocol =
        [Net.SecurityProtocolType]'Tls12, Tls13'
} catch {
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    } catch {
        # 极老的运行时上连 Tls12 枚举都没有，交给系统默认，不阻断启动
    }
}

# --------------------------- 本地运行日志 ---------------------------
# 计划任务是无窗口运行的，出问题时光看控制台什么都留不下 —— 之前上报连续失败
# 两个小时，事后完全查不到原因。所以这里把启动、上报失败、快照失败都记一份到本地。
$LogDir  = Join-Path $env:LOCALAPPDATA "muyu-device-status"
$LogFile = Join-Path $LogDir "reporter.log"

function Write-ReporterLog {
    param([string]$Message, [string]$Level = "INFO")
    try {
        if (-not (Test-Path -LiteralPath $LogDir)) {
            New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
        }
        # 超过 512KB 轮转一次，避免无限增长
        if ((Test-Path -LiteralPath $LogFile) -and (Get-Item -LiteralPath $LogFile).Length -gt 512KB) {
            Move-Item -LiteralPath $LogFile -Destination "$LogFile.1" -Force
        }
        $line = "{0} [{1}] {2}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Level, $Message
        Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8
    } catch {
        # 日志本身绝不能拖垮上报
    }
}

# 从环境变量或本地文件补齐口令，避免把密钥提交到公开仓库
if ([string]::IsNullOrWhiteSpace($Token)) {
    if (-not [string]::IsNullOrWhiteSpace($env:MUYU_REPORT_TOKEN)) {
        $Token = $env:MUYU_REPORT_TOKEN.Trim()
    } else {
        $tokenFile = Join-Path $PSScriptRoot "report-token.local"
        if (Test-Path $tokenFile) {
            $Token = (Get-Content $tokenFile -Raw -Encoding UTF8).Trim()
        }
    }
}

# 判空：没配好就直接退出，避免空转
if ([string]::IsNullOrWhiteSpace($Endpoint) -or $Endpoint -match "YOUR-SUBDOMAIN" -or [string]::IsNullOrWhiteSpace($Token)) {
    Write-Host "请先配置上报地址与口令：" -ForegroundColor Red
    Write-Host "  1. 把本脚本顶部的 `$Endpoint 换成你的 Worker 地址" -ForegroundColor Red
    Write-Host "  2. 把口令写进 tools\report-token.local（已被 .gitignore 忽略）" -ForegroundColor Red
    Write-Host "     或设置环境变量 MUYU_REPORT_TOKEN" -ForegroundColor Red
    exit 1
}

# --------------------------- 备用通道（GitHub Gist）配置 ---------------------------
# gist id 同样不进仓库：环境变量 MUYU_GIST_ID → tools\gist-id.local
$GistId = ""
if (-not [string]::IsNullOrWhiteSpace($env:MUYU_GIST_ID)) {
    $GistId = $env:MUYU_GIST_ID.Trim()
} else {
    $gistFile = Join-Path $PSScriptRoot "gist-id.local"
    if (Test-Path $gistFile) {
        $GistId = (Get-Content $gistFile -Raw -Encoding UTF8).Trim()
    }
}

# gist 里那个文件的名字，要和前端 fallbackEndpoint 指向的一致
$GistFileName = "device.json"

# GitHub 令牌：环境变量 → tools\github-token.local → git 凭据管理器（需要 gist scope）
$GithubToken = ""
function Resolve-GithubToken {
    if (-not [string]::IsNullOrWhiteSpace($GithubToken)) { return $GithubToken }
    if (-not [string]::IsNullOrWhiteSpace($env:MUYU_GITHUB_TOKEN)) {
        $GithubToken = $env:MUYU_GITHUB_TOKEN.Trim()
        return $GithubToken
    }

    $tokFile = Join-Path $PSScriptRoot "github-token.local"
    if (Test-Path $tokFile) {
        $GithubToken = (Get-Content $tokFile -Raw -Encoding UTF8).Trim()
        return $GithubToken
    }

    # 最后再试着从 git 凭据管理器里捞一次（本机 push 用的那个令牌通常带 gist scope）
    try {
        $stdinFile = Join-Path $env:TEMP "muyu-cred-in.txt"
        [System.IO.File]::WriteAllText($stdinFile, "protocol=https`nhost=github.com`n`n",
            (New-Object System.Text.UTF8Encoding($false)))
        $lines = & cmd /c "git credential fill < `"$stdinFile`" 2>NUL"
        Remove-Item $stdinFile -ErrorAction SilentlyContinue

        $pwd = ($lines | Where-Object { $_ -like "password=*" }) -replace "^password=", ""
        if (-not [string]::IsNullOrWhiteSpace($pwd)) {
            $GithubToken = $pwd.Trim()
        }
    } catch {
        # 取不到就算了，下面会按「未配置」处理
    }

    return $GithubToken
}

# 快照通道是否可用：三样都得齐，缺一个就静默关掉（不影响主通道）
$SnapshotEnabled = (-not $NoSnapshot) -and
    (-not [string]::IsNullOrWhiteSpace($GistId)) -and
    (-not [string]::IsNullOrWhiteSpace((Resolve-GithubToken)))
# ---------------------------------------------------------------------------------

# =============================================================================
#  一、Win32 互操作：取前台窗口 + 空闲时长
# =============================================================================
if (-not ("MuyuWin32" -as [type])) {
    Add-Type -Namespace MuyuWin32 -Name Native -MemberDefinition @"
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
    [StructLayout(LayoutKind.Sequential)]
    public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
"@
}

function Get-ForegroundWindowInfo {
    <#
      返回 @{ ProcessName; Title; IdleSeconds }
      锁屏 / 无前台窗口时 ProcessName 为空。
    #>
    $hwnd = [MuyuWin32.Native]::GetForegroundWindow()

    $procName = ""
    $title = ""

    if ($hwnd -ne [IntPtr]::Zero) {
        $len = [MuyuWin32.Native]::GetWindowTextLength($hwnd)
        if ($len -gt 0) {
            $sb = New-Object System.Text.StringBuilder ($len + 2)
            [void][MuyuWin32.Native]::GetWindowText($hwnd, $sb, $sb.Capacity)
            $title = $sb.ToString()
        }

        # 注意：变量不能叫 $pid，那是 PowerShell 的只读自动变量
        $ownerPid = 0
        [void][MuyuWin32.Native]::GetWindowThreadProcessId($hwnd, [ref]$ownerPid)
        if ($ownerPid -gt 0) {
            try {
                $procName = (Get-Process -Id $ownerPid -ErrorAction Stop).ProcessName
            } catch {
                $procName = ""
            }
        }
    }

    # 空闲时长：最后一次键鼠输入距今多少秒
    $idleSeconds = 0
    try {
        $info = New-Object MuyuWin32.Native+LASTINPUTINFO
        $info.cbSize = [System.Runtime.InteropServices.Marshal]::SizeOf($info)
        if ([MuyuWin32.Native]::GetLastInputInfo([ref]$info)) {
            $idleMs = [Environment]::TickCount - $info.dwTime
            if ($idleMs -gt 0) { $idleSeconds = [int]($idleMs / 1000) }
        }
    } catch {
        $idleSeconds = 0
    }

    return @{
        ProcessName = $procName
        Title       = $title
        IdleSeconds = $idleSeconds
    }
}

# =============================================================================
#  二、应用名映射：进程名 → 中文名 + 吐槽文案
#      （参考 tonks.top 的做法，让状态卡有「人味」）
# =============================================================================
$AppMap = @{
    # ---- 编辑器 / 开发 ----
    "code"              = @{ Name = "VSCode 编辑器"; Quip = "正在写代码，也可能在看 AI 写代码。" }
    "code - insiders"   = @{ Name = "VSCode 预览版"; Quip = "追新版本中，随时可能炸。" }
    "cursor"            = @{ Name = "Cursor"; Quip = "在指挥 AI 写代码。" }
    "devenv"            = @{ Name = "Visual Studio"; Quip = "在开大工程，编译要等一会儿。" }
    "idea64"            = @{ Name = "IntelliJ IDEA"; Quip = "在写 Java，或者在等索引。" }
    "pycharm64"         = @{ Name = "PyCharm"; Quip = "在写 Python。" }
    "webstorm64"        = @{ Name = "WebStorm"; Quip = "在写前端。" }
    "goland64"          = @{ Name = "GoLand"; Quip = "在写 Go。" }
    "rider64"           = @{ Name = "Rider"; Quip = "在写 C#。" }
    "sublime_text"      = @{ Name = "Sublime Text"; Quip = "轻量编辑器，启动就是快。" }
    "notepad++"         = @{ Name = "Notepad++"; Quip = "在改点什么小文件。" }
    "notepad"           = @{ Name = "记事本"; Quip = "在用最朴素的工具。" }
    "windowsterminal"   = @{ Name = "Windows 终端"; Quip = "很有可能在 Vibe coding。" }
    "wt"                = @{ Name = "Windows 终端"; Quip = "很有可能在 Vibe coding。" }
    "powershell"        = @{ Name = "PowerShell"; Quip = "在敲命令。" }
    "pwsh"              = @{ Name = "PowerShell"; Quip = "在敲命令。" }
    "cmd"               = @{ Name = "命令提示符"; Quip = "在敲命令。" }
    "conhost"           = @{ Name = "控制台窗口"; Quip = "在敲命令。" }
    "git-bash"          = @{ Name = "Git Bash"; Quip = "在敲 Git 命令。" }
    "mintty"            = @{ Name = "Git Bash"; Quip = "在敲 Git 命令。" }
    "wsl"               = @{ Name = "WSL"; Quip = "在 Linux 子系统里折腾。" }

    # ---- 浏览器 ----
    "chrome"            = @{ Name = "Chrome"; Quip = "在浏览器里冲浪。" }
    "msedge"            = @{ Name = "Edge"; Quip = "在浏览器里冲浪。" }
    "firefox"           = @{ Name = "Firefox"; Quip = "在浏览器里冲浪。" }
    "brave"             = @{ Name = "Brave"; Quip = "在浏览器里冲浪。" }
    "opera"             = @{ Name = "Opera"; Quip = "在浏览器里冲浪。" }
    "360se"             = @{ Name = "360 浏览器"; Quip = "在浏览器里冲浪。" }
    "360chrome"         = @{ Name = "360 极速浏览器"; Quip = "在浏览器里冲浪。" }

    # ---- 聊天 / 社交 ----
    "wechat"            = @{ Name = "微信"; Quip = "与朋友畅聊中……" }
    "weixin"            = @{ Name = "微信"; Quip = "与朋友畅聊中……" }
    "qq"                = @{ Name = "QQ"; Quip = "在水群。" }
    "tim"               = @{ Name = "TIM"; Quip = "在办公聊天。" }
    "dingtalk"          = @{ Name = "钉钉"; Quip = "在办公。" }
    "wework"            = @{ Name = "企业微信"; Quip = "在办公。" }
    "telegram"          = @{ Name = "Telegram"; Quip = "在刷频道。" }
    "discord"           = @{ Name = "Discord"; Quip = "在语音频道里。" }
    "feishu"            = @{ Name = "飞书"; Quip = "在办公。" }
    "lark"              = @{ Name = "飞书"; Quip = "在办公。" }

    # ---- 媒体 / 娱乐 ----
    "cloudmusic"        = @{ Name = "网易云音乐"; Quip = "在听歌。" }
    "qqmusic"           = @{ Name = "QQ 音乐"; Quip = "在听歌。" }
    "spotify"           = @{ Name = "Spotify"; Quip = "在听歌。" }
    "potplayer"         = @{ Name = "PotPlayer"; Quip = "在看视频。" }
    "potplayermini64"   = @{ Name = "PotPlayer"; Quip = "在看视频。" }
    "vlc"               = @{ Name = "VLC"; Quip = "在看视频。" }
    "mpv"               = @{ Name = "mpv"; Quip = "在看视频。" }
    "bilibili"          = @{ Name = "哔哩哔哩"; Quip = "在 B 站冲浪。" }
    "steam"             = @{ Name = "Steam"; Quip = "在逛商店。" }
    "steamwebhelper"    = @{ Name = "Steam"; Quip = "在逛商店。" }
    "epicgameslauncher" = @{ Name = "Epic 启动器"; Quip = "在领免费游戏。" }
    "genshinimpact"     = @{ Name = "原神"; Quip = "在提瓦特。" }
    "yuanshen"          = @{ Name = "原神"; Quip = "在提瓦特。" }
    "starrail"          = @{ Name = "崩坏：星穹铁道"; Quip = "在银河里。" }
    "dota2"             = @{ Name = "DOTA2"; Quip = "在打 DOTA。" }
    "cs2"               = @{ Name = "CS2"; Quip = "在打枪。" }
    "league of legends" = @{ Name = "英雄联盟"; Quip = "在打排位。" }
    "tslgame"           = @{ Name = "绝地求生"; Quip = "在吃鸡。" }

    # ---- 常玩的网游（键必须全小写！Get-AppDisplay 会用 ToLowerInvariant() 查表）----
    "deltaforceclient-win64-shipping" = @{ Name = "三角洲行动"; Quip = "在三角洲里摸金~~" }
    "delta_force_launcher"            = @{ Name = "三角洲行动"; Quip = "正在启动三角洲行动……" }
    "nzmclient"                       = @{ Name = "逆战：未来"; Quip = "正在刷怪中~~" }
    "nzm_launcher"                    = @{ Name = "逆战：未来"; Quip = "正在启动逆战：未来……" }
    "wegame"                          = @{ Name = "WeGame"; Quip = "在逛游戏商城。" }

    # ---- 办公 / 学习 ----
    "winword"           = @{ Name = "Word"; Quip = "在写文档。" }
    "excel"             = @{ Name = "Excel 表格"; Quip = "正在成为数据分析师！" }
    "powerpnt"          = @{ Name = "PowerPoint"; Quip = "在做 PPT。" }
    "onenote"           = @{ Name = "OneNote"; Quip = "在记笔记。" }
    "wps"               = @{ Name = "WPS"; Quip = "在办公。" }
    "et"                = @{ Name = "WPS 表格"; Quip = "正在成为数据分析师！" }
    "wpp"               = @{ Name = "WPS 演示"; Quip = "在做 PPT。" }
    "acrobat"           = @{ Name = "Acrobat"; Quip = "在看 PDF。" }
    "acrord32"          = @{ Name = "Acrobat Reader"; Quip = "在看 PDF。" }
    "sumatrapdf"        = @{ Name = "SumatraPDF"; Quip = "在看 PDF。" }
    "obsidian"          = @{ Name = "Obsidian"; Quip = "在整理知识库。" }
    "typora"            = @{ Name = "Typora"; Quip = "在写 Markdown。" }
    "zotero"            = @{ Name = "Zotero"; Quip = "在整理文献。" }

    # ---- 设计 / 创作 ----
    "photoshop"         = @{ Name = "Photoshop"; Quip = "在修图。" }
    "illustrator"       = @{ Name = "Illustrator"; Quip = "在画矢量图。" }
    "figma"             = @{ Name = "Figma"; Quip = "在设计界面。" }
    "blender"           = @{ Name = "Blender"; Quip = "在建 3D 模型。" }
    "premiere"          = @{ Name = "Premiere"; Quip = "在剪视频。" }
    "afterfx"           = @{ Name = "After Effects"; Quip = "在做特效。" }
    "obs64"             = @{ Name = "OBS Studio"; Quip = "在录屏或直播。" }
    "snippingtool"      = @{ Name = "截图工具"; Quip = "在截图。" }

    # ---- 系统 / 工具 ----
    "explorer"          = @{ Name = "文件资源管理器"; Quip = "在整理文件。" }
    "taskmgr"           = @{ Name = "任务管理器"; Quip = "在找哪个进程吃内存。" }
    "regedit"           = @{ Name = "注册表编辑器"; Quip = "在动注册表，小心。" }
    "mmc"               = @{ Name = "管理控制台"; Quip = "在配置系统。" }
    "filezilla"         = @{ Name = "FileZilla"; Quip = "正在管理服务器文件，可能是在更新网站。" }
    "winscp"            = @{ Name = "WinSCP"; Quip = "在传文件到服务器。" }
    "putty"             = @{ Name = "PuTTY"; Quip = "在连服务器。" }
    "mobaxterm"         = @{ Name = "MobaXterm"; Quip = "在连服务器。" }
    "xshell"            = @{ Name = "Xshell"; Quip = "在连服务器。" }
    "idman"             = @{ Name = "IDM"; Quip = "在下载东西。" }
    "thunder"           = @{ Name = "迅雷"; Quip = "在下载东西。" }
    "qbittorrent"       = @{ Name = "qBittorrent"; Quip = "在做种。" }
    "motrix"            = @{ Name = "Motrix"; Quip = "在下载东西。" }
    "clash"             = @{ Name = "Clash"; Quip = "在调网络。" }
    "clash-verge"       = @{ Name = "Clash Verge"; Quip = "在调网络。" }
    "v2rayn"            = @{ Name = "v2rayN"; Quip = "在调网络。" }
    "openlist"          = @{ Name = "OpenList"; Quip = "在管理网盘。" }
    "alist"             = @{ Name = "AList"; Quip = "在管理网盘。" }
    "everything"        = @{ Name = "Everything"; Quip = "在找文件。" }
    "7zfm"              = @{ Name = "7-Zip"; Quip = "在解压。" }
    "winrar"            = @{ Name = "WinRAR"; Quip = "在解压。" }
    "bandizip"          = @{ Name = "Bandizip"; Quip = "在解压。" }
}

function Get-AppDisplay {
    param([string]$ProcessName)
    $key = $ProcessName.ToLowerInvariant()
    if ($AppMap.ContainsKey($key)) { return $AppMap[$key] }
    return $null
}

# 兜底：没有映射时，从窗口标题里猜类别
function Get-CategoryFromTitle {
    param([string]$Title)
    if ([string]::IsNullOrWhiteSpace($Title)) { return $null }
    if ($Title -match "QQ音乐|QQ 音乐|网易云|Spotify|酷狗|酷我") { return @{ Name = "音乐播放器"; Quip = "在听歌。" } }
    if ($Title -match "Chrome|Edge|Firefox|浏览器") { return @{ Name = "浏览器"; Quip = "在浏览器里冲浪。" } }
    if ($Title -match "Visual Studio|VSCode|PyCharm|IDEA|编辑器") { return @{ Name = "代码编辑器"; Quip = "在写代码。" } }
    if ($Title -match "Photoshop|Illustrator|Figma") { return @{ Name = "设计工具"; Quip = "在做设计。" } }
    if ($Title -match "Excel|表格|Word|文档") { return @{ Name = "办公软件"; Quip = "在办公。" } }
    return $null
}

# =============================================================================
#  三、组装并上报一条状态
# =============================================================================

# 当前状态对应的心跳间隔（秒）。这个值会随上报一起发给 Worker，
# Worker 据此自动算出离线阈值 —— 所以调心跳**不需要**再去改 Worker。
function Get-HeartbeatForState {
    param([string]$State)
    if ($State -eq "online") { return $HeartbeatSeconds }
    return $IdleHeartbeatSeconds
}

# ---------------------------------------------------------------------------
#  备用通道：把同一份记录 PATCH 到 GitHub Gist
# ---------------------------------------------------------------------------
# 这是「尽力而为」的一步：失败只打黄字，不抛异常，也绝不改变主通道的结果。
# 返回 $true 表示快照确实写出去了。
$script:LastSnapshotAt = [datetime]::MinValue

function Write-Snapshot {
    param([string]$Payload)

    if (-not $SnapshotEnabled) { return $false }

    # GitHub raw 响应带 Cache-Control: max-age=300，而且实测写完之后
    # GitHub 那边要几十秒到一百多秒才对外可见（连写 5 轮实测 1/58/103/54/46 秒）。
    # 写得比这更勤页面也不会更早看到，纯属浪费 API 配额
    # （未认证 60 次/小时，认证 5000 次/小时）。
    $elapsed = ([datetime]::UtcNow - $script:LastSnapshotAt).TotalSeconds
    if ($elapsed -lt $SnapshotIntervalSeconds) { return $false }

    try {
        $body = @{
            description = "Muyu 主页 · 电脑状态快照（备用通道，主页只读）"
            files       = @{
                $GistFileName = @{ content = $Payload }
            }
        } | ConvertTo-Json -Depth 4 -Compress

        [void](Invoke-RestMethod -Uri "https://api.github.com/gists/$GistId" -Method Patch `
            -Headers @{
                "Authorization" = "token $(Resolve-GithubToken)"
                "User-Agent"    = "muyu-device-status"
                "Accept"        = "application/vnd.github+json"
            } `
            -ContentType "application/json; charset=utf-8" `
            -Body ([System.Text.Encoding]::UTF8.GetBytes($body)) `
            -TimeoutSec 15)

        $script:LastSnapshotAt = [datetime]::UtcNow
        return $true
    } catch {
        Write-Host ("[{0}] 快照写入失败（不影响主通道）: {1}" -f (Get-Date -Format "HH:mm:ss"), $_.Exception.Message) -ForegroundColor Yellow
        Write-ReporterLog ("快照写入失败（不影响主通道）: {0}" -f $_.Exception.Message) "WARN"
        return $false
    }
}

function Send-DeviceStatus {
    $fg = Get-ForegroundWindowInfo
    # 状态判定：无前台窗口 → 锁屏；空闲超 5 分钟 → 离开
    if ([string]::IsNullOrWhiteSpace($fg.ProcessName)) {
        $state = "locked"
        $appName = "已锁屏"
        $quip = "电脑锁屏了，人不在跟前。"
    } elseif ($fg.IdleSeconds -gt 300) {
        $state = "away"
        $mapped = Get-AppDisplay -ProcessName $fg.ProcessName
        $appName = if ($mapped) { $mapped.Name } else { $fg.ProcessName }
        $quip = "已经 " + [int]($fg.IdleSeconds / 60) + " 分钟没有操作了。"
    } else {
        $state = "online"
        $mapped = Get-AppDisplay -ProcessName $fg.ProcessName
        if ($mapped) {
            $appName = $mapped.Name
            $quip = $mapped.Quip
        } else {
            $fallback = Get-CategoryFromTitle -Title $fg.Title
            if ($fallback) {
                $appName = $fallback.Name
                $quip = $fallback.Quip
            } else {
                $appName = $fg.ProcessName
                $quip = "在使用一个没登记过的应用。"
            }
        }
    }

    # 标题里去掉应用名后缀，避免和 appName 重复（"xxx - Visual Studio Code"）
    $cleanTitle = $fg.Title
    if ($cleanTitle) {
        $cleanTitle = $cleanTitle -replace "\s*[-–—]\s*(Visual Studio Code|Visual Studio|Google Chrome|Microsoft Edge|Firefox|Notepad\+\+)\s*$", ""
        $cleanTitle = $cleanTitle.Trim()
    }

    $payload = @{
        state       = $state
        app         = $appName
        process     = $fg.ProcessName   # 原始进程名，前端据此选图标
        quip        = $quip             # 吐槽文案，前端直接展示
        title       = $cleanTitle
        idleSeconds = $fg.IdleSeconds
        host        = $env:COMPUTERNAME
        # 当前状态的心跳间隔。Worker 用「心跳 + 容错」算离线阈值，
        # 这样改心跳不用再去动 Worker，两端不会失配。
        heartbeatSeconds = (Get-HeartbeatForState -State $state)
        # 上报时刻（Unix 毫秒）。主通道不依赖它（Worker 自己盖时间戳），
        # 但备用通道读的是静态快照，前端必须靠这个字段判时效。
        reportedAt  = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    } | ConvertTo-Json -Compress

    $primaryOk = $false
    try {
        $response = Invoke-RestMethod -Uri $Endpoint -Method Post `
            -Headers @{ "X-Report-Token" = $Token } `
            -ContentType "application/json; charset=utf-8" `
            -Body ([System.Text.Encoding]::UTF8.GetBytes($payload)) `
            -TimeoutSec 15

        if ($response.success) {
            Write-Host ("[{0}] 已上报: {1} / {2}" -f (Get-Date -Format "HH:mm:ss"), $state, $appName) -ForegroundColor Green
            Write-ReporterLog ("已上报: {0} / {1} ({2})" -f $state, $appName, $fg.ProcessName)
            $primaryOk = $true
        } else {
            Write-Host ("[{0}] 上报被拒绝: {1}" -f (Get-Date -Format "HH:mm:ss"), ($response | ConvertTo-Json -Compress)) -ForegroundColor Yellow
            Write-ReporterLog ("上报被拒绝: {0}" -f ($response | ConvertTo-Json -Compress)) "WARN"
        }
    } catch {
        # 尽量把 Worker 返回的正文也取出来。Cloudflare 的 500 正文里才有真正的原因
        # （例如额度耗尽时的 "reached the free usage limit"），否则本地只能看到一句
        # 笼统的 "The remote server returned an error: (500)"，根本无从排查。
        #
        # 注意：PS 5.1 下正文在 $_.ErrorDetails.Message 里。不要去读
        # $_.Exception.Response.GetResponseStream() —— PowerShell 已经把那条流读走
        # 并缓存进 ErrorDetails 了，再读只会拿到空字符串。
        $detail = $_.Exception.Message
        $bodyText = $_.ErrorDetails.Message
        if (-not [string]::IsNullOrWhiteSpace($bodyText)) {
            $detail = "$detail | $bodyText"
        }

        Write-Host ("[{0}] 上报失败: {1}" -f (Get-Date -Format "HH:mm:ss"), $detail) -ForegroundColor Red
        Write-ReporterLog ("上报失败: {0}" -f $detail) "ERROR"
    }

    # 快照写入**不再取决于主通道是否成功**。
    #
    # 这里曾经是「主通道 success 之后才写 gist」，看起来省事，实际把两条通道的
    # 命运绑在了一起：Cloudflare 那一段一旦连不上（自定义域名解析异常、TLS 握手被
    # 中间盒打断……），gist 也就跟着不再更新，备用通道等于从未存在。2026-11-23
    # 晚上就是这样——主通道连续报 TLS 失败，快照停在最后一次成功的那一秒，
    # 页面上两张牌同时变「离线」。
    #
    # 备用通道的全部意义就是「主通道挂了还有一份」，所以它必须自己走自己的路。
    # 写入频率仍由 SnapshotIntervalSeconds 节流，主通道失败时的每轮重试不会放大请求量。
    $snapshotOk = Write-Snapshot -Payload $payload
    if ($snapshotOk -and -not $primaryOk) {
        Write-ReporterLog "主通道不可用，快照已单独写入 Gist（备用通道仍有效）" "INFO"
    }

    return $primaryOk
}

# =============================================================================
#  四、入口
# =============================================================================
if ($Once) {
    [void](Send-DeviceStatus)
    exit 0
}

# ---- 单实例保护 ----
# 常驻模式同时可能被计划任务和「启动」文件夹拉起（两条独立的自启路径互为备份，
# 计划任务曾经莫名其妙消失过一次）。用命名互斥体保证只有一个实例真正在跑，
# 否则两个进程各报各的，白白翻倍消耗额度。
$script:Mutex = New-Object System.Threading.Mutex($false, "MuyuDeviceStatusReporter")
$script:HasMutex = $false
try {
    $script:HasMutex = $script:Mutex.WaitOne(0, $false)
} catch [System.Threading.AbandonedMutexException] {
    # 上一个实例异常退出留下的互斥体，直接接管
    $script:HasMutex = $true
}

if (-not $script:HasMutex) {
    Write-Host "已有另一个上报实例在运行，本次退出。" -ForegroundColor Yellow
    Write-ReporterLog "检测到已有实例在运行，本次退出。"
    exit 0
}

Write-ReporterLog ("上报脚本启动：轮询 {0}s | 心跳 在线 {1}s / 空闲 {2}s | 备用通道 {3}" -f `
    $PollSeconds, $HeartbeatSeconds, $IdleHeartbeatSeconds, $(if ($SnapshotEnabled) { "启用" } else { "关闭" }))

# 兼容旧的固定间隔用法
if ($IntervalSeconds -gt 0) {
    Write-Host "电脑状态上报已启动（固定间隔模式），间隔 ${IntervalSeconds}s。按 Ctrl+C 停止。" -ForegroundColor Cyan
    while ($true) {
        [void](Send-DeviceStatus)
        Start-Sleep -Seconds $IntervalSeconds
    }
}

# ---- 省额度模式：变化驱动 + 心跳 ----
Write-Host "电脑状态上报已启动（省额度模式）。" -ForegroundColor Cyan
Write-Host "  轮询 ${PollSeconds}s | 身份变化立刻上报 | 心跳 在线 ${HeartbeatSeconds}s / 空闲 ${IdleHeartbeatSeconds}s" -ForegroundColor DarkGray
if ($SnapshotEnabled) {
    Write-Host "  备用通道已启用：快照最快每 ${SnapshotIntervalSeconds}s 写入一次 Gist。" -ForegroundColor DarkGray
} else {
    Write-Host "  备用通道未启用（缺 gist id 或 GitHub 令牌），只走 Cloudflare。" -ForegroundColor DarkGray
}
Write-Host "  按 Ctrl+C 停止。" -ForegroundColor DarkGray

# 身份签名：state + 进程名 + 显示名。任一变化就立刻上报。
$lastSignature = ""
$lastTitle = ""
$lastSentAt = [datetime]::MinValue
# 连续失败次数：主通道挂掉时用来做退避，别每 15 秒撞一次、把日志刷成一片红
$failStreak = 0

while ($true) {
    $fg = Get-ForegroundWindowInfo

    # 与 Send-DeviceStatus 里的判定保持一致，先算出这次的身份
    if ([string]::IsNullOrWhiteSpace($fg.ProcessName)) {
        $state = "locked"
        $appName = "已锁屏"
    } elseif ($fg.IdleSeconds -gt 300) {
        $state = "away"
        $mapped = Get-AppDisplay -ProcessName $fg.ProcessName
        $appName = if ($mapped) { $mapped.Name } else { $fg.ProcessName }
    } else {
        $state = "online"
        $mapped = Get-AppDisplay -ProcessName $fg.ProcessName
        if ($mapped) {
            $appName = $mapped.Name
        } else {
            $fallback = Get-CategoryFromTitle -Title $fg.Title
            $appName = if ($fallback) { $fallback.Name } else { $fg.ProcessName }
        }
    }

    $signature = "$state|$($fg.ProcessName)|$appName"
    $now = Get-Date

    $identityChanged = ($signature -ne $lastSignature)
    $titleChanged = ($TitleTriggersUpdate -and $fg.Title -ne $lastTitle)

    # 心跳间隔按当前状态选：人不在跟前时拉长
    $heartbeat = Get-HeartbeatForState -State $state
    $heartbeatDue = (($now - $lastSentAt).TotalSeconds -ge $heartbeat)

    if ($identityChanged -or $titleChanged -or $heartbeatDue) {
        $reason = if ($identityChanged) { "身份变化" } elseif ($titleChanged) { "标题变化" } else { "心跳" }
        Write-Host ("[{0}] {1} -> 上报" -f $now.ToString("HH:mm:ss"), $reason) -ForegroundColor DarkCyan

        if (Send-DeviceStatus) {
            $lastSignature = $signature
            $lastTitle = $fg.Title
            $lastSentAt = $now
            $failStreak = 0
        } else {
            # 上报失败不更新 lastSignature / lastSentAt，下一轮还会重试 ——
            # 否则网络恢复后要等满一个心跳（5~10 分钟）才重新上报。
            $failStreak++
        }
    }

    # 失败退避：15s → 30s → 45s → 60s 封顶。
    # 主通道曾经连续几十分钟不可用，按 15 秒重试就是每小时 240 条一样的错误日志，
    # 真正的线索全被埋掉了；退避之后同样的时长只留十几条，且恢复后的最坏延迟
    # 也只有 1 分钟，比心跳本身短得多。
    $sleepSeconds = $PollSeconds
    if ($failStreak -gt 0) {
        $sleepSeconds = [Math]::Min(60, $PollSeconds * $failStreak)
    }
    Start-Sleep -Seconds $sleepSeconds
}
