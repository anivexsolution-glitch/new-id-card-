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
$Jar = Join-Path $AndroidSdk "platforms/$CompilePlatform/android.jar"
if (!(Test-Path $Jar) -or !(Test-Path (Join-Path $Tools 'aapt2.exe'))) { throw 'Install Android SDK platform and build tools before building.' }
$Work = Join-Path $PSScriptRoot ("build-" + [guid]::NewGuid().ToString('N'))
$Assets = Join-Path $Work 'assets/www'; $Frontend = Join-Path $Work 'frontend'; $Classes = Join-Path $Work 'classes'; $Dex = Join-Path $Work 'dex'
New-Item -ItemType Directory -Path $Assets,$Classes,$Dex,$OutputDirectory -Force | Out-Null
$OriginalFlag = $env:VITE_TEACHER_ANDROID
$OriginalEmulatorFlag = $env:VITE_LOCAL_EMULATOR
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
  $text=$text -replace '(?m)^\s*<link[^>]*https://fonts\.g(?:oogleapis|static)\.com[^>]*>\s*',''
  [IO.File]::WriteAllText($html,$text,[Text.UTF8Encoding]::new($false))

  $resZip=Join-Path $Work 'res.zip'
  Invoke-Checked (Join-Path $Tools 'aapt2.exe') @('compile','--dir',(Join-Path $PSScriptRoot 'res'),'-o',$resZip)
  $unsigned=Join-Path $Work 'unsigned.apk'
  Invoke-Checked (Join-Path $Tools 'aapt2.exe') @('link','--manifest',(Join-Path $PSScriptRoot 'AndroidManifest.xml'),'-I',$Jar,'--min-sdk-version','26','--target-sdk-version','36','--version-code','1','--version-name','1.0.0','-o',$unsigned,$resZip)
  $source=Join-Path $PSScriptRoot 'src/com/anivex/scholarcard/teacher/MainActivity.java'
  Invoke-Checked 'javac.exe' @('-encoding','UTF-8','-source','8','-target','8','-classpath',$Jar,'-d',$Classes,$source)
  $classFiles=@(Get-ChildItem -LiteralPath $Classes -Filter '*.class' -File -Recurse | ForEach-Object FullName)
  Invoke-Checked (Join-Path $Tools 'd8.bat') (@('--release','--min-api','26','--lib',$Jar,'--output',$Dex)+$classFiles)
  Invoke-Checked 'jar.exe' @('-uf',$unsigned,'-C',$Dex,'classes.dex','-C',$Work,'assets')
  $aligned=Join-Path $Work 'aligned.apk'
  Invoke-Checked (Join-Path $Tools 'zipalign.exe') @('-p','-f','4',$unsigned,$aligned)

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
  $apk=Join-Path $OutputDirectory 'ScholarCard-Teacher-1.0.0.apk'
  Invoke-Checked (Join-Path $Tools 'apksigner.bat') @('sign','--ks',$Keystore,'--ks-key-alias','scholarcardteacher','--ks-pass','env:SCHOLARCARD_ANDROID_SIGN_PASS','--key-pass','env:SCHOLARCARD_ANDROID_SIGN_PASS','--out',$apk,$aligned)
  Invoke-Checked (Join-Path $Tools 'apksigner.bat') @('verify','--verbose','--print-certs',$apk)
  Invoke-Checked (Join-Path $Tools 'zipalign.exe') @('-c','4',$apk)
  Get-FileHash -LiteralPath $apk -Algorithm SHA256
  Write-Host "APK ready: $apk"
} finally {
  Remove-Item Env:SCHOLARCARD_ANDROID_SIGN_PASS -ErrorAction SilentlyContinue
}
