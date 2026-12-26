# 生成软件图标：蓝底圆角 + 白色“工作台（显示器）”图形，输出 PNG 与多尺寸 ICO
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$outDir = $PSScriptRoot
if (-not $outDir) { $outDir = "C:\Users\Administrator\Doubao\chats\2026-12-04\new-chat-1\desktop-app\build" }
New-Item -ItemType Directory -Path $outDir -Force | Out-Null

function New-RoundPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function New-LogoBitmap([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  $s = [single]$size
  $pad = $s * 0.035
  $bgPath = New-RoundPath $pad $pad ($s - $pad * 2) ($s - $pad * 2) ($s * 0.22)
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.PointF(0, 0)),
    (New-Object System.Drawing.PointF($s, $s)),
    [System.Drawing.Color]::FromArgb(255, 92, 132, 232),
    [System.Drawing.Color]::FromArgb(255, 38, 84, 168))
  $g.FillPath($brush, $bgPath)

  # 白色显示器图形（与网页左上角图标同款：屏幕 + 支架 + 底座）
  $lw = [Math]::Max(2.0, $s * 0.052)
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, $lw)
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

  $sx = $s * 0.235; $sy = $s * 0.285; $sw = $s * 0.53; $sh = $s * 0.345
  $screenPath = New-RoundPath $sx $sy $sw $sh ($s * 0.055)
  $g.DrawPath($pen, $screenPath)

  # 支架竖线
  $g.DrawLine($pen, [single]($s * 0.5), [single]($sy + $sh), [single]($s * 0.5), [single]($s * 0.685))
  # 底座
  $g.DrawLine($pen, [single]($s * 0.395), [single]($s * 0.72), [single]($s * 0.605), [single]($s * 0.72))

  # 屏幕里加一道高光，缩小后更有质感
  $glow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(70, 255, 255, 255))
  $g.FillPath($glow, (New-RoundPath ($sx + $s * 0.045) ($sy + $s * 0.045) ($sw - $s * 0.09) ($s * 0.075) ($s * 0.03)))

  $pen.Dispose(); $brush.Dispose(); $bgPath.Dispose(); $glow.Dispose(); $screenPath.Dispose()
  $g.Dispose()
  return $bmp
}

$png512 = New-LogoBitmap 512
$png512.Save((Join-Path $outDir "app.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$png512.Dispose()

$sizes = @(256, 128, 64, 48, 32, 16)
$blobs = @()
foreach ($sz in $sizes) {
  $b = New-LogoBitmap $sz
  $ms = New-Object System.IO.MemoryStream
  $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $blobs += [pscustomobject]@{ Size = $sz; Bytes = $ms.ToArray() }
  $b.Dispose(); $ms.Dispose()
}

# 拼 ICO（PNG 内嵌格式，Vista 及以上支持）
$fs = [System.IO.File]::Create((Join-Path $outDir "app.ico"))
$bw = New-Object System.IO.BinaryWriter($fs)
$count = $blobs.Count
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$count)
$offset = 6 + 16 * $count
foreach ($bl in $blobs) {
  $dim = if ($bl.Size -ge 256) { 0 } else { $bl.Size }
  $bw.Write([byte]$dim); $bw.Write([byte]$dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32)
  $bw.Write([UInt32]$bl.Bytes.Length); $bw.Write([UInt32]$offset)
  $offset += $bl.Bytes.Length
}
foreach ($bl in $blobs) { $bw.Write($bl.Bytes) }
$bw.Flush(); $bw.Close(); $fs.Close()

"生成完成："
Get-ChildItem -LiteralPath $outDir -File | Select-Object Name, Length | Format-Table -AutoSize
