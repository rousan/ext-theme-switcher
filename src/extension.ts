/**
 * System Theme Switcher — VS Code / Cursor extension entry point.
 *
 * Keeps the editor's active color theme (`workbench.colorTheme`) in sync with
 * the operating system's light/dark appearance. On activation it performs an
 * initial sync, then polls the OS appearance on a configurable interval and
 * flips `workbench.colorTheme` to the user-configured light or dark theme
 * whenever the appearance changes. All watchers are disposed in `deactivate`.
 *
 * Design choice: we implement the sync ourselves (rather than relying solely on
 * VS Code's built-in `window.autoDetectColorScheme`) because the user wants the
 * extension to own theme switching and to expose its own configurable light/dark
 * theme settings. The extension simply sets `workbench.colorTheme` on OS change,
 * which works identically in Cursor (a VS Code fork) since it uses the same API.
 */

import * as vscode from "vscode";
import { Appearance, detectMacAppearance } from "./appearance";

/**
 * Configuration section name under which all of this extension's settings live.
 * Centralized so reads/writes never drift from the keys declared in
 * `package.json`'s `contributes.configuration`.
 */
const CONFIG_SECTION = "systemThemeSwitcher";

/**
 * The VS Code configuration key the extension writes to apply a theme.
 * This is the standard editor setting that controls the active color theme.
 */
const COLOR_THEME_KEY = "workbench.colorTheme";

/**
 * Handle to the active polling timer, if any. Tracked at module scope so it can
 * be cleared on configuration changes (to re-arm with a new interval) and on
 * `deactivate`. `undefined` means no timer is currently running.
 */
let pollTimer: NodeJS.Timeout | undefined;

/**
 * The last OS appearance the extension acted on. Used to avoid redundant
 * `workbench.colorTheme` writes when the appearance has not actually changed
 * between polls. `undefined` until the first successful detection.
 */
let lastAppliedAppearance: Appearance | undefined;

/**
 * Output channel for diagnostic logging, so users can see what the extension is
 * doing (detected appearance, theme switches, errors) without a debugger.
 */
let output: vscode.OutputChannel | undefined;

/**
 * Append a timestamped line to the extension's output channel.
 *
 * @param message - Human-readable diagnostic message to record.
 */
function log(message: string): void {
  if (output) {
    output.appendLine(`[${new Date().toISOString()}] ${message}`);
  }
}

/**
 * Read whether automatic syncing is currently enabled.
 *
 * @returns `true` when the user has left automatic sync on (the default).
 */
function isEnabled(): boolean {
  return vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .get<boolean>("enabled", true);
}

/**
 * Resolve the configured theme name to apply for a given OS appearance.
 *
 * @param appearance - The detected OS appearance to map to a theme.
 * @returns The user-configured theme display name for that appearance, or
 *   `undefined` when the appearance is `unknown` (nothing should be applied).
 */
function themeForAppearance(appearance: Appearance): string | undefined {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
  if (appearance === "dark") {
    return config.get<string>("darkTheme", "Default Dark Modern");
  }
  if (appearance === "light") {
    return config.get<string>("lightTheme", "Default Light Modern");
  }
  return undefined;
}

/**
 * Apply the color theme that matches the given appearance, if it differs from
 * what is already set.
 *
 * Writes `workbench.colorTheme` at the Global configuration target so the change
 * follows the user across all windows/workspaces, mirroring how a manual theme
 * pick behaves. Skips the write when the desired theme is already active to
 * avoid spurious configuration-change churn.
 *
 * @param appearance - The OS appearance whose mapped theme should be applied.
 */
async function applyTheme(appearance: Appearance): Promise<void> {
  const targetTheme = themeForAppearance(appearance);

  // `unknown` (or a cleared setting) means we have nothing safe to apply.
  if (!targetTheme) {
    return;
  }

  const config = vscode.workspace.getConfiguration();
  const current = config.get<string>(COLOR_THEME_KEY);

  // Avoid redundant writes: if the editor already shows the target theme there
  // is nothing to do, and writing would only generate noise.
  if (current === targetTheme) {
    return;
  }

  try {
    await config.update(
      COLOR_THEME_KEY,
      targetTheme,
      vscode.ConfigurationTarget.Global
    );
    log(`Applied ${appearance} theme: "${targetTheme}" (was "${current}").`);
  } catch (err) {
    // A failure here is non-fatal — most likely the configured theme name does
    // not match an installed theme. Surface it once via logs rather than
    // throwing, so the poll loop keeps running.
    log(`Failed to apply theme "${targetTheme}": ${String(err)}`);
  }
}

