param(
    [string]$Login = 'operador',
    [Parameter(Mandatory)][string]$Arquivo,
    [switch]$GerarSenha
)

$ErrorActionPreference = 'Stop'
$Login = $Login.Trim()
if ($Login.Length -lt 1 -or $Login.Length -gt 80) { throw 'O login precisa ter de 1 a 80 caracteres.' }
if ($GerarSenha) {
    $senha = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
} else {
    $senha = Read-Host 'Senha do portal' -AsSecureString | ConvertFrom-SecureString -AsPlainText
}
if ($senha.Length -lt 12 -or $senha.Length -gt 256) { throw 'A senha precisa ter entre 12 e 256 caracteres.' }
$sal = [Security.Cryptography.RandomNumberGenerator]::GetBytes(16)
$hash = [Security.Cryptography.Rfc2898DeriveBytes]::Pbkdf2($senha, $sal, 600000, [Security.Cryptography.HashAlgorithmName]::SHA256, 32)
$credencial = @{
    login = $Login
    salt = [Convert]::ToBase64String($sal)
    hash = [Convert]::ToBase64String($hash)
} | ConvertTo-Json
[IO.File]::WriteAllText([IO.Path]::GetFullPath($Arquivo), $credencial)
if ($GerarSenha) {
    Set-Clipboard -Value $senha
    Write-Output 'Senha gerada e copiada para a área de transferência.'
}
Write-Output 'Arquivo de credencial inicial criado. Use --bootstrap-admin com esse caminho para cadastrar o primeiro administrador.'
