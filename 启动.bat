@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   磁悬浮列车系统级仿真  Maglev Sim v1.1
echo   本地服务器 http://localhost:8000
echo ============================================
start "" http://localhost:8000
python tools\serve.py 8000
pause
