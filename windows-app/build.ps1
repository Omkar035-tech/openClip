$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Assert-BuildStep {
    if ($LASTEXITCODE -ne 0) { throw "Build failed with exit code $LASTEXITCODE" }
}
New-Item -Force -ItemType Directory build | Out-Null
Push-Location ../clipper
try {
    .venv/Scripts/python.exe -m pytest tests -q -p no:cacheprovider
    Assert-BuildStep
} finally { Pop-Location }
Push-Location ../frontend
try {
    npm.cmd run build -- --outDir ../windows-app/build/ui
    Assert-BuildStep
} finally { Pop-Location }
if (!(Test-Path build/wix/tools/net472/x64/wix.exe)) {
    Invoke-WebRequest https://api.nuget.org/v3-flatcontainer/wixtoolset.sdk/5.0.2/wixtoolset.sdk.5.0.2.nupkg -OutFile build/wix.zip
    Expand-Archive build/wix.zip build/wix
}
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /target:winexe /platform:x64 /out:build/host.exe /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll Studio.cs
Assert-BuildStep
../clipper/.venv/Scripts/python.exe runtime.py
Assert-BuildStep
../clipper/.venv/Scripts/python.exe package.py
Assert-BuildStep
build/wix/tools/net472/x64/wix.exe build Studio.wxs -arch x64 -o build/openClipStudio.msi -intermediateFolder build/obj
Assert-BuildStep
Get-FileHash build/openClipStudio.exe, build/openClipStudio.msi
