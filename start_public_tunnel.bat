@echo off
cd /d "%~dp0"
echo ============================================================
echo   IKS 4WD RoboSoccer 3D - Cross-Network Public Tunnel Mode
echo ============================================================
echo Starting local server on port 8080...
start "IKS RoboSoccer Server" /min "C:\Users\HP\AppData\Local\Python\bin\python.exe" server.py
timeout /t 2 /nobreak >nul
start "" "http://localhost:8080/"
echo.
echo Opening public HTTPS tunnel via localhost.run...
echo Copy the https://*.lhr.life URL shown below and open it on your phone
echo (or paste it into the Big Screen's "Public Controller URL" box for the QR code).
echo.
ssh -o StrictHostKeyChecking=no -R 80:localhost:8080 nokey@localhost.run
pause
