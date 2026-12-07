# Zero Client

An independent desktop launcher for Minecraft Java Edition.

## Download for Windows x64

1. Sign in to GitHub and open [Zero Client Windows builds](https://github.com/purrlix/purrlix-launcher-next/actions/workflows/windows.yml).
2. Open the latest successful run on `main` and download the `Zero-Client-Windows-x64` artifact.
3. Extract the ZIP and open the setup executable. The ZIP also includes a SHA-256 checksum.

For a fresh Fabric build, **Performance mods** is on by default and can be turned off before creation. Zero Client picks compatible versions and skips downloads that do not fit. Existing builds and imported packs are not changed.

These are **unsigned development builds** from this repository. No private client JAR, copy of Minecraft, or Microsoft account is included. Microsoft sign-in uses Microsoft's sign-in page and requires an account with a Minecraft Java license. macOS and Linux builds are not distributed by this workflow.

## Source and credits

Each Windows run also produces a `Zero-Client-Corresponding-Source` archive. The GitHub Actions links require repository access. Keep the matching source and license notices with any copy you are authorized to distribute.

See [BUILDING.md](BUILDING.md) for source build tools and [the Windows build workflow](.github/workflows/windows.yml) for the packaging steps used by CI. Zero Client is derived from [Millida Launcher](https://github.com/millida/launcher) and the Purrlix Launcher fork. See [LICENSE](LICENSE), [NOTICE](NOTICE), [THIRD-PARTY.md](THIRD-PARTY.md), and [TRADEMARK.md](TRADEMARK.md) for licensing and attribution.
