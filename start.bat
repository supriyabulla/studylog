@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 app.py
  goto done
)
where python >nul 2>nul
if %errorlevel%==0 (
  python app.py
  goto done
)
echo Python 3 was not found.
echo Install it from https://www.python.org/downloads/ and tick "Add python.exe to PATH" in the installer,
echo then double-click start.bat again.
:done
echo.
pause
