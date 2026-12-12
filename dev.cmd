@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo  觅络 Milo - 开发模式
echo  本机访问：http://localhost:3000
echo  局域网访问：http://本机IP:3000（已监听 0.0.0.0）
echo ============================================
call npm.cmd run dev
echo.
echo 服务已退出，按任意键关闭窗口...
pause >nul
