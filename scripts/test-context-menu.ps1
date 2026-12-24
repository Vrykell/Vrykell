$ErrorActionPreference = 'Stop'
Import-Module "$PSHOME/Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1"
Import-Module "$PSHOME/Modules/PKI/PKI.psd1"
Import-Module "$PSHOME/Modules/Appx/Appx.psd1"
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$assets = Join-Path $projectRoot 'src-tauri/windows-context-menu/generated'
$manager = Join-Path $projectRoot 'src-tauri/windows-context-menu/manage.ps1'
$testRoot = Join-Path $projectRoot ('.cache/menu-management-' + [Guid]::NewGuid().ToString('N'))
$null = [IO.Directory]::CreateDirectory($testRoot)
$executable = Join-Path $testRoot 'vrykell.exe'
[IO.File]::WriteAllBytes($executable, [byte[]]@())
$certificate = New-Object Security.Cryptography.X509Certificates.X509Certificate2((Join-Path $assets 'Vrykell.ContextMenu.cer'))
$global:MenuManagementTestState = @{
 registered = $false; exe = $null; bundle = $null; additions = 0; removals = 0; failNext = $false
 runValue = $null; keepAliveRunning = $false; keepAliveStarts = @(); keepAliveStops = 0
}
$global:MenuManagementTestThumbprint = $certificate.Thumbprint

