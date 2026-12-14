import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const android = resolve(dirname(fileURLToPath(import.meta.url)), "../android");
const windows = process.platform === "win32";
const javaBin = (home) => join(home, "bin", windows ? "java.exe" : "java");
const env = { ...process.env };

// Prefer an explicit JDK, then Android Studio's bundled runtime. macOS's
// /usr/bin/java can be an unconfigured launcher even when Android Studio exists.
if (env.JAVA_HOME && !existsSync(javaBin(env.JAVA_HOME))) {
  throw new Error(
    "JAVA_HOME does not contain a Java runtime. Select Android Studio's JDK or another compatible JDK.",
  );
}
if (!env.JAVA_HOME) {
  const candidates =
    process.platform === "darwin"
      ? [
          "/Applications/Android Studio.app/Contents/jbr/Contents/Home",
          join(homedir(), "Applications/Android Studio.app/Contents/jbr/Contents/Home"),
        ]
      : windows
        ? [
            join(env.ProgramFiles || "C:\\Program Files", "Android/Android Studio/jbr"),
            join(env.LOCALAPPDATA || homedir(), "Programs/Android Studio/jbr"),
          ]
        : ["/opt/android-studio/jbr"];
  env.JAVA_HOME = candidates.find((home) => existsSync(javaBin(home)));
  if (!env.JAVA_HOME && spawnSync("java", ["-version"], { stdio: "ignore" }).status !== 0) {
    throw new Error(
      "No Java runtime found. Install Android Studio or set JAVA_HOME to a compatible JDK.",
    );
  }
}

const sdk =
  env.ANDROID_HOME ||
  env.ANDROID_SDK_ROOT ||
  (process.platform === "darwin"
    ? join(homedir(), "Library/Android/sdk")
    : windows
      ? join(env.LOCALAPPDATA || homedir(), "Android/Sdk")
      : join(homedir(), "Android/Sdk"));
if (existsSync(join(sdk, "platforms"))) env.ANDROID_HOME = sdk;
else if (!existsSync(join(android, "local.properties"))) {
  throw new Error(
    "Android SDK not found. Set ANDROID_HOME or configure the SDK through Android Studio.",
  );
}
if (!existsSync(join(android, "capacitor-cordova-android-plugins/cordova.variables.gradle"))) {
  throw new Error(
    "Capacitor's generated Android project is missing. Run npm run android:prepare first.",
  );
}

// npm uses cmd.exe for Windows scripts; the wrapper remains executable on POSIX.
const result = spawnSync(
  windows ? "gradlew.bat" : "./gradlew",
  ["--no-daemon", ...process.argv.slice(2)],
  {
    cwd: android,
    env,
    stdio: "inherit",
    shell: windows,
  },
);
if (result.error)
  throw new Error("Could not start the Gradle wrapper. Check the Android/JDK setup.");
process.exit(result.status ?? 1);
