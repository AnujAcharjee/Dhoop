param(
    [string]$Profile = 'dhoop',
    [string]$Region = 'ap-south-1',
    [string]$FrontendOrigin = 'https://dhoop-b1s3p7.amplify.app',
    [string]$CognitoPrefix = 'dhoop-b1s3p7',
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$env:SAM_CLI_TELEMETRY = '0'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot

$awsCommand = Get-Command aws -ErrorAction SilentlyContinue
$awsCli = if ($awsCommand) { $awsCommand.Source } else { Join-Path $env:LOCALAPPDATA 'Programs\Amazon\AWSCLIV2\aws.exe' }
$samCommand = Get-Command sam -ErrorAction SilentlyContinue
$samCli = if ($samCommand) { $samCommand.Source } else { Join-Path $env:ProgramFiles 'Amazon\AWSSAMCLI\bin\sam.cmd' }

function Invoke-Checked {
    param([string]$Executable, [string[]]$Arguments)
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Executable failed with exit code $LASTEXITCODE" }
}

$accountId = Invoke-Checked $awsCli @('sts', 'get-caller-identity', '--profile', $Profile, '--query', 'Account', '--output', 'text')
$secretArn = Invoke-Checked $awsCli @('secretsmanager', 'describe-secret', '--secret-id', 'dhoop/gemini', '--profile', $Profile, '--region', $Region, '--query', 'ARN', '--output', 'text')

if (-not $SkipBuild) {
    Invoke-Checked 'python' @('infrastructure/prepare.py')
    Invoke-Checked $samCli @('build', '--use-container', '--template-file', 'infrastructure/template.yaml')
}

Invoke-Checked $samCli @(
    'deploy', '--template-file', '.aws-sam/build/template.yaml', '--stack-name', 'dhoop',
    '--region', $Region, '--profile', $Profile,
    '--s3-bucket', "dhoop-deploy-$accountId-$Region", '--s3-prefix', 'dhoop',
    '--role-arn', "arn:aws:iam::${accountId}:role/dhoop-cloudformation-execution",
    '--parameter-overrides',
    "FrontendOrigin=$FrontendOrigin", "CognitoDomainPrefix=$CognitoPrefix", "GeminiSecretArn=$secretArn",
    "LambdaRuntimeRoleArn=arn:aws:iam::${accountId}:role/dhoop-lambda-runtime",
    "SchedulerInvokeRoleArn=arn:aws:iam::${accountId}:role/dhoop-scheduler-invoke",
    '--no-confirm-changeset', '--no-fail-on-empty-changeset'
)

Invoke-Checked $awsCli @('cloudformation', 'describe-stacks', '--stack-name', 'dhoop', '--profile', $Profile, '--region', $Region, '--query', 'Stacks[0].Outputs', '--output', 'table')
