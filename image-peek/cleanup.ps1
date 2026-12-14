# Deletes saved images older than -Days. It only touches what image-peek itself wrote:
# files named "Image - Claude (...)" (or the earlier "Tela - Claude (...)") inside yyyy-MM-dd folders.
# Keep this file ASCII: Windows PowerShell 5.1 reads UTF-8 without BOM as ANSI.
param([Parameter(Mandatory)][string]$Root, [int]$Days = 30)

if ($Days -lt 1 -or -not (Test-Path -LiteralPath $Root)) { exit }
$limit = (Get-Date).Date.AddDays(-$Days)
$ours = '^(Image|Tela) - Claude \(.*\.(png|jpg|gif|webp)$'
$removed = 0

foreach ($folder in Get-ChildItem -LiteralPath $Root -Directory) {
  $day = [datetime]::MinValue
  if (-not [datetime]::TryParseExact($folder.Name, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture, 'None', [ref]$day)) { continue }
  # Never follow a link or junction out of the image folder.
  if ($day -ge $limit -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
  foreach ($file in Get-ChildItem -LiteralPath $folder.FullName -File | Where-Object Name -match $ours) {
    Remove-Item -LiteralPath $file.FullName -Force -Confirm:$false
    $removed++
  }
  if (-not (Get-ChildItem -LiteralPath $folder.FullName -Force)) { Remove-Item -LiteralPath $folder.FullName -Confirm:$false }
}

# Rebuild the list so the thumbnail and the gallery drop what is gone.
if ($removed) {
  $names = @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object Name -match '^\d{4}-\d{2}-\d{2}$' | Sort-Object Name -Descending |
    ForEach-Object { $d = $_.Name; Get-ChildItem -LiteralPath $_.FullName -File | Sort-Object { $_.Name -replace '^.*?\) - ' } -Descending | ForEach-Object { "$d/$($_.Name)" } } |
    Select-Object -First 300)
  $json = ConvertTo-Json -InputObject $names -Compress
  [IO.File]::WriteAllText((Join-Path $Root 'list.js'), "window.IMAGES=$json", (New-Object Text.UTF8Encoding $false))
}
