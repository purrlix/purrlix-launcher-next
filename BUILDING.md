# Build Zero Client for Windows x64

Use the source archive produced by the same Zero Client workflow run as the installer, or check out the corresponding commit in this repository. Do not clone the upstream launcher or change the version to reproduce a Zero Client package.

Install Visual Studio 2022 Build Tools (Desktop development with C++, Windows SDK), Microsoft Edge WebView2 Runtime, Rust stable with the x86_64-pc-windows-msvc target, Python 3.12, and Bun 1.4.5. In PowerShell at the extracted source root:

```powershell
rustup target add x86_64-pc-windows-msvc
bun install --frozen-lockfile
python scripts/purrlix-default-skins.py
bun run typecheck

$art = "public/plus/rig-26.webp"
if ((Get-FileHash $art -Algorithm SHA256).Hash.ToLowerInvariant() -ne "ee3820d01772ce6c5a2d96d7b072132f125980b39692019601c1f7d0ab9c5e47") {
    throw "Zero Client replacement artwork is missing or has changed."
}
Copy-Item $art "public/plus/hero-gold.webp" -Force
bun run tauri build --ci --target x86_64-pc-windows-msvc --bundles nsis -- --locked
```

The NSIS installer goes to `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`. The [Windows workflow](.github/workflows/windows.yml) specifies the exact packaging and verification steps. CI provides the approved Microsoft public application ID as `PURRLIX_MS_CLIENT_ID`; the source archive does not include account credentials or a private client mod. Use an approved app configuration to test Microsoft sign-in and a licensed account to test Java Edition.

Keep the corresponding source and license notices together when distributing an authorized build. An unsigned test build is not a signed public release.
