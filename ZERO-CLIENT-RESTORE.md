# Zero Client launcher restore
The displayed desktop product, login, and accent are restored to Zero Client with its previous Zero mark and login characters. Windows/native icon bytes are unchanged from the previous Zero release; the existing bundle identifier, user profiles, Microsoft sign-in, website device linking, Friends chat and remote cosmetics contracts remain intact.

This is source, not an installer. It does not modify Minecraft mods or deploy the website. Friend chat requires the corresponding website/account service on the configured HTTPS origin.

## Windows
Use Bun and the existing Windows Tauri toolchain, from this directory:
```
bun install --frozen-lockfile
python scripts/purrlix-default-skins.py
bun run typecheck
bun run tauri build --ci --target x86_64-pc-windows-msvc --bundles nsis -- --locked
```
No signing key is included. Preserve platform protections.
