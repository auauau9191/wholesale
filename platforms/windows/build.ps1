$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$domain = if ($env:LOTWISE_HOST) { $env:LOTWISE_HOST } else { "wholesale.nurali-rustamov-projects.workers.dev" }
if ($domain -cnotmatch '^[a-z0-9]+([.-][a-z0-9]+)+$') { throw "Set a DNS hostname" }
Set-Content host.txt $domain -Encoding ascii
dotnet publish Lotwise.csproj -c Release -o ./bin/package
if ($LASTEXITCODE -ne 0) { throw "Publish failed" }
Copy-Item AppxManifest.xml ./bin/package
Add-Type -AssemblyName System.Drawing
$logo = [System.Drawing.Image]::FromFile((Resolve-Path ../../public/icons/icon-512.png).Path)
foreach ($entry in @{StoreLogo=50; Medium=150; Small=44}.GetEnumerator()) {
  $bitmap = [System.Drawing.Bitmap]::new($logo,$entry.Value,$entry.Value)
  $bitmap.Save((Join-Path $PSScriptRoot "bin/package/$($entry.Key).png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $bitmap.Dispose()
}
$logo.Dispose()
$tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" | Sort-Object FullName -Descending | Select-Object -First 1
& $tool.FullName pack /o /d ./bin/package /p ./bin/Lotwise.msix
if ($LASTEXITCODE -ne 0) { throw "Packaging failed" }
