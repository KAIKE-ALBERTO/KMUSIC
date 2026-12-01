$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$metadata = Join-Path $env:WINDIR 'System32\WinMetadata'
$gac = Join-Path $env:WINDIR 'Microsoft.NET\assembly\GAC_MSIL'
$references = foreach ($assembly in 'System.Runtime', 'System.Runtime.InteropServices.WindowsRuntime') {
    $file = Get-ChildItem (Join-Path $gac $assembly) -Filter "$assembly.dll" -Recurse |
        Select-Object -First 1 -ExpandProperty FullName
    if (-not $file) { throw "The .NET Framework assembly $assembly was not found." }
    "/r:$file"
}

$out = Join-Path $PSScriptRoot 'build\KMusic.MediaControls.exe'
& (Join-Path $framework 'csc.exe') /nologo /target:exe /platform:x64 /optimize+ "/out:$out" `
    @references /r:System.Web.Extensions.dll "/r:$metadata\Windows.Media.winmd" `
    "/r:$metadata\Windows.Foundation.winmd" "/r:$metadata\Windows.Storage.winmd" `
    (Join-Path $PSScriptRoot 'MediaControls.cs')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
