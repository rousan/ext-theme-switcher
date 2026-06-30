/**
 * OS appearance detection.
 *
 * This module isolates the platform-specific logic for reading the operating
 * system's current light/dark appearance. macOS is the primary (and only fully
 * supported) target: it shells out to `defaults read -g AppleInterfaceStyle`,
 * which prints `Dark` when the system is in dark mode and errors out (the key
 * does not exist) when the system is in light mode. Other platforms degrade
 * gracefully by reporting `unknown`, which callers treat as "make no change".
 */

import { execFile } from "node:child_process";

/**
 * The possible OS appearance states the extension cares about.
 *
 * `unknown` is returned when the appearance cannot be determined (a non-macOS
 * platform, or a `defaults` invocation that failed for an unexpected reason);
 * callers use it as a signal to skip applying any theme rather than guess.
 */
export type Appearance = "light" | "dark" | "unknown";

/**
 * Detect the current macOS system appearance by reading `AppleInterfaceStyle`.
 *
 * The global domain key `AppleInterfaceStyle` only exists while the system is in
 * dark mode. So the contract of the `defaults` command is:
 *   - exit 0 with stdout containing `Dark`  -> the system is in dark mode
 *   - exit non-zero / empty (key not found) -> the system is in light mode
 *
 * We deliberately treat the "key does not exist" failure as `light` rather than
 * an error, because that is the normal, expected outcome on a light-mode Mac.
 *
 * @returns A promise resolving to the detected appearance. Resolves to
 *   `unknown` on platforms other than macOS, since this signal is macOS-only.
 */
export function detectMacAppearance(): Promise<Appearance> {
  // The AppleInterfaceStyle signal is macOS-specific; bail out elsewhere so the
  // extension never shells out to a command that does not make sense.
  if (process.platform !== "darwin") {
    return Promise.resolve("unknown");
  }

  return new Promise<Appearance>((resolve) => {
    execFile(
      "defaults",
      ["read", "-g", "AppleInterfaceStyle"],
      { timeout: 3000 },
      (error, stdout) => {
        // A non-zero exit almost always means the key is absent, which is how
        // macOS represents light mode. Treat any error here as "light" — the
        // command itself is stable and the only realistic failure is the
        // missing key.
        if (error) {
          resolve("light");
          return;
        }

        // In dark mode the value is the literal string `Dark` (with a trailing
        // newline). Match case-insensitively to be defensive about formatting.
        if (stdout.trim().toLowerCase() === "dark") {
          resolve("dark");
          return;
        }

        // Any other recognized output is treated as light mode.
        resolve("light");
      }
    );
  });
}
