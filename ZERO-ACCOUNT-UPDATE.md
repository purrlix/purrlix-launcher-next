# Sign in with Zero (Windows launcher source)
This is the restored Zero Client launcher with the shared wardrobe overlay and the new Zero sign-in entry. It is source, not an EXE. Existing Microsoft game sign-in is unchanged. The Zero website session enables launcher UI / Friends / compatible website wardrobe, not Minecraft ownership. Desktop session is held by the native process; closing the launcher completely ends that session. Old local gameplay profiles are retained; no new local-account option is presented.

Deploy the matching Zero-Client-Website-R20.zip first for the prefilled approval screen. The launcher opens the official browser page and waits automatically. Check the matching code and click Approve on the site. A code is not approval, and no password is entered in the launcher.

Build on Windows x64 with Python 3.12, Bun 1.4.5, Rust/MSVC and Tauri prerequisites:
  bun install --frozen-lockfile
  python scripts/purrlix-default-skins.py
  bun run typecheck
  bun run tauri build --ci --target x86_64-pc-windows-msvc --bundles nsis -- --locked

Verified: TypeScript, production web build / startup budget, mocked desktop UI (open/cancel/poll), and actual local website approval/token exchange. Native Windows build and WebView2 end-to-end were not run here.