# Replace deployment and registry effects in this test process only; no trust or UAC changes occur.
function Get-AppxPackage { param($Name)
 if ($global:MenuManagementTestState.registered) { [pscustomobject]@{ Publisher = 'CN=Vrykell'; PackageFullName = 'test-package' } }
}
function Remove-AppxPackage { param($Package) $global:MenuManagementTestState.registered = $false; $global:MenuManagementTestState.removals++ }
function Add-AppxPackage { param($Path, $ExternalLocation)
 $global:MenuManagementTestState.additions++
 if ($global:MenuManagementTestState.failNext) { $global:MenuManagementTestState.failNext = $false; throw 'Simulated deployment failure' }
 $global:MenuManagementTestState.registered = $true
}
function Get-ItemProperty { [CmdletBinding()]param($LiteralPath, $Name)
 if ($LiteralPath -eq 'HKCU:/Software/Vrykell/ContextMenu') {
  return [pscustomobject]@{ Executable = $global:MenuManagementTestState.exe; Bundle = $global:MenuManagementTestState.bundle }
 }
 if ($LiteralPath -eq 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Run' -and $Name -eq 'VrykellContextMenuKeepAlive') {
  $result = New-Object psobject
  $result | Add-Member -NotePropertyName $Name -NotePropertyValue $global:MenuManagementTestState.runValue
  return $result
 }
 throw 'Unexpected registry read in management test.'
}
function New-Item { param($Path, [switch]$Force)
 if ($Path -eq 'HKCU:/Software/Vrykell/ContextMenu') { return }
 if ($Path -eq 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Run') { throw 'The existing Run key was re-created in management test.' }
 throw 'Unexpected registry key in management test.'
}
function New-ItemProperty { param($LiteralPath, $Name, $Value, $PropertyType, [switch]$Force)
 if ($LiteralPath -eq 'HKCU:/Software/Vrykell/ContextMenu') {
  if ($Name -eq 'Executable') { $global:MenuManagementTestState.exe = $Value }
  elseif ($Name -eq 'Bundle') { $global:MenuManagementTestState.bundle = $Value }
  else { throw 'Unexpected registry value in management test.' }
 } elseif ($LiteralPath -eq 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Run' -and $Name -eq 'VrykellContextMenuKeepAlive') {
  $global:MenuManagementTestState.runValue = $Value
 } else {
  throw 'Unexpected registry write in management test.'
 }
}
function Remove-ItemProperty { [CmdletBinding()]param($LiteralPath, $Name)
 if ($LiteralPath -eq 'HKCU:/Software/Vrykell/ContextMenu') {
  $global:MenuManagementTestState.exe = $null; $global:MenuManagementTestState.bundle = $null
 } elseif ($LiteralPath -eq 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Run' -and $Name -eq 'VrykellContextMenuKeepAlive') {
  $global:MenuManagementTestState.runValue = $null
 } else {
  throw 'Unexpected registry removal in management test.'
 }
}
function Get-Process { [CmdletBinding()]param([string]$Name)
 if ($Name -eq 'VrykellContextKeepAlive' -and $global:MenuManagementTestState.keepAliveRunning) {
  return [pscustomobject]@{ Id = 4242; ProcessName = 'VrykellContextKeepAlive' }
 }
 return @()
}
function Start-Process { [CmdletBinding()]param([string]$FilePath, $ArgumentList, [string]$WindowStyle, [switch]$PassThru, [switch]$Wait, [switch]$Verb)
 if ($FilePath -like '*VrykellContextKeepAlive.exe' -and "$ArgumentList" -eq '--keepalive') {
  $global:MenuManagementTestState.keepAliveStarts += $FilePath
  $global:MenuManagementTestState.keepAliveRunning = $true
  return
 }
 throw 'Unexpected process launch in management test.'
}
function Stop-Process { [CmdletBinding()]param([Parameter(ValueFromPipeline = $true, ValueFromPipelineByPropertyName = $true)][int]$Id, [switch]$Force)
 process {
  if ($Id -ne 4242 -or !$global:MenuManagementTestState.keepAliveRunning) {
   throw 'Unexpected process stop in management test.'
  }
  $global:MenuManagementTestState.keepAliveRunning = $false
  $global:MenuManagementTestState.keepAliveStops++
 }
}
function Test-Path { [CmdletBinding()]param($LiteralPath, $Path, $PathType)
 $target = if ($LiteralPath) { $LiteralPath } else { $Path }
 if ($target -eq "Cert:/LocalMachine/TrustedPeople/$global:MenuManagementTestThumbprint") { return $true }
 if ($target -eq 'HKCU:/Software/Vrykell/ContextMenu') { return $true }
 if ($target -eq 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Run') { return $true }
 $arguments = @{ LiteralPath = $target }
 if ($PathType) { $arguments.PathType = $PathType }
 return Microsoft.PowerShell.Management\Test-Path @arguments
}
function Assert([bool]$Condition, [string]$Message) { if (!$Condition) { throw $Message } }

$snapshot = $null
$snapshotExisted = $false
try {
 $stream = [IO.File]::OpenRead((Join-Path $assets 'Vrykell.ContextMenu.msix'))
 $hash = [Security.Cryptography.SHA256]::Create()
 try { $digest = [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
 finally { $stream.Dispose(); $hash.Dispose() }
 $snapshot = Join-Path $env:LOCALAPPDATA "com.vrykell.app/context-menu/packages/$digest.msix"
 $snapshotExisted = Test-Path -LiteralPath $snapshot
 # Match the extended-length paths supplied by the installed native application.
 $extendedAssets = '\\?\' + $assets
 $extendedExecutable = '\\?\' + $executable
 $result = (& $manager -Action status -AssetDirectory $extendedAssets -Executable $extendedExecutable) | ConvertFrom-Json
 Assert $result.available 'Extended-length resource paths were not accepted, or the signed package does not declare its identity host.'
 $result = (& $manager -Action enable -AssetDirectory $extendedAssets -Executable $extendedExecutable) | ConvertFrom-Json
 Assert ($result.enabled -and !$result.stale) 'The menu did not report a successful registration.'
 Assert ($global:MenuManagementTestState.exe -eq $executable) 'The stored launch path retained its extended-length prefix.'
 $expectedHelper = Join-Path ([IO.Path]::GetDirectoryName($executable)) 'windows-context-menu\VrykellContextKeepAlive.exe'
 Assert $global:MenuManagementTestState.keepAliveRunning 'Enable did not start the context menu keep-alive helper.'
 Assert ($global:MenuManagementTestState.keepAliveStarts.Count -eq 1 -and $global:MenuManagementTestState.keepAliveStarts[0] -eq $expectedHelper) 'Enable started the keep-alive helper from the wrong path.'
 Assert ($global:MenuManagementTestState.runValue -eq "`"$expectedHelper`" --keepalive") 'Enable did not register the keep-alive helper for sign-in.'
 $beforeBundle = $global:MenuManagementTestState.bundle
 $beforeAdds = $global:MenuManagementTestState.additions
 # A registration that kept an older bundle must ask for the registration again instead of
 # reporting the menu as current.
 $global:MenuManagementTestState.bundle = 'C:\outdated\registration.msix'
 $result = (& $manager -Action status -AssetDirectory $extendedAssets -Executable $extendedExecutable) | ConvertFrom-Json
 Assert ($result.stale -and !$result.enabled) 'A registration that points at an outdated bundle was reported as current.'
 $global:MenuManagementTestState.bundle = $beforeBundle
 $result = (& $manager -Action status -AssetDirectory $extendedAssets -Executable $extendedExecutable) | ConvertFrom-Json
 Assert (!$result.stale -and $result.enabled) 'A current registration was reported as outdated.'
 $global:MenuManagementTestState.failNext = $true
 $failed = $false
 $startsBeforeFailure = $global:MenuManagementTestState.keepAliveStarts.Count
 try { & $manager -Action enable -AssetDirectory $assets -Executable $executable | Out-Null }
 catch { $failed = $_.Exception.Message -match 'Simulated deployment failure' }
 Assert $failed 'The failed deployment was not reported.'
 Assert $global:MenuManagementTestState.registered 'A failed update removed the original registration.'
 Assert ($global:MenuManagementTestState.bundle -eq $beforeBundle) 'A failed update changed the rollback snapshot.'
 Assert ($global:MenuManagementTestState.additions -eq $beforeAdds + 2) 'The previous package was not restored.'
 Assert ($global:MenuManagementTestState.keepAliveRunning -and $global:MenuManagementTestState.keepAliveStarts.Count -eq $startsBeforeFailure) 'A failed update disturbed the running keep-alive helper.'
 $result = (& $manager -Action disable -AssetDirectory $extendedAssets -Executable $extendedExecutable) | ConvertFrom-Json
 Assert (!$result.enabled -and !$global:MenuManagementTestState.exe -and !$global:MenuManagementTestState.bundle) 'Disable left registration or launch metadata behind.'
 Assert (!$global:MenuManagementTestState.keepAliveRunning) 'Disable left the keep-alive helper running.'
 Assert ($null -eq $global:MenuManagementTestState.runValue) 'Disable left the keep-alive helper registered for sign-in.'
 Assert ($global:MenuManagementTestState.keepAliveStops -ge 1) 'Disable did not stop the keep-alive helper.'

 $tampered = Join-Path $testRoot 'tampered'
 $null = [IO.Directory]::CreateDirectory($tampered)
 foreach ($file in Get-ChildItem -LiteralPath $assets -File) { Copy-Item -LiteralPath $file.FullName -Destination $tampered }
 $dll = Get-ChildItem -LiteralPath $tampered -Filter '*.dll' | Select-Object -First 1
 [IO.File]::AppendAllText($dll.FullName, 'tampered')
 $removals = $global:MenuManagementTestState.removals
 $failed = $false
 try { & $manager -Action enable -AssetDirectory $tampered -Executable $executable | Out-Null }
 catch { $failed = $_.Exception.Message -match 'differs from the signed package' }
 Assert $failed 'A modified external extension was accepted.'
 Assert ($global:MenuManagementTestState.removals -eq $removals) 'Invalid resources changed an existing registration.'

 $tamperedHelper = Join-Path $testRoot 'tampered-helper'
 $null = [IO.Directory]::CreateDirectory($tamperedHelper)
 foreach ($file in Get-ChildItem -LiteralPath $assets -File) { Copy-Item -LiteralPath $file.FullName -Destination $tamperedHelper }
 $helper = Join-Path $tamperedHelper 'VrykellContextKeepAlive.exe'
 [IO.File]::AppendAllText($helper, 'tampered')
 $starts = $global:MenuManagementTestState.keepAliveStarts.Count
 $removals = $global:MenuManagementTestState.removals
 $failed = $false
 try { & $manager -Action enable -AssetDirectory $tamperedHelper -Executable $executable | Out-Null }
 catch { $failed = $_.Exception.Message -match 'keep-alive helper differs from the signed package' }
 Assert $failed 'A modified keep-alive helper was accepted.'
 Assert ($global:MenuManagementTestState.removals -eq $removals -and $global:MenuManagementTestState.keepAliveStarts.Count -eq $starts -and $null -eq $global:MenuManagementTestState.runValue) 'An invalid keep-alive helper changed registration or process state.'
 Write-Output 'Management tests passed: enable, failure rollback, disable, and tampered extension/helper rejection.'
} finally {
 if ($snapshot -and !$snapshotExisted -and (Test-Path -LiteralPath $snapshot)) { Remove-Item -LiteralPath $snapshot }
 $resolved = (Resolve-Path -LiteralPath $testRoot).Path
 $cacheRoot = [IO.Path]::GetFullPath((Join-Path $projectRoot '.cache')).TrimEnd('\') + '\'
 if (!$resolved.StartsWith($cacheRoot, [StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe management test cleanup path.' }
 Remove-Item -LiteralPath $resolved -Recurse -Force
}
