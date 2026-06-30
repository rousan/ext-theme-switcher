# System Theme Switcher

A VS Code / Cursor extension that automatically switches the editor's color
theme based on the system's preferred appearance (macOS light or dark), and
keeps it in sync live when the OS appearance changes — no manual action needed.

## What it does

- On activation it detects the current macOS appearance and applies the matching
  color theme.
- It then watches for OS appearance changes (polling on a configurable interval)
  and flips `workbench.colorTheme` automatically when you switch the system
  between light and dark.

## How it works

macOS exposes the current appearance through the global default
`AppleInterfaceStyle`: the key reads `Dark` in dark mode and does not exist in
light mode. The extension reads this via `defaults read -g AppleInterfaceStyle`
and maps the result to your configured light/dark theme by setting
`workbench.colorTheme` at the global (user) level — exactly as if you picked the
theme yourself.

The sync logic is implemented by the extension (rather than relying solely on
VS Code's built-in `window.autoDetectColorScheme`) so it can own theme switching
and expose its own configurable light/dark theme settings. It works in Cursor
because Cursor is a VS Code fork sharing the same configuration and theme APIs.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `systemThemeSwitcher.enabled` | `true` | Master switch for automatic syncing. |
| `systemThemeSwitcher.lightTheme` | `Default Light Modern` | Theme applied in light mode. |
| `systemThemeSwitcher.darkTheme` | `Default Dark Modern` | Theme applied in dark mode. |
| `systemThemeSwitcher.pollIntervalSeconds` | `5` | How often to poll the OS for an appearance change. |

Set the light/dark theme values to any installed theme's display name (the same
value you would put in `workbench.colorTheme`).

## Commands

- **System Theme Switcher: Sync Theme With System Now** — force an immediate
  reconcile with the current OS appearance.
- **System Theme Switcher: Toggle Automatic Sync** — turn automatic syncing on
  or off.

## Platform support

macOS is the supported platform. On other platforms the extension activates but
makes no changes (OS appearance cannot be reliably detected via this signal).

## Develop

```sh
npm install
npm run compile   # type-check + emit to dist/ via tsc
npm run build     # bundle with esbuild (unminified)
npm run lint
```

Press F5 in VS Code / Cursor to launch an Extension Development Host.
