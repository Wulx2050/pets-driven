#Requires -Version 7.2
# Local Windows build. Default output is repo-local release/Windows (git-ignored).
[CmdletBinding()]
param(
    [string]$OutputDir = (Join-Path $PSScriptRoot '..\release\Windows'),
    [switch]$SkipInstall,
    [switch]$StageOnly
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows -or -not [Environment]::Is64BitOperatingSystem) {
    throw 'Use Windows x64 with WebView2, MSVC Rust and the .NET 10 SDK.'
}
function Invoke-BuildStep {
    param([string]$Tool, [string[]]$Arguments)
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Build failed in $Tool ($LASTEXITCODE)." }
}
$original = Get-Location
$destination = [IO.Path]::GetFullPath($OutputDir)
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
try {
    Set-Location -LiteralPath $root
    $targetRoot = if ($env:CARGO_TARGET_DIR) {
        [IO.Path]::GetFullPath($env:CARGO_TARGET_DIR, $root)
    } else { Join-Path $root 'target' }
    $products = Join-Path $targetRoot 'release'
    $helper = Join-Path $products 'native'
    $art = Join-Path $root 'apps\desktop\public\portraits'
    if (-not $StageOnly) {
        if (-not $SkipInstall) {
            Invoke-BuildStep 'pnpm' @('install','--frozen-lockfile','--ignore-scripts')
        }
        Invoke-BuildStep 'node' @('scripts/stage-cli.mjs')
        # Some Windows Vite builds retain old hashed chunks under non-ASCII
        # paths. Only clear generated files in this package's asset directory.
        $assets = Join-Path $root 'apps\desktop\dist\assets'
        if (Test-Path -LiteralPath $assets -PathType Container) {
            $resolved = (Resolve-Path -LiteralPath $assets).Path
            if ($resolved -ne $assets -or ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw 'Unexpected build output path.'
            }
            foreach ($asset in Get-ChildItem -LiteralPath $resolved -File) {
                if ($asset.DirectoryName -eq $assets -and $asset.Name -match '-[\w-]{8}\.(js|css|woff2?|webp)$' -and
                    -not ($asset.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                    Remove-Item -LiteralPath $asset.FullName
                }
            }
        }
        Invoke-BuildStep 'pnpm' @('--filter','pets-driven','build:playground')
        Invoke-BuildStep 'node' @('apps/desktop/scripts/live2d/audit.mjs')
        Invoke-BuildStep 'node' @('apps/desktop/scripts/movement.mjs')
        Invoke-BuildStep 'cargo' @('build','--locked','--release','-p','pets-driven','--features','tauri/custom-protocol')
        Invoke-BuildStep 'dotnet' @('publish','apps/backdrop/HarnessBackdrop.csproj','-r','win-x64','-c','Release',
            '--self-contained','true','-p:PublishSingleFile=true','-p:IncludeNativeLibrariesForSelfExtract=true',
            '-p:EnableCompressionInSingleFile=true','-p:DebugType=None','-o',$helper)
    }
    $main = Join-Path $destination '桌宠共居.exe'
    $native = Join-Path $destination 'native'
    $licenses = Join-Path $destination 'licenses'
    $links = Join-Path $destination '启动'
    $models = Join-Path $destination 'Live2D'
    $images = Join-Path $native 'portraits'
    $devImages = Join-Path $helper 'portraits'
    foreach ($path in @($native,$licenses,$links,$images,$devImages,$models)) {
        [IO.Directory]::CreateDirectory($path) | Out-Null
    }
    $manifest = Get-Content -LiteralPath (Join-Path $art 'manifest.json') -Raw -Encoding utf8 | ConvertFrom-Json
    if ($manifest.source -ne 'ai-moe-persona') { throw 'Unknown art source.' }
    foreach ($role in @('codex','antigravity','deepseek')) {
        $path = Join-Path $art "$role.png"
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -ne $manifest.portraits.$role.renderHash) {
            throw "Artwork failed verification for $role."
        }
        $model = Join-Path $art "live2d\$role"
        $receipt = Get-Content -LiteralPath (Join-Path $model "$role.origin.json") -Raw -Encoding utf8 | ConvertFrom-Json
        if ($receipt.renderHash -ne $manifest.portraits.$role.renderHash -or
            (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $model "$role.moc3")).Hash -ne $receipt.moc) {
            throw "Invalid model receipt for $role."
        }
        Copy-Item -LiteralPath $model -Destination $models -Recurse -Force
        Copy-Item -LiteralPath $path -Destination $images -Force
        Copy-Item -LiteralPath $path -Destination $devImages -Force
    }
    foreach ($binary in @((Join-Path $products 'pets-driven.exe'),(Join-Path $helper 'HarnessBackdrop.exe'))) {
        $signature = Get-Content -LiteralPath $binary -AsByteStream -TotalCount 2
        if ($signature.Length -ne 2 -or $signature[0] -ne 77 -or $signature[1] -ne 90) {
            throw "Invalid Windows build output: $binary"
        }
    }
    Copy-Item -LiteralPath (Join-Path $art 'manifest.json') -Destination $images -Force
    Copy-Item -LiteralPath (Join-Path $products 'pets-driven.exe') -Destination $main -Force
    Copy-Item -LiteralPath (Join-Path $helper 'HarnessBackdrop.exe') -Destination $native -Force
    Copy-Item -LiteralPath 'LICENSE' -Destination (Join-Path $licenses 'Pets-Driven.txt') -Force
    Copy-Item -LiteralPath 'apps\backdrop\LICENSE' -Destination (Join-Path $licenses 'Backdrop.txt') -Force
    Copy-Item -LiteralPath 'apps\desktop\public\purism\LICENSE' -Destination (Join-Path $licenses 'Purism-Core.txt') -Force
    Copy-Item -LiteralPath 'apps\desktop\scripts\live2d\LICENSE' -Destination (Join-Path $licenses 'Model-compiler.txt') -Force
    $packages = if ($env:NUGET_PACKAGES) { $env:NUGET_PACKAGES } else { Join-Path $HOME '.nuget\packages' }
    foreach ($id in @('microsoft.netcore.app.runtime.win-x64','microsoft.windowsdesktop.app.runtime.win-x64')) {
        $latest = Get-ChildItem -LiteralPath (Join-Path $packages $id) -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match '^10\.0\.\d+$' } | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
        if ($latest) {
            foreach ($name in @('LICENSE','LICENSE.TXT','THIRD-PARTY-NOTICES.TXT')) {
                $path = Join-Path $latest.FullName $name
                if (Test-Path -LiteralPath $path) {
                    Copy-Item -LiteralPath $path -Destination (Join-Path $licenses "$id-$name") -Force
                }
            }
        }
    }
    $shell = New-Object -ComObject WScript.Shell
    $apps = [ordered]@{'Codex'='codex';'Antigravity'='antigravity';'DeepSeek Harness'='deepseek'}
    foreach ($entry in $apps.GetEnumerator()) {
        $file = Join-Path $links ($entry.Key+'.lnk')
        $shortcut = $shell.CreateShortcut($file)
        $shortcut.TargetPath = $main
        $shortcut.WorkingDirectory = $destination
        $shortcut.Arguments = '--launch '+$entry.Value
        $shortcut.Description = "启动 $($entry.Key) 和桌宠共居"
        $shortcut.IconLocation = "$main,0"
        $shortcut.Save()
        $verify = $shell.CreateShortcut($file)
        if ($verify.TargetPath -ne $main -or $verify.Arguments -ne $shortcut.Arguments) {
            throw 'Invalid launch shortcut.'
        }
    }
    $notes = @"
