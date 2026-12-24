# SignPath Foundation Code-Signing Setup Checklist

Follow these steps to get **free trusted Windows Authenticode signing** so **Windows Smart App Control** stops blocking `NewTube.exe`:

## 1. Push the Windows project to GitHub
Publish `C:\Users\banan\.gemini\antigravity\scratch\newtube\windows` to your public open-source GitHub repo (`https://github.com/bananamanoficcialchild-sys/NewTUBE`), including:
- `.github/workflows/release-windows.yml`
- `README.md` (already contains the required SignPath attribution & privacy policy)
- `electron-builder.yml` (already restores `icon: assets/icon.ico`)

*(Note: keep the repo public and MIT-licensed — SignPath Foundation requires open-source repos.)*

## 2. Apply to SignPath Foundation (Free)
1. Go to **https://signpath.org/projects/submit/**
2. Fill in:
   - **Project name:** `NewTube for Windows`
   - **Repository URL:** `https://github.com/bananamanoficcialchild-sys/NewTUBE`
   - **License:** `MIT`
   - **Why SignPath:** Free trusted Windows code signing for open-source desktop releases built reproducibly on GitHub Actions.
3. Wait for approval (typically a few business days). Once approved, SignPath will give you:
   - **Organization ID**
   - **Project Slug**
   - **Signing Policy Slug** (e.g., `release-signing`)
   - **API Token**

## 3. Add GitHub Secrets & Variable
In your GitHub repo → **Settings → Secrets and variables → Actions**:

**Secrets:**
- `SIGNPATH_API_TOKEN`
- `SIGNPATH_ORGANIZATION_ID`
- `SIGNPATH_PROJECT_SLUG`
- `SIGNPATH_SIGNING_POLICY_SLUG`

**Variable:**
- `SIGNPATH_ENABLED` = `true`

## 4. Trigger a Signed Release
Either:
- Push a git tag matching `win-v*` (e.g., `win-v1.17.25`), **or**
- Go to **Actions → Build & Sign Windows Release → Run workflow**.

Note: In `.github/workflows/release-windows.yml`, confirm `github-artifact-id` / `artifact-configuration-slug` matches the artifact configuration name you create in your SignPath dashboard (SignPath provides the exact snippet once approved).
