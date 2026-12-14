[CmdletBinding()]
param([ValidateRange(1024,65535)][int]$Port=55439,[switch]$MinioOnly)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Postgres-Tools.ps1')
$bin=Resolve-PostgresBin
if(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){throw 'Test port already in use'}
$cluster=Join-Path ([IO.Path]::GetTempPath()) ('infraguard-it-' + [guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($cluster) | Out-Null
$data=Join-Path $cluster 'data'
$ctl=Join-Path $bin 'pg_ctl.exe'
$pw=Join-Path $cluster 'init-password.txt'
$secret=([guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N'))
[IO.File]::WriteAllText($pw,$secret)
$started=$false
$keys=@('SPRING_DATASOURCE_URL','SPRING_DATASOURCE_USERNAME','SPRING_DATASOURCE_PASSWORD','INFRAGUARD_RUN_DB_TESTS')
$before=@{}
foreach($key in $keys){$before[$key]=[Environment]::GetEnvironmentVariable($key,'Process')}
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
  & (Join-Path $bin 'initdb.exe') -D $data -U audit_test "--pwfile=$pw" --auth=scram-sha-256 --encoding=UTF8 --locale=C | Out-Null
  if($LASTEXITCODE -ne 0){throw 'Could not initialize isolated PostgreSQL'}
  & $ctl -D $data -l (Join-Path $cluster 'postgres.log') -o "-h 127.0.0.1 -p $Port" -w -t 15 start
  if($LASTEXITCODE -ne 0){throw 'Could not start isolated PostgreSQL'}
  $started=$true
  $env:SPRING_DATASOURCE_URL="jdbc:postgresql://127.0.0.1:$Port/postgres"
  $env:SPRING_DATASOURCE_USERNAME='audit_test'
  $env:SPRING_DATASOURCE_PASSWORD=$secret
  $env:INFRAGUARD_RUN_DB_TESTS='true'
  if($MinioOnly){
    if($env:INFRAGUARD_TEST_MINIO_URL -notmatch '^http://127\.0\.0\.1:[0-9]+$' -or
        !$env:INFRAGUARD_TEST_MINIO_ACCESS -or !$env:INFRAGUARD_TEST_MINIO_SECRET){
      throw 'Provide the loopback URL and disposable credentials of an isolated MinIO server'
    }
    .\mvnw.cmd '-Dtest=MinioArchiveIT' test
  }else{
    .\mvnw.cmd '-Dtest=InfraGuardApplicationTests,InspectionLifecycleTest,JdbcInspectionWorkflowIT,MissionApiIT' test
  }
  $result=$LASTEXITCODE
} finally {
  if($started){& $ctl -D $data -m fast -w stop}
  if(Test-Path -LiteralPath $pw){Remove-Item -LiteralPath $pw}
  foreach($key in $keys){[Environment]::SetEnvironmentVariable($key,$before[$key],'Process')}
  Pop-Location
}
if($result -ne 0){exit $result}
