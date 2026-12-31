@echo off
chcp 65001 >nul
title Hà Nội Racing
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto thieu_node
if exist "node_modules\vite\package.json" goto chay
echo Lần đầu chạy: đang tải các gói cần dùng, mất vài phút và cần mạng.
call npm ci --no-audit --no-fund
if errorlevel 1 goto loi
:chay
node scripts\choi-game.mjs
if errorlevel 1 goto loi
exit /b 0
:thieu_node
echo Máy chưa có Node.js. Tải bản LTS ở https://nodejs.org, cài xong rồi mở lại file này.
pause
exit /b 1
:loi
echo.
echo Game chưa chạy được. Đọc dòng báo lỗi ở trên, hoặc chụp cửa sổ này gửi lại.
pause
exit /b 1
