@echo off
cd /d "%~dp0"
echo Starting IKS 4WD RoboSoccer 3D Server...
start "" "http://localhost:8080/"
"C:\Users\HP\AppData\Local\Python\bin\python.exe" server.py
pause
