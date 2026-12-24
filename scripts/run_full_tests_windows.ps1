Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path | Split-Path -Parent
Set-Location $root

Write-Host "[tests] repo: $root"

$env:PRE_COMMIT_HOME = if ($env:PRE_COMMIT_HOME) { $env:PRE_COMMIT_HOME } else { "$root\.tmp\pre-commit-win" }
$env:BLACK_CACHE_DIR = if ($env:BLACK_CACHE_DIR) { $env:BLACK_CACHE_DIR } else { "$root\.tmp\black-cache" }
New-Item -ItemType Directory -Force $env:PRE_COMMIT_HOME | Out-Null
New-Item -ItemType Directory -Force $env:BLACK_CACHE_DIR | Out-Null

function Require-Cmd($cmd) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    throw "[tests] ERROR: missing command: $cmd"
  }
}

function Invoke-NativeCapture {
  param(
    [Parameter(Mandatory = $true)][scriptblock]$Command,
    [switch]$ReplayOutput
  )
  # Windows PowerShell represents native stderr as error records. Keep the
  # policy relaxed only while the native process runs, then restore the caller
  # preference before returning the real process exit code.
  $commandOutput = @()
  $commandExitCode = 0
  $previousErrorActionPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = "Continue"
    $commandOutput = @(& $Command 2>&1)
    $commandExitCode = $LASTEXITCODE
  }
  finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }

  if ($ReplayOutput) {
    foreach ($outputLine in $commandOutput) {
      Write-Host $outputLine
    }
  }

  return $commandExitCode
}

function Invoke-Checked {
  param(
    [Parameter(Mandatory = $true)][string]$Label,
    [Parameter(Mandatory = $true)][scriptblock]$Command
  )
  $commandExitCode = Invoke-NativeCapture -Command $Command -ReplayOutput
  if ($commandExitCode -ne 0) {
    throw "[tests] ERROR: $Label failed with exit code $commandExitCode"
  }
}

function Test-PortBindable {
  param([Parameter(Mandatory = $true)][int]$Port)
  $listener = $null
  try {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
    $listener.Start()
    return $true
  }
  catch {
    return $false
  }
  finally {
    if ($listener -ne $null) {
      try {
        $listener.Stop()
      }
      catch {
      }
    }
  }
}

function Resolve-E2EPort {
  param([int[]]$CandidatePorts)
  foreach ($candidate in $CandidatePorts) {
    if (Test-PortBindable -Port $candidate) {
      return $candidate
    }
  }
  throw "[tests] ERROR: could not find a bindable localhost port for Playwright E2E."
}

function Get-GitDiffSnapshot {
  param([switch]$Cached)
  if ($Cached) {
    return (& git diff --cached --binary -- . | Out-String)
  }
  return (& git diff --binary -- . | Out-String)
}

function Assert-PreCommitDidNotMutateRepo {
  param(
    [AllowEmptyString()][string]$BeforeWorktree = "",
    [AllowEmptyString()][string]$BeforeIndex = ""
  )
  $afterWorktree = Get-GitDiffSnapshot
  $afterIndex = Get-GitDiffSnapshot -Cached
  if ($BeforeWorktree -ne $afterWorktree -or $BeforeIndex -ne $afterIndex) {
    throw "[tests] ERROR: pre-commit hooks modified tracked files (worktree or index). Review/stage the hook changes, then rerun.`n$(& git status --short | Out-String)"
  }
}

Require-Cmd git
Require-Cmd node
Require-Cmd npm

$venvPython = Join-Path $root ".venv\Scripts\python.exe"

function New-ProjectVenv {
  Write-Host "[tests] Creating project venv at $root\.venv ..."
  if (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3 -m venv .venv
  }
  elseif (Get-Command python -ErrorAction SilentlyContinue) {
    & python -m venv .venv
  }
  else {
    throw "[tests] ERROR: no bootstrap Python found (need py or python)"
  }
}

function Test-VenvPython {
  param([string]$PythonExe)
  if (-not (Test-Path $PythonExe)) {
    return $false
  }
  try {
    & $PythonExe -c "import sys; print(sys.executable)" | Out-Null
    return $true
  }
  catch {
    return $false
  }
}

if (-not (Test-VenvPython -PythonExe $venvPython)) {
  if (Test-Path ".venv") {
    Write-Host "[tests] WARN: existing .venv invalid; recreating ..."
    Remove-Item -Recurse -Force ".venv"
  }
  New-ProjectVenv
}

if (-not (Test-VenvPython -PythonExe $venvPython)) {
  throw "[tests] ERROR: project venv python is not runnable: $venvPython"
}

$preCommitVersionExit = Invoke-NativeCapture -Command { & $venvPython -m pre_commit --version }
if ($preCommitVersionExit -ne 0) {
  Write-Host "[tests] Installing pre-commit into project venv ..."
  Invoke-Checked "pip install pre-commit" { & $venvPython -m pip install -U pip pre-commit }
}

$runtimeDependencyExit = Invoke-NativeCapture -Command { & $venvPython -c "import numpy, PIL, aiohttp" }
if ($runtimeDependencyExit -ne 0) {
  Write-Host "[tests] Installing numpy/pillow/aiohttp into project venv ..."
  Invoke-Checked "pip install numpy pillow aiohttp" { & $venvPython -m pip install numpy pillow aiohttp }
}

$nodeMajor = [int]((& node -p "process.versions.node.split('.')[0]").Trim())
if ($nodeMajor -lt 18) {
  throw "[tests] ERROR: Node >=18 required, current=$(node -v)"
}

