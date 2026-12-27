@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1 || (echo Node.js 22+ is required. & pause & exit /b 1)
set "AGENTPROG_LAB_PORT=4175"
node -e "fetch('http://127.0.0.1:4175/api/meta',{signal:AbortSignal.timeout(1200)}).then(r=>r.json()).then(s=>process.exit(s.modes?.E?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" http://127.0.0.1:4175/
  exit /b 0
)
if not exist "node_modules\playwright\package.json" (
 call npm.cmd ci --no-audit --no-fund
 if errorlevel 1 goto fail
)
if not exist ".venv-official\Scripts\python.exe" (
 call npm.cmd run setup:official
 if errorlevel 1 goto fail
)
echo Starting AgentProg Lab at http://127.0.0.1:4175/
echo Keep this window open. Press Ctrl+C to stop.
node lab\open.mjs
if not errorlevel 1 exit /b 0
:fail
echo Unable to start. Check Node.js, Python and Edge.
pause
exit /b 1
