@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================================
echo   PERFIL Universitario - Atualizador da Lista de Musicas
echo ========================================================
echo.

if not exist "songs" (
    mkdir "songs"
    echo Pasta "songs" criada. Coloque seus arquivos .mp3 la e execute novamente.
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$pasta = Join-Path (Get-Location) 'songs';" ^
    "$destino = Join-Path (Get-Location) 'dados\musicas.js';" ^
    "$extensoes = @('.mp3', '.wav', '.ogg', '.m4a');" ^
    "$arquivos = @(Get-ChildItem -LiteralPath $pasta -File | Where-Object { $extensoes -contains $_.Extension.ToLowerInvariant() } | Sort-Object Name | ForEach-Object { $_.Name });" ^
    "$json = if ($arquivos.Count -eq 0) { '[]' } elseif ($arquivos.Count -eq 1) { '[' + ($arquivos[0] | ConvertTo-Json) + ']' } else { ($arquivos | ConvertTo-Json) };" ^
    "$conteudo = \"// Arquivo gerado automaticamente por atualizar_musicas.bat`r`nwindow.PERFIL_MUSICAS = $json;`r`n\";" ^
    "[System.IO.File]::WriteAllText($destino, $conteudo, (New-Object System.Text.UTF8Encoding($false)));" ^
    "Write-Host ('Total de musicas encontradas em songs/: ' + $arquivos.Count) -ForegroundColor Green;" ^
    "foreach ($a in $arquivos) { Write-Host ('  - ' + $a) }"

echo.
echo Arquivo dados\musicas.js atualizado com sucesso!
echo Pode fechar esta janela e abrir o index.html.
echo.
if /i "%~1" NEQ "--no-pause" pause
