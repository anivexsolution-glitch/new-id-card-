param(
  [string]$AndroidSdk = "$env:LOCALAPPDATA/Android/Sdk",
  [string]$BuildToolsVersion = '36.0.0',
  [string]$CompilePlatform = 'android-36.1',
  [string]$OutputDirectory = "$PSScriptRoot/out"
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
function Invoke-Checked { param([string]$Exe,[string[]]$Arguments) & $Exe @Arguments; if($LASTEXITCODE -ne 0){throw "Build tool exited $LASTEXITCODE : $Exe"} }
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Tools = Join-Path $AndroidSdk "build-tools/$BuildToolsVersion"
if (!(Test-Path (Join-Path $AndroidSdk "platforms/$CompilePlatform/android.jar")) -or !(Test-Path (Join-Path $Tools 'apksigner.bat'))) { throw 'Install Android SDK platform 36.1 and Build Tools 36.0.0 before building.' }
$Work = Join-Path $PSScriptRoot ("build-" + [guid]::NewGuid().ToString('N'))
$GeneratedAssetsRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'app/build/generated/teacher-assets'))
$ExpectedRoot = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'
if (!$GeneratedAssetsRoot.StartsWith($ExpectedRoot, [StringComparison]::OrdinalIgnoreCase)) { throw 'Generated asset directory escaped the Android project.' }
if (Test-Path $GeneratedAssetsRoot) { Remove-Item -LiteralPath $GeneratedAssetsRoot -Recurse -Force }
$Assets = Join-Path $GeneratedAssetsRoot 'www'; $Frontend = Join-Path $Work 'frontend'
New-Item -ItemType Directory -Path $Assets,$Frontend,$OutputDirectory -Force | Out-Null
$OriginalFlag = $env:VITE_TEACHER_ANDROID
$OriginalEmulatorFlag = $env:VITE_LOCAL_EMULATOR
$OriginalAndroidHome = $env:ANDROID_HOME
$OriginalAndroidSdkRoot = $env:ANDROID_SDK_ROOT
$OriginalSigningStore = $env:SCHOLARCARD_ANDROID_KEYSTORE
try {
  Push-Location $Repo
  try {
    $env:VITE_TEACHER_ANDROID='1'
    $env:VITE_LOCAL_EMULATOR='0'
    Invoke-Checked 'npm.cmd' @('run','lint')
    # Dedicated build directory: does not replace the normal school web release.
    Invoke-Checked 'npm.cmd' @('run','build','--','--outDir',$Frontend)
  } finally { Pop-Location; $env:VITE_TEACHER_ANDROID=$OriginalFlag; $env:VITE_LOCAL_EMULATOR=$OriginalEmulatorFlag }
  # Include only teacher frontend code and styles. ID Maker sample pictures and
  # other public/demo material are unnecessary in a teacher-only binary.
  Copy-Item -LiteralPath (Join-Path $Frontend 'index.html') -Destination (Join-Path $Assets 'index.html')
  $AssetOut=Join-Path $Assets 'assets'
  New-Item -ItemType Directory -Path $AssetOut -Force | Out-Null
  Get-ChildItem -LiteralPath (Join-Path $Frontend 'assets') -File | Where-Object { $_.Extension -in '.js','.css','.woff','.woff2','.wasm' } | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $AssetOut $_.Name) }
  $html=Join-Path $Assets 'index.html'
  $text=[IO.File]::ReadAllText($html)
  $text=$text -replace '<title>.*?</title>','<title>ScholarCard Teacher</title>'
  $text=$text -replace '<meta name="viewport" content="[^"]*" />','<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />'
  $text=$text -replace '(?m)^\s*<link[^>]*https://fonts\.g(?:oogleapis|static)\.com[^>]*>\s*',''
  [IO.File]::WriteAllText($html,$text,[Text.UTF8Encoding]::new($false))

  # Dedicated project identity, stored outside Git with Windows DPAPI-encrypted password.
  $Signing=Join-Path $env:LOCALAPPDATA 'Anivex/ScholarCardTeacherSigning'
  New-Item -ItemType Directory -Path $Signing -Force | Out-Null
  $Keystore=Join-Path $Signing 'scholarcard-teacher.p12'
  $PasswordFile=Join-Path $Signing 'password.dpapi'
  if ((Test-Path $Keystore) -xor (Test-Path $PasswordFile)) { throw 'Incomplete signing identity. Restore the missing local signing component before building.' }
  if (!(Test-Path $Keystore)) {
    $random=[byte[]]::new(32); [Security.Cryptography.RandomNumberGenerator]::Fill($random)
    $plain=[Convert]::ToBase64String($random)
    $secret=ConvertTo-SecureString $plain -AsPlainText -Force
    $secret | ConvertFrom-SecureString | Set-Content -LiteralPath $PasswordFile
    $env:SCHOLARCARD_ANDROID_SIGN_PASS=$plain
    Invoke-Checked 'keytool.exe' @('-genkeypair','-alias','scholarcardteacher','-keyalg','RSA','-keysize','3072','-validity','36500','-storetype','PKCS12','-keystore',$Keystore,'-storepass:env','SCHOLARCARD_ANDROID_SIGN_PASS','-keypass:env','SCHOLARCARD_ANDROID_SIGN_PASS','-dname','CN=ScholarCard Teacher,O=Anivex Solution,C=IN','-noprompt')
  }
  else {
    $secret=Get-Content -LiteralPath $PasswordFile | ConvertTo-SecureString
    $env:SCHOLARCARD_ANDROID_SIGN_PASS=[Net.NetworkCredential]::new('', $secret).Password
  }
  $env:ANDROID_HOME=$AndroidSdk
  $env:ANDROID_SDK_ROOT=$AndroidSdk
  $env:SCHOLARCARD_ANDROID_KEYSTORE=$Keystore
  Push-Location $PSScriptRoot
  try { Invoke-Checked (Join-Path $PSScriptRoot 'gradlew.bat') @('--no-daemon',':app:assembleRelease') }
  finally { Pop-Location }
  $apk=Join-Path $OutputDirectory 'ScholarCard-Teacher-1.0.15.apk'
  $builtApk=Join-Path $PSScriptRoot 'app/build/outputs/apk/release/app-release.apk'
  if (!(Test-Path $builtApk)) { throw 'Gradle completed without producing the teacher APK.' }
  Copy-Item -LiteralPath $builtApk -Destination $apk -Force
  Invoke-Checked (Join-Path $Tools 'apksigner.bat') @('verify','--verbose','--print-certs',$apk)
  Invoke-Checked (Join-Path $Tools 'zipalign.exe') @('-c','4',$apk)
  Get-FileHash -LiteralPath $apk -Algorithm SHA256
  Write-Host "APK ready: $apk"
} finally {
  Remove-Item Env:SCHOLARCARD_ANDROID_SIGN_PASS -ErrorAction SilentlyContinue
  Remove-Item Env:SCHOLARCARD_ANDROID_KEYSTORE -ErrorAction SilentlyContinue
  if ($null -eq $OriginalAndroidHome) { Remove-Item Env:ANDROID_HOME -ErrorAction SilentlyContinue } else { $env:ANDROID_HOME=$OriginalAndroidHome }
  if ($null -eq $OriginalAndroidSdkRoot) { Remove-Item Env:ANDROID_SDK_ROOT -ErrorAction SilentlyContinue } else { $env:ANDROID_SDK_ROOT=$OriginalAndroidSdkRoot }
  if ($null -eq $OriginalSigningStore) { Remove-Item Env:SCHOLARCARD_ANDROID_KEYSTORE -ErrorAction SilentlyContinue } else { $env:SCHOLARCARD_ANDROID_KEYSTORE=$OriginalSigningStore }
}
