[CmdletBinding()]
param(
  [Parameter(Mandatory)]
  [ValidatePattern('^\d{14}$')]
  [string]$MigrationVersion,

  [Parameter(Mandatory)]
  [ValidatePattern('^[A-Fa-f0-9]{64}$')]
  [string]$ExpectedSha256,

  [switch]$Apply
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$devProjectRef = 'vnhnagsuhisymougtoxs'
$productionProjectRef = 'pmkxbxrejvybagqcysdv'
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$supabaseCli = Join-Path $repositoryRoot 'node_modules\.bin\supabase.cmd'
$migrationsDirectory = Join-Path $repositoryRoot 'supabase\migrations'

function Invoke-SupabaseCli {
  param(
    [Parameter(Mandatory)]
    [string[]]$Arguments,

    [Parameter(Mandatory)]
    [string]$Operation
  )

  $stderrPath = [System.IO.Path]::GetTempFileName()
  $previousErrorActionPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    $output = & $supabaseCli @Arguments 2>$stderrPath
    if ($LASTEXITCODE -ne 0) {
      throw "Supabase $Operation failed. Verify interactive Supabase authentication and DEV database access; no migration was applied."
    }
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
    Remove-Item -LiteralPath $stderrPath -Force -ErrorAction SilentlyContinue
  }

  return @($output | ForEach-Object { $_.ToString() })
}

function Get-RemoteMigrationList {
  return Invoke-SupabaseCli -Operation 'migration-history lookup' -Arguments @(
    'migration', 'list', '--project-ref', $devProjectRef
  )
}

function Get-PropertyValue {
  param(
    [Parameter(Mandatory)]
    [object]$Object,

    [Parameter(Mandatory)]
    [string[]]$Names
  )

  foreach ($name in $Names) {
    $property = $Object.PSObject.Properties[$name]
    if ($null -ne $property -and $null -ne $property.Value) {
      return $property.Value.ToString()
    }
  }

  return $null
}

function Get-RemoteAppliedVersions {
  param(
    [AllowEmptyCollection()]
    [AllowEmptyString()]
    [string[]]$Ledger
  )

  $versions = New-Object System.Collections.Generic.List[string]
  $matchedRows = 0
  foreach ($line in $Ledger) {
    $match = [regex]::Match($line, '^\s*`(?<local>\d{14})`\s*\|\s*`\s*(?<remote>\d{14})?\s*`\s*\|')
    if (-not $match.Success) {
      continue
    }

    $matchedRows++
    $remoteVersion = $match.Groups['remote'].Value
    if ($remoteVersion -match '^\d{14}$') {
      $versions.Add($remoteVersion)
    }
  }

  if ($matchedRows -eq 0) {
    throw 'Supabase returned an empty or unrecognized migration ledger. Refusing to continue on ledger ambiguity.'
  }

  return @($versions)
}

function Get-PendingVersionsFromDryRun {
  param(
    [Parameter(Mandatory)]
    [string[]]$Output
  )

  $versions = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
  foreach ($line in $Output) {
    foreach ($match in [regex]::Matches($line, '(?<!\d)(\d{14})(?!\d)')) {
      [void]$versions.Add($match.Groups[1].Value)
    }
  }

  if ($versions.Count -eq 0) {
    throw 'Supabase dry run did not identify a pending migration version. Refusing to continue on migration ambiguity.'
  }

  return @($versions | Sort-Object)
}

if ($devProjectRef -eq $productionProjectRef -or $devProjectRef -eq 'pmkxbxrejvybagqcysdv') {
  throw 'DEV target configuration is invalid. Refusing to continue.'
}

if (-not (Test-Path -LiteralPath $supabaseCli -PathType Leaf)) {
  throw 'Pinned Supabase CLI is missing. Run npm install before using this wrapper.'
}

if (-not (Test-Path -LiteralPath $migrationsDirectory -PathType Container)) {
  throw 'Supabase migrations directory is missing. Refusing to continue.'
}

$migrationFiles = @(Get-ChildItem -LiteralPath $migrationsDirectory -File -Filter "$MigrationVersion`_*.sql")
if ($migrationFiles.Count -ne 1) {
  throw "Expected exactly one local migration file for version $MigrationVersion; found $($migrationFiles.Count)."
}

$migrationFile = $migrationFiles[0]
$actualSha256 = (Get-FileHash -LiteralPath $migrationFile.FullName -Algorithm SHA256).Hash
if ($actualSha256 -cne $ExpectedSha256.ToUpperInvariant()) {
  throw "Migration $MigrationVersion SHA-256 does not match the approved value."
}

$beforeLedger = @(Get-RemoteMigrationList)
$beforeVersions = @(Get-RemoteAppliedVersions -Ledger $beforeLedger)
foreach ($requiredVersion in @('20261102090000', '20261103090000', '20261104090000')) {
  if ($beforeVersions -notcontains $requiredVersion) {
    throw "Required predecessor migration $requiredVersion is not recorded on DEV. Refusing to continue."
  }
}

if ($beforeVersions -contains $MigrationVersion) {
  throw "Migration $MigrationVersion is already recorded on DEV. Refusing to continue."
}

$dryRunOutput = Invoke-SupabaseCli -Operation 'migration dry run' -Arguments @(
  'db', 'push', '--project-ref', $devProjectRef, '--skip-vault', '--dry-run'
)
$pendingVersions = @(Get-PendingVersionsFromDryRun -Output $dryRunOutput)
if ($pendingVersions.Count -ne 1 -or $pendingVersions[0] -ne $MigrationVersion) {
  throw "Dry run did not contain exactly the approved migration $MigrationVersion. Refusing to continue."
}

Write-Host "DEV migration preflight passed for $MigrationVersion."
Write-Host "Target: $devProjectRef"
Write-Host "Migration: $($migrationFile.Name)"
Write-Host "SHA-256: $actualSha256"

if (-not $Apply) {
  Write-Host 'Dry run completed. Re-run with -Apply only after explicit migration approval.'
  exit 0
}

[void](Invoke-SupabaseCli -Operation 'migration apply' -Arguments @(
  'db', 'push', '--project-ref', $devProjectRef, '--skip-vault', '--yes'
))

$afterLedger = @(Get-RemoteMigrationList)
$afterVersions = @(Get-RemoteAppliedVersions -Ledger $afterLedger)
$appliedCount = @($afterVersions | Where-Object { $_ -eq $MigrationVersion }).Count
if ($appliedCount -ne 1) {
  throw "Post-apply ledger check expected exactly one DEV entry for $MigrationVersion; found $appliedCount."
}

Write-Host "DEV migration $MigrationVersion was applied and recorded exactly once."