$ErrorActionPreference = 'Stop'

$proj = 'C:\Users\ThinkPad\.gemini\antigravity\scratch\shatterhand-remastered-byor'
$androidDir = "$proj\android"
$buildDir = "$proj\build"
$distDir = "$proj\dist"

$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$bt = "$sdk\build-tools\35.0.0"
$androidJar = "$sdk\platforms\android-35\android.jar"

$aapt2 = "$bt\aapt2.exe"
$d8 = "$bt\d8.bat"
$zipalign = "$bt\zipalign.exe"
$apksigner = "$bt\apksigner.bat"

if (Test-Path $buildDir) { Remove-Item $buildDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path "$buildDir\res_flat", "$buildDir\gen", "$buildDir\classes", "$buildDir\dex", $distDir | Out-Null

Write-Host "1/6 Compiling Android resources (aapt2 compile)..."
& $aapt2 compile --dir "$androidDir\res" -o "$buildDir\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "2/6 Linking resources (aapt2 link)..."
& $aapt2 link `
  -I $androidJar `
  --manifest "$androidDir\AndroidManifest.xml" `
  --java "$buildDir\gen" `
  -o "$buildDir\app-unsigned-unaligned.apk" `
  "$buildDir\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "3/6 Compiling Java sources (javac)..."
$javaFiles = @(
  "$androidDir\src\com\shatterhand\remastered\MainActivity.java",
  "$buildDir\gen\com\shatterhand\remastered\byor\R.java"
)
& javac --release 11 -classpath $androidJar -d "$buildDir\classes" $javaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "4/6 Converting bytecode to DEX (d8)..."
$classFiles = Get-ChildItem -Path "$buildDir\classes" -Recurse -Filter *.class | Select-Object -ExpandProperty FullName
& $d8 --min-api 24 --lib $androidJar --output "$buildDir\dex" $classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "5/6 Injecting classes.dex and assets/www/* (forward-slash paths) into APK..."
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open("$buildDir\app-unsigned-unaligned.apk", [System.IO.Compression.ZipArchiveMode]::Update)
[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$buildDir\dex\classes.dex", "classes.dex", [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
Get-ChildItem -Path "$androidDir\assets\www" -File | ForEach-Object {
  $entryName = "assets/www/" + $_.Name
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
}
$zip.Dispose()

Write-Host "6/6 Aligning (zipalign) and signing (apksigner)..."
& $zipalign -f -p 4 "$buildDir\app-unsigned-unaligned.apk" "$buildDir\app-unsigned-aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

$keystore = "$proj\debug.keystore"
if (-not (Test-Path $keystore)) {
  & keytool -genkeypair -v -keystore $keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Shatterhand Remaster,O=RetroDev,C=ES"
  if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
}

$finalApk = "$distDir\Shatterhand-Remastered-BYOR-ES.apk"
& $apksigner sign --ks $keystore --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out $finalApk "$buildDir\app-unsigned-aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

& $apksigner verify --verbose $finalApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

Write-Host "BUILD SUCCESS: $finalApk"
Get-Item $finalApk | Select-Object FullName, Length