$dependencyCheckExit = Invoke-NativeCapture -Command { & node scripts\verify_node_modules_lock.mjs } -ReplayOutput
if ($dependencyCheckExit -ne 0) {
  # SECURITY: verify dependency identity; a package marker does not prove lockfile parity.
  Write-Host "[tests] Frontend dependencies are missing or stale; repairing via npm ci ..."
  Invoke-Checked "npm ci" { npm ci }
  Invoke-Checked "dependency-state verification" { node scripts\verify_node_modules_lock.mjs }
}

$env:ROOKIEUI_E2E_PYTHON = $venvPython
if (-not $env:ROOKIEUI_E2E_PORT) {
  $env:ROOKIEUI_E2E_PORT = [string](Resolve-E2EPort -CandidatePorts @(4173, 4300, 4310, 4320, 4500))
}
Write-Host "[tests] Playwright harness python: $env:ROOKIEUI_E2E_PYTHON"
Write-Host "[tests] Playwright harness port: $env:ROOKIEUI_E2E_PORT"

Write-Host "[tests] 1/10 supply-chain hardening scan"
Invoke-Checked "supply-chain hardening scan" { & $venvPython scripts\check_supply_chain_hardening.py --root $root }

Write-Host "[tests] 2/10 dependency advisory gate"
Invoke-Checked "dependency advisory gate" { npm run audit:ci }

Write-Host "[tests] 3/10 detect-secrets"
Invoke-Checked "detect-secrets" { & $venvPython -m pre_commit run detect-secrets --all-files }

Write-Host "[tests] 4/10 pre-commit all hooks"
$worktreeBefore = Get-GitDiffSnapshot
$indexBefore = Get-GitDiffSnapshot -Cached
$preCommitExit = Invoke-NativeCapture -Command { & $venvPython -m pre_commit run --all-files --show-diff-on-failure } -ReplayOutput
if ($preCommitExit -ne 0) {
  Write-Host "[tests] INFO: pre-commit returned non-zero; running second pass for verification ..."
  Invoke-Checked "pre-commit verify pass" { & $venvPython -m pre_commit run --all-files --show-diff-on-failure }
}
Assert-PreCommitDidNotMutateRepo -BeforeWorktree $worktreeBefore -BeforeIndex $indexBefore

Write-Host "[tests] 5/10 public release boundary (committed HEAD, then every commit since origin/main)"
Invoke-Checked "public release boundary" { & $venvPython scripts/check_public_release_boundary.py --tree-ish HEAD }
# IMPORTANT: a later commit that removes a violation does not take it out of history, so HEAD alone is not enough.
$rangeOutput = @(& $venvPython scripts/check_public_release_boundary.py --commits-since origin/main)
$rangeExitCode = $LASTEXITCODE
foreach ($outputLine in $rangeOutput) { Write-Host $outputLine }
if ($rangeExitCode -ne 0) {
  throw "[tests] ERROR: public release boundary (commits since origin/main) failed with exit code $rangeExitCode"
}
$rangeNotChecked = ""
$rangeReport = @($rangeOutput) -match '^\[public-release-boundary\] ' | Select-Object -Last 1
if ($rangeReport) {
  $parsedRange = ($rangeReport -replace '^\[public-release-boundary\] ', '') | ConvertFrom-Json
  if ($parsedRange.status -eq "range-not-checked") { $rangeNotChecked = $parsedRange.reason }
}
else {
  $rangeNotChecked = "no report line"
}
if ($rangeNotChecked) {
  Write-Host "[tests] WARNING: public boundary range NOT checked ($rangeNotChecked)"
}

Write-Host "[tests] 6/10 semantic architecture conformance"
Invoke-Checked "semantic architecture conformance" { & $venvPython scripts/check_architecture_conformance.py }

Write-Host "[tests] 7/10 prompt compiler guard tests"
$env:MOLTBOT_STATE_DIR = "$root\moltbot_state\_local_unit"
Invoke-Checked "prompt encoder guard tests" { & $venvPython scripts\run_unittests.py --start-dir tests --pattern "test_a1111_prompt_encoding.py" }
Invoke-Checked "txt2img prompt compiler guard tests" { & $venvPython scripts\run_unittests.py --start-dir tests --pattern "test_txt2img_translation.py" }
Invoke-Checked "img2img prompt compiler guard tests" { & $venvPython scripts\run_unittests.py --start-dir tests --pattern "test_img2img_translation.py" }

Write-Host "[tests] 8/10 backend unit tests"
$env:MOLTBOT_STATE_DIR = "$root\moltbot_state\_local_unit"
Invoke-Checked "unit tests" { & $venvPython scripts\run_unittests.py --start-dir tests --pattern "test_*.py" }

Write-Host "[tests] 9/10 frontend type validation + test suite"
Invoke-Checked "npm run test:types" { npm run test:types }
Invoke-Checked "npm test" { npm test }

if ($env:ROOKIEUI_RUN_LIVE_SMOKE -eq "1") {
  Write-Host "[tests] 10/10 optional host-embedded E2E lane"
  Invoke-Checked "host-embedded E2E" { & $venvPython scripts\run_host_embedded_e2e.py }
}
else {
  Write-Host "[tests] 10/10 optional host-embedded E2E lane skipped (set ROOKIEUI_RUN_LIVE_SMOKE=1 to enable)"
}

if ($rangeNotChecked) {
  # The line a gate log is summed up by must not read like a full pass.
  Write-Host "[tests] PASS: full test gate completed (public boundary range NOT checked: $rangeNotChecked)"
}
else {
  Write-Host "[tests] PASS: full test gate completed."
}
