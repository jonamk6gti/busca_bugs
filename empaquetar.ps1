# Empaqueta el proyecto para subirlo al servidor: un .tar.gz sin node_modules, sin el historial (data/) y sin secretos.
# Uso (desde la carpeta del proyecto):   .\empaquetar.ps1
# Genera ..\qa-inspector.tar.gz y muestra el comando scp para subirlo.

$ErrorActionPreference = 'Stop'
$proyecto = $PSScriptRoot
$salida = Join-Path (Split-Path $proyecto -Parent) 'qa-inspector.tar.gz'

Push-Location $proyecto
try {
  if (Test-Path $salida) { Remove-Item $salida -Force }
  # tar.exe viene con Windows 10/11
  tar -czf $salida --exclude=node_modules --exclude=data --exclude=.git --exclude=.env --exclude='*.tar' --exclude='*.tar.gz' .
  if ($LASTEXITCODE -ne 0) { throw "tar falló con código $LASTEXITCODE" }
} finally {
  Pop-Location
}

$mb = [math]::Round((Get-Item $salida).Length / 1MB, 2)
Write-Host "Paquete creado: $salida ($mb MB)" -ForegroundColor Green
Write-Host ""
Write-Host "Contenido:" -ForegroundColor Cyan
tar -tzf $salida | Where-Object { $_ -notmatch '/$' } | ForEach-Object { "  $_" }
Write-Host ""
Write-Host "Siguiente paso (subirlo al servidor):" -ForegroundColor Cyan
Write-Host "  scp `"$salida`" alice@100.84.195.20:~/"
Write-Host "Luego sigue DEPLOY.md, sección 'Instalar en el servidor'."
