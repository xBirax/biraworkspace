param([Parameter(Mandatory)][string]$Evidence,[int]$Seconds=600,[int]$Repetitions=3,[string]$Candidate='Windows/win-unpacked')
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$env:BIRA_PLAYWRIGHT=Join-Path $Evidence 'edge-driver/package'
$env:BIRA_AUDIO_FIXTURES=$Evidence
$matrix=Join-Path $Evidence ("matriz-audio-"+($Candidate -split '[/\\]')[0]+"-"+$Seconds)
New-Item -ItemType Directory -Force -Path $matrix | Out-Null
foreach($round in 1..$Repetitions){
  foreach($mode in @('language','background','focus')){
    foreach($name in @('candidato','referencia','edge')){
      $log=Join-Path $matrix "$round-$mode-$name.log"
      if(Test-Path $log){
        $old=Get-Content $log | Where-Object { $_.StartsWith('{"mode"') } | Select-Object -Last 1
        if($old){$row=$old|ConvertFrom-Json;if($row.local.validSignal -and $row.remote.validSignal -and ($mode -ne 'language' -or $row.voiceRuns -gt 0)){continue}}
      }
      if($name -eq 'edge'){& node scripts/trial-workspace.cjs edge $mode $Seconds *> $log}
      else{
        $part=if($name -eq 'candidato'){$Candidate}else{'versao-anterior'}
        $asar=Join-Path $Evidence "$part/resources/app.asar"
        & node scripts/run-electron-test.cjs scripts/trial-workspace.cjs $asar $mode $Seconds *> $log
      }
      if($LASTEXITCODE){throw "Falha no ensaio $log"}
    }
  }
}