桌宠共居 · Windows x64

双击“桌宠共居.exe”进入共居室，也可以直接用“启动”文件夹里的三个快捷方式。移动目录后若快捷方式失效，请从共居室启动客户端。
启动时会识别已打开的窗口。新窗口自动播放开屏，按 Esc 可跳过。观景台上每位伙伴右上角的播放键可随时预览。“三人同屏”不会发出请求或消耗模型额度。
关闭主窗口后程序继续在托盘运行。双击托盘图标可恢复，右键或左下角电源按钮可退出。请将 native 目录留在主程序旁。

给其他 Windows 应用添加装扮
进入「应用装扮」点「添加应用」，选择正在运行的窗口或本机 .exe，给开屏、背景和桌宠分别选择角色，再点「保存装扮」。也可以让三项都用同一位角色。普通应用默认使用小窗开屏。
在「开屏」或「背景」点「自定义」，可分别选用本机的 PNG、JPEG、BMP、GIF、WebP、MP4、M4V 或 WebM。竖图默认完整显示。可选「铺满」裁切边缘，或将同一素材用于两处。预览满意后点「保存装扮」。点「恢复内置」可单独还原一项。
开屏时长可设为 2 到 15 秒。动态背景静音循环，开启专注或关闭动效时仅显示静帧。只保存文件位置，请勿移动原件。文件不可用时会暂用内置画面。视频及 WebP 播放取决于本机解码器，视频建议用 H.264 编码的 MP4。
想直接带着装扮启动，在「应用装扮」选中已保存的应用，点「保存启动快捷方式」并选择文件夹。已有同名快捷方式会保留。双击新入口可一同启动，目标已打开时尝试切回原窗口。角色、浓度或位置改变后无需重建，移除装扮后原入口失效。
共居室在运行时会按程序路径自动识别。第一次添加只接入已有窗口，新开窗口才会播放开屏。启动器和实际运行的程序不同时，请选择运行中的窗口。可从应用装扮切回、启动或移除已添加的应用。
普通应用按独立窗口登记，不读取文档或浏览器标签。开启背景后，只对匹配的窗口执行本地画面合成。纯色区域太少、受保护或独占全屏时可能无法显示背景。窗口较多时优先处理前台，最多同时合成 6 个窗口，约 1660 万像素，最小化会释放资源。
Codex、Antigravity 和 DeepSeek Harness 的风景会铺满对话区。「整窗主题」还会为导航、消息和输入框配色。「仅对话」可保留原生窗口外观。内置主题在分栏时优先把完整人物放进侧栏，没有留白时只保留风景。在「应用装扮」中可手动指定人物位置、浓度和缩放。外部宠物图集可用于桌宠。程序没有修改目标应用的安装文件。
三套内置主题的初始浓度为 78%，最高 90%。「应用装扮 → 背景」里可以选「跟随全局浓度」或「恢复主题浓度」，再点「保存装扮」。旧版中保存过的独立浓度和跟随全局的选择会保留。

