@echo off
setlocal
cd /d "%~dp0"
where git >nul 2>&1 || goto error
where gh >nul 2>&1 || goto error
if exist .git goto error
git rev-parse --is-inside-work-tree >nul 2>&1 && goto error
gh auth status || gh auth login --hostname github.com --web --git-protocol https || goto error
gh api user --jq .login || goto error
choice /M "Creer MyHealth-v2 en PRIVE sous ce compte et envoyer uniquement le code"
if errorlevel 2 exit /b
git init -b main || goto error
git add -- .gitignore .nojekyll README.md index.html style.css app.js cardio.js charts.js programme.js db.js menus.js sw.js manifest.json icon-192.png icon-512.png test.cjs Demarrer.cmd serveur.py Creer-GitHub.cmd || goto error
git -c user.name=MyHealth -c user.email=local@users.noreply.github.com commit -m "MyHealth V2 alpha 1" || goto error
gh repo create MyHealth-v2 --private --source=. --remote=origin --push || goto error
git remote -v
pause
exit /b 0
:error
echo Arret. Verifier Git, GitHub CLI, le compte et le dossier. Aucun depot existant ne sera ecrase.
pause
exit /b 1
