$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$web = Join-Path $root 'web'
$output = Join-Path $root 'dist\windows-x64'

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'Node.js e npm precisam estar instalados para compilar a interface.'
}
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw 'Instale o SDK .NET 10 para publicar a aplicação.'
}

Push-Location $web
try {
    if (-not (Test-Path 'node_modules')) {
        npm ci
        if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar as dependências do frontend.' }
    }

    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar a interface.' }
}
finally {
    Pop-Location
}

if (Test-Path $output) {
    Remove-Item -LiteralPath $output -Recurse -Force
}

dotnet publish (Join-Path $root 'api\Gerenciador.Api.csproj') `
    --configuration Release `
    --runtime win-x64 `
    --self-contained true `
    -p:PublishSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true `
    --output $output

if ($LASTEXITCODE -ne 0) { throw 'Falha ao publicar o executável.' }

Copy-Item `
    (Join-Path $root 'appsettings.Production.example.json') `
    (Join-Path $output 'appsettings.Production.json.example')

Write-Host "Executável criado em: $(Join-Path $output 'Gerenciador.Api.exe')"
