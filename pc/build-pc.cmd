@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1
cd /d "C:\Users\ThinkPad\.gemini\antigravity\scratch\shatterhand-remastered-pc"
cargo build --release --offline
exit /b %errorlevel%
