@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo  觅络 Milo - 生产模式
echo  本机访问：http://localhost:3000
echo  局域网访问：http://本机IP:3000（已监听 0.0.0.0）
echo ============================================
if not exist ".next\BUILD_ID" (
  echo 未检测到构建产物，正在构建...
  call npm.cmd run build
  if errorlevel 1 (
    echo 构建失败，请查看上面的报错信息。
    pause
    exit /b 1
  )
)
call npm.cmd start
echo.
echo 服务已退出，按任意键关闭窗口...
pause >nul
