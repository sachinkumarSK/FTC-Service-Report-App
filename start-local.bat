@echo off
title Fluidtec Service Reports - local test
cd /d "%~dp0"
if not exist node_modules (
  echo First run: installing... this needs internet once.
  call npm install
)
if not exist data\quotation.db (
  echo First run: downloading a copy of the Quotation data ^(read only^)...
  call npm run copy-master -- --live
)
if not exist data\service.db (
  echo First run: importing the Excel service history...
  call npm run import-excel
)
echo.
echo Keep this window open. Open http://localhost:3200
node scripts\local-suite.mjs
pause