/**
 * Perform a single sync pass: detect the OS appearance and apply the matching
 * theme when it has changed since the last applied appearance.
 *
 * @param force - When `true`, apply the theme even if the detected appearance
 *   matches the last one (used on activation and on manual/command-triggered
 *   syncs so the theme is reconciled even after the user edited settings).
 */
async function syncOnce(force = false): Promise<void> {
  if (!isEnabled()) {
    return;
  }

  const appearance = await detectMacAppearance();

  // Nothing actionable on unsupported platforms or detection failures.
  if (appearance === "unknown") {
    return;
  }

  // Only act when the appearance changed, unless a forced reconcile is asked
  // for (e.g. the user just changed which theme maps to dark mode).
  if (!force && appearance === lastAppliedAppearance) {
    return;
  }

  lastAppliedAppearance = appearance;
  await applyTheme(appearance);
}

/**
 * (Re)start the polling timer using the currently configured interval.
 *
 * Clears any existing timer first so the function is safe to call repeatedly
 * (e.g. whenever the interval setting changes). The timer fires `syncOnce` on a
 * fixed cadence; each tick is cheap (a single `defaults` invocation) and only
 * writes configuration when the appearance actually changed.
 */
function restartPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }

  // If sync is disabled, leave the timer off entirely.
  if (!isEnabled()) {
    log("Automatic sync is disabled; polling not started.");
    return;
  }

  const seconds = vscode.workspace
    .getConfiguration(CONFIG_SECTION)
    .get<number>("pollIntervalSeconds", 5);

  // Guard against a misconfigured sub-second interval that would hammer the OS.
  const intervalMs = Math.max(1, seconds) * 1000;

  pollTimer = setInterval(() => {
    void syncOnce();
  }, intervalMs);

  log(`Started polling every ${intervalMs / 1000}s.`);
}

/**
 * Extension activation hook. Wires up the output channel, registers commands,
 * reacts to relevant configuration changes, runs an initial sync, and starts
 * the polling loop.
 *
 * @param context - The extension context; used to register disposables so VS
 *   Code tears them down when the extension is deactivated.
 */
export function activate(context: vscode.ExtensionContext): void {
  output = vscode.window.createOutputChannel("System Theme Switcher");
  context.subscriptions.push(output);
  log("Activating System Theme Switcher.");

  // Manual command: force an immediate reconcile with the OS appearance.
  context.subscriptions.push(
    vscode.commands.registerCommand("systemThemeSwitcher.syncNow", () => {
      log("Manual sync requested.");
      void syncOnce(true);
    })
  );

  // Manual command: flip the `enabled` setting and re-arm/stop polling.
  context.subscriptions.push(
    vscode.commands.registerCommand(
      "systemThemeSwitcher.toggleEnabled",
      async () => {
        const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
        const next = !config.get<boolean>("enabled", true);
        await config.update(
          "enabled",
          next,
          vscode.ConfigurationTarget.Global
        );
        log(`Automatic sync ${next ? "enabled" : "disabled"} via command.`);
        // The configuration-change listener below handles re-arming, but call
        // directly too so the effect is immediate on the current setting read.
        restartPolling();
        if (next) {
          void syncOnce(true);
        }
      }
    )
  );

  // React to the user changing any of our settings: re-arm polling (interval or
  // enabled may have changed) and force a reconcile so a new light/dark theme
  // mapping takes effect immediately rather than on the next OS change.
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(CONFIG_SECTION)) {
        log("Configuration changed; re-arming polling.");
        restartPolling();
        void syncOnce(true);
      }
    })
  );

  // Initial reconcile on activation, then begin polling for live changes.
  void syncOnce(true);
  restartPolling();
}

/**
 * Extension deactivation hook. Stops the polling timer so no work continues
 * after the extension is unloaded. (Disposables registered on the context are
 * cleaned up by VS Code automatically.)
 */
export function deactivate(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }
}
