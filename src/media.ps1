# Reads what Windows says is playing (the same thing the volume flyout shows) and presses its buttons.
# One JSON line out per change; "toggle", "next" or "prev" lines in. Ends when stdin closes.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, [type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(3000)) { throw 'timed out' }
  $task.Result
}
$asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [type[]]@([Windows.Storage.Streams.IInputStream]))

function Read-Art($thumbnail) {
  if (-not $thumbnail) { return $null }
  try {
    $source = Wait-Op ($thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $stream = $asStream.Invoke($null, @($source))
    $memory = New-Object IO.MemoryStream
    $stream.CopyTo($memory)
    $stream.Dispose()
    if ($memory.Length -eq 0 -or $memory.Length -gt 3MB) { return $null }
    $bytes = $memory.ToArray()
    $kind = if ($bytes[0] -eq 0x89) { 'png' } else { 'jpeg' }
    "data:image/$kind;base64," + [Convert]::ToBase64String($bytes)
  } catch { $null }
}

$manager = Wait-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$reader = New-Object IO.StreamReader ([Console]::OpenStandardInput())
$line = $reader.ReadLineAsync()
$session = $null; $track = ''; $art = $null; $artReads = 0; $sent = ''

while ($true) {
  if ($line.Wait(900)) {
    $command = $line.Result
    if ($null -eq $command) { break }
    try {
      if ($session) {
        if ($command -eq 'toggle') { $null = Wait-Op ($session.TryTogglePlayPauseAsync()) ([bool]) }
        if ($command -eq 'next') { $null = Wait-Op ($session.TrySkipNextAsync()) ([bool]) }
        if ($command -eq 'prev') { $null = Wait-Op ($session.TrySkipPreviousAsync()) ([bool]) }
        Start-Sleep -Milliseconds 120
      }
    } catch {}
    $line = $reader.ReadLineAsync()
  }

  $now = 'null'
  try {
    # LEWAR_MEDIA_APP limits it to one player, so tests never press buttons in a real one
    $session = if ($env:LEWAR_MEDIA_APP) { @($manager.GetSessions()) | Where-Object { $_.SourceAppUserModelId -like $env:LEWAR_MEDIA_APP } | Select-Object -First 1 } else { $manager.GetCurrentSession() }
    if ($session) {
      $props = Wait-Op ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      if ($props.Title) {
        $key = "$($session.SourceAppUserModelId)|$($props.Title)|$($props.Artist)"
        if ($key -ne $track) { $track = $key; $art = $null; $artReads = 0 }
        # players often publish the cover a moment after the title, and some swap it: look a few times
        if ($artReads -lt 4) { $artReads++; $read = Read-Art $props.Thumbnail; if ($read) { $art = $read } }
        $info = $session.GetPlaybackInfo()
        $time = $session.GetTimelineProperties()
        $length = ($time.EndTime - $time.StartTime).TotalSeconds
        $at = ($time.Position - $time.StartTime).TotalSeconds
        $playing = "$($info.PlaybackStatus)" -eq 'Playing'
        # the position is only as fresh as the player's last report
        if ($playing -and $length -gt 0) { $at = [Math]::Min($length, $at + ([DateTimeOffset]::Now - $time.LastUpdatedTime).TotalSeconds) }
        $now = @{
          title = $props.Title; artist = $props.Artist; playing = $playing; art = $art
          canPrev = [bool]$info.Controls.IsPreviousEnabled; canNext = [bool]$info.Controls.IsNextEnabled
          position = [Math]::Max(0, [Math]::Floor($at)); length = [Math]::Floor($length)
        } | ConvertTo-Json -Compress
      }
    }
  } catch { $session = $null }

  if ($now -ne $sent) { [Console]::Out.WriteLine($now); [Console]::Out.Flush(); $sent = $now }
}
