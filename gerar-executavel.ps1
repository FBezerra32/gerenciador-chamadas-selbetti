$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$web = Join-Path $root 'web'
$project = Join-Path $root 'api\Gerenciador.Api.csproj'
$version = [regex]::Match((Get-Content $project -Raw), '<Version>([^<]+)</Version>').Groups[1].Value
if (-not $version) { throw 'Defina <Version> no arquivo Gerenciador.Api.csproj.' }
$releaseDirectory = Join-Path $root "dist\releases\$version"
$output = Join-Path $releaseDirectory 'windows-x64'
$archive = Join-Path $root "dist\GerenciadorSelbetti-$version-win-x64.zip"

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

if (Test-Path $output) { throw "A pasta de saída já existe: $output. Use uma nova versão ou remova manualmente apenas essa saída gerada." }
if (Test-Path $archive) { throw "O pacote já existe: $archive. Incremente a versão antes de gerar outra publicação." }
New-Item -Path $releaseDirectory -ItemType Directory -Force | Out-Null

dotnet publish $project `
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

Compress-Archive -Path (Join-Path $output '*') -DestinationPath $archive -CompressionLevel Optimal

Write-Host "Executável criado em: $(Join-Path $output 'Gerenciador.Api.exe')"
Write-Host "Pacote para atualização: $archive"
