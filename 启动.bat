@echo off
chcp 65001 >nul
echo ============================================
echo   磁悬浮列车仿真  Maglev Simulation
echo   启动本地服务器 http://localhost:8000
echo ============================================
start "" http://localhost:8000
python -m http.server 8000
pause
