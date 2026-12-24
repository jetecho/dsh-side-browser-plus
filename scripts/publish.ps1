<#
.SYNOPSIS
  Push this repository to GitHub from inside the DSH sandbox.

.DESCRIPTION
  Git starts every credential helper through sh.exe, and the DSH file sandbox blocks that
  process ("couldn't create signal pipe"), so `git push` to an HTTPS remote can never obtain a
  credential here and falls through to a prompt that cannot run either. Git never asks for a
  credential when the first request already carries an Authorization header, so this script
  builds one from the `gh` login (which keeps its token in the system keyring) and hands it to
  git for this call only. Nothing is written to any file, and the token never reaches the output.

  `gh auth setup-git` does not help in the sandbox: it configures the same kind of helper, which
  the sandbox cannot start. Do not work around it by writing the token into .git/config either;
  that file is read into transcripts far too easily.

.PARAMETER Spec
  The refspec to push. Defaults to the current branch onto `main`, the repository's default branch.
.PARAMETER Remote
  The remote to push to. Defaults to `origin`.
.PARAMETER DryRun
  Do everything except send (git push --dry-run).

.EXAMPLE
  pwsh scripts/publish.ps1
  pwsh scripts/publish.ps1 master:master
  pwsh scripts/publish.ps1 -DryRun
#>
param(
  [string]$Spec,
  [string]$Remote = 'origin',
  [switch]$DryRun
)
if (-not $Spec) { $Spec = "$(git rev-parse --abbrev-ref HEAD):main" }
$token = gh auth token
if ($LASTEXITCODE -ne 0 -or -not $token) { throw 'gh is not logged in; run `gh auth login` once in your own terminal.' }
$basic = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:$token"))
$options = @('-c', "http.https://github.com/.extraHeader=Authorization: Basic $basic")
$push = @('push')
if ($DryRun) { $push += '--dry-run' }
& git @options @push $Remote $Spec 2>&1 |
  ForEach-Object { "$_" -replace [regex]::Escape($token), '***' -replace [regex]::Escape($basic), '***' } |
  Where-Object { $_ -notmatch "couldn't create signal pipe" }
exit $LASTEXITCODE
