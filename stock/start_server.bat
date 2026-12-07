@echo off
cd /d "%~dp0"
echo ============================================
echo  红利量化助手 - 本地服务器
echo  手机和电脑需要连接同一个 Wi-Fi
echo ============================================
echo.
echo 本机 IPv4 地址：
ipconfig | findstr /i "IPv4"
echo.
echo 手机 Chrome 打开：http://本机IP:8000
echo 例如：http://192.168.1.23:8000
echo.
echo 按 Ctrl+C 停止服务器。
echo.
python -m http.server 8000
pause