窗内小剧场
点「应用装扮」预览区的「小剧场」即可试玩。想在三款客户端的对话区演出，请启用桌宠和背景，退出专注和鼠标穿透，保持目标窗口在前台。右键桌宠选择「窗内小剧场」。同类合并时会使用当前前台窗口，演出角色随对话背景变化。
轻触角色或点击对白上方的回话可以接着听故事。随时可以隐藏对白、接星星、邀请她独舞或请三人同台。舞曲默认静音，点扬声器开启。按 Esc、点右上角关闭或切换窗口即可退出。移动、调整窗口大小或两分钟后，窗内演出也会结束。普通应用不弹出小剧场。
接满五颗星后点「送给桌宠」，星星会飞到邀请你的那只桌宠手里。开启相互嬉戏时，伙伴们也能接力。设置页只在预览区内演示。关闭动态效果后可逐拍查看舞步，星图留在窗口里。

在共居室点击角色即可传星。桌面上，来回轻抚头部或点击身边的小球、星星、鲸尾，试试各自的反应。右键也能传星。两位空闲伙伴放到近处时可以接力，固定位置也能玩。
独处时会走走停停、短跑折返、坐下休息或趴着睡觉。点一下就能叫醒。右键可直接邀请她散步、坐下或小睡。让两三位空闲的伙伴待在同一块屏幕上，留出跑动的空间。她们会跑到对方面前击掌、转身追逐，累了再一起歇脚。也可以右键「追逐打闹」。关闭相互嬉戏后只留独处动作。
在「她们的日常」看合演，或选「基础动作」切到近景并拖动进度条。「桌面回忆」只在本机保留最近 12 段完整桌面片段的时间、角色顺序和动作，回看时重新演出，不会录制桌面。可以停止记录或清空。
点“专注”会暂停自动开屏、走动、搭话和嬉戏，仍能查看状态、手动逗玩和拖放。点击在场伙伴的待处理提示，可筛选等待确认和出错的会话。
中途拖走会结束本次玩闹，松手处成为她的新住处。下次散步和玩闹后她会回来。再次拖动可换位置，右键可选“恢复自由活动”、抛球或一起律动。按 Esc 取消正在进行的拖动。偏好设置可以一次解除全部固定，或开启鼠标穿透，避免挡住工作区。开启穿透后，可从托盘打开共居室关闭它。
同目录多开时每个活跃会话独立记录，默认每类显示一只，标签显示合并数，优先提醒待确认和出错。右键角色或在共居室中点“展开”可快速显示同类，最多六只。偏好设置可以统一或分类型调整上限（1–64 只），超过上限的会话仍可在“会话”页筛选。双击已绑定的伙伴可切回相应窗口，无法切换窗口内的具体标签页。
偏好设置可关闭开屏、应用背景、桌宠或会话监控，调整大小、背景浓度与帧率。背景使用 Windows 本地捕获和透明合成，遇到无法捕获的窗口会跳过。
宠物库读取本机 .petdex/pets 和 .codex/pets，可点击图集额外邀请，或在应用装扮里作为桌宠随窗口出现。三位主角始终使用 ai-moe-persona 的原比例立绘。
Live2D 目录内附三套运行模型，每套从 .model3.json 载入，配有独立纹理、12 组动作和素材来源记录。主程序内置站姿模型；若构建机放入配套全身动作画，还会附带行走、奔跑与坐卧的逐帧全身动作（由程序播放，未写入导出的 Live2D 模型），未放入时使用站姿 Live2D 手势。
角色立绘源自 https://github.com/Wulx2050/ai-moe-persona（ZipZipPipe《大AI和小AI们》，DeepSeek 娘原始角色「溟月」作者：上善无形），社区拟人非官方角色，权利归各原作者所有。仅限个人非商业使用，不得商用；转载或分享时请保留上述原作者署名与来源链接（ai-chan-sheets 设定补全部分按 CC BY-NC-SA 4.0 授权）。程序代码采用 MIT 许可。
"@
    Set-Content -LiteralPath (Join-Path $destination '使用说明.txt') -Value $notes -Encoding utf8BOM
    Write-Output "Ready $main"
} finally {
    Set-Location -LiteralPath $original
}
