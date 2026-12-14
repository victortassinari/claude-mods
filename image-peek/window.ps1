# Floating thumbnail in the screen corner. Follows <Root>\list.js and closes with the X.
# Keep this file ASCII: Windows PowerShell 5.1 reads UTF-8 without BOM as ANSI.
param([Parameter(Mandatory)][string]$Root, [string]$Shot, [double]$Zoom = 1)

$single = New-Object System.Threading.Mutex($false, 'ClaudeImagePeek')
if (-not $Shot -and -not $single.WaitOne(0)) { exit }
Add-Type -AssemblyName PresentationFramework

[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
  Title="What Claude saw" Width="340" Height="260" WindowStyle="None" ResizeMode="NoResize" Topmost="True"
  ShowActivated="False" ShowInTaskbar="False" Background="#FF1C1C1C">
  <Border BorderBrush="#FFD97757" BorderThickness="1">
    <DockPanel>
      <DockPanel Name="Header" DockPanel.Dock="Top" Background="#FF262626" LastChildFill="True">
        <Button Name="Close" DockPanel.Dock="Right" Content="&#x2715;" Width="32" Height="28" Background="Transparent" Foreground="White" BorderThickness="0" ToolTip="Close"/>
        <Button Name="Next" DockPanel.Dock="Right" Content="&#x203A;" Width="28" Background="Transparent" Foreground="White" BorderThickness="0" FontSize="18" ToolTip="Next (newer)"/>
        <Button Name="Prev" DockPanel.Dock="Right" Content="&#x2039;" Width="28" Background="Transparent" Foreground="White" BorderThickness="0" FontSize="18" ToolTip="Previous (older)"/>
        <TextBlock Name="Counter" Foreground="#FFDDDDDD" VerticalAlignment="Center" Margin="10,0,0,0"/>
      </DockPanel>
      <TextBlock Name="Caption" DockPanel.Dock="Bottom" Foreground="#FFAAAAAA" FontSize="11" Margin="8,4" TextTrimming="CharacterEllipsis"/>
      <Border Name="Stage" ClipToBounds="True" Background="#FF111111" Cursor="Hand">
        <Image Name="Thumb" Stretch="Uniform" RenderOptions.BitmapScalingMode="HighQuality"/>
      </Border>
    </DockPanel>
  </Border>
</Window>
'@
$window = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
$thumb = $window.FindName('Thumb'); $caption = $window.FindName('Caption'); $counter = $window.FindName('Counter')
$stage = $window.FindName('Stage')
$state = @{ list = @(); i = 0; seen = ''; from = $null; dragged = $false }
$lens = New-Object System.Windows.Media.MatrixTransform
$thumb.RenderTransform = $lens

function Reset-Zoom { $lens.Matrix = [System.Windows.Media.Matrix]::Identity }
function Set-Zoom($point, [double]$factor) {
  # Zoom around the point (image coordinates), which stays under the mouse.
  $m = $lens.Matrix
  $factor = [Math]::Min($factor, 16 / $m.M11)
  if ($m.M11 * $factor -le 1.01) { Reset-Zoom; return }
  $m.ScaleAtPrepend($factor, $factor, $point.X, $point.Y)
  $lens.Matrix = $m
}

function Show-Current {
  if (-not $state.list.Count) { return }
  Reset-Zoom
  $file = Join-Path $Root $state.list[$state.i]
  $counter.Text = "Claude saw  $($state.list.Count - $state.i)/$($state.list.Count)"
  $caption.Text = Split-Path $file -Leaf
  try {
    # OnLoad reads the whole file and releases it, so the image is not locked on disk.
    $img = New-Object System.Windows.Media.Imaging.BitmapImage
    $img.BeginInit(); $img.CacheOption = 'OnLoad'; $img.UriSource = [Uri]$file; $img.EndInit()
    $thumb.Source = $img
  } catch { $thumb.Source = $null }
}
function Update-List {
  try { $text = [IO.File]::ReadAllText((Join-Path $Root 'list.js'), [Text.Encoding]::UTF8) } catch { return }
  if ($text -eq $state.seen) { return }
  try { $items = ConvertFrom-Json ($text -replace '^window\.IMAGES=', '') } catch { return }
  $viewing = if ($state.list.Count) { $state.list[$state.i] }
  $state.seen = $text; $state.list = @($items | ForEach-Object { $_ })
  # While zoomed you are inspecting: the image stays, only the counter changes.
  $at = [Array]::IndexOf($state.list, $viewing)
  if ($lens.Matrix.M11 -gt 1 -and $at -ge 0) {
    $state.i = $at
    $counter.Text = "Claude saw  $($state.list.Count - $at)/$($state.list.Count)"
    return
  }
  $state.i = 0
  Show-Current
}

$window.FindName('Close').Add_Click({ $window.Close() })
$window.FindName('Prev').Add_Click({ if ($state.i -lt $state.list.Count - 1) { $state.i++; Show-Current } })
$window.FindName('Next').Add_Click({ if ($state.i -gt 0) { $state.i--; Show-Current } })
$window.FindName('Header').Add_MouseLeftButtonDown({ $window.DragMove() })
$stage.Add_MouseWheel({
  Set-Zoom $_.GetPosition($thumb) $(if ($_.Delta -gt 0) { 1.25 } else { 0.8 })
})
$stage.Add_MouseLeftButtonDown({ $state.from = $_.GetPosition($stage); $state.dragged = $false; [void]$stage.CaptureMouse() })
$stage.Add_MouseMove({
  if (-not $state.from) { return }
  $p = $_.GetPosition($stage); $dx = $p.X - $state.from.X; $dy = $p.Y - $state.from.Y
  if (-not $state.dragged -and [Math]::Abs($dx) + [Math]::Abs($dy) -lt 4) { return }
  $state.dragged = $true; $state.from = $p
  if ($lens.Matrix.M11 -gt 1) { $m = $lens.Matrix; $m.Translate($dx, $dy); $lens.Matrix = $m }
})
# A click without dragging opens it full size; right button resets the zoom.
$stage.Add_MouseLeftButtonUp({
  $open = $state.from -and -not $state.dragged
  $state.from = $null; $stage.ReleaseMouseCapture()
  if ($open -and $state.list.Count) { Invoke-Item -LiteralPath (Join-Path $Root $state.list[$state.i]) }
})
$stage.Add_MouseRightButtonUp({ Reset-Zoom })

$area = [System.Windows.SystemParameters]::WorkArea
$window.Left = $area.Right - $window.Width - 12
$window.Top = $area.Bottom - $window.Height - 12
Update-List

if ($Shot) {
  # Self-check: render this window to a PNG and exit.
  $window.Add_ContentRendered({
    if ($Zoom -gt 1) { Set-Zoom (New-Object System.Windows.Point(($thumb.ActualWidth / 3), ($thumb.ActualHeight / 3))) $Zoom; $window.UpdateLayout() }
    $target = New-Object System.Windows.Media.Imaging.RenderTargetBitmap(340, 260, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32)
    $target.Render($window.Content)
    $png = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
    $png.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($target))
    $stream = [IO.File]::Create($Shot); $png.Save($stream); $stream.Close(); $window.Close()
  })
}
$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromSeconds(1)
$timer.Add_Tick({ Update-List })
$timer.Start()
[void]$window.ShowDialog()
