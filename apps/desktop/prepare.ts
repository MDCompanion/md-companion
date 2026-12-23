// Builds the page and strips the main process so Electron can run it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../../packages/standalone/cli/build.ts";

const here = dirname(fileURLToPath(import.meta.url));

export function checkElectronVersion(installed: string): void {
  const pinned = JSON.parse(readFileSync(resolve(here, "../../package.json"), "utf8")).devDependencies.electron;
  if (installed !== pinned)
    throw new Error("Installed Electron differs from the project pin. Refresh the locked dependencies with npm ci.");
}

export const electronFuses = {
  runAsNode: false,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
};

export const buildDir = resolve(here, "build");

const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"'\n]+)\2/g;

function strip(name: string): void {
  const js = stripTypeScriptTypes(readFileSync(resolve(here, name), "utf8")).replace(
    SPECIFIER,
    (all, lead: string, quote: string, spec: string) => {
      if (!spec.startsWith(".")) return all;
      if (!spec.endsWith(".ts")) return all;
      return `${lead}${quote}${spec.slice(0, -3)}.js${quote}`;
    },
  );
  writeFileSync(resolve(buildDir, name.replace(/\.ts$/, ".js")), js);
}

/** The app's release number, kept in one place for both programs: the Android build's versionName. */
export function appVersion(gradle = readFileSync(resolve(here, "..", "android", "app", "build.gradle"), "utf8")): string {
  const v = /versionName\s+['"]([^'"]+)['"]/.exec(gradle)?.[1];
  if (!v) throw new Error("no versionName in apps/android/app/build.gradle");
  return v;
}

/** The program's own files, beside the page and package.json: all the packer may take from the build folder. */
export const programFiles = ["guard", "files", "cfg", "portable", "launch", "main", "preload"].map((name) => `${name}.js`);

export function prepare(): string {
  mkdirSync(buildDir, { recursive: true });
  for (const file of programFiles) strip(file.replace(/\.js$/, ".ts"));
  const pkg = {
    name: "md-companion",
    productName: "MD Companion",
    // The packer writes this as the program file's company; without it the file names Electron's maker.
    author: "MD Companion",
    version: appVersion(),
    private: true,
    main: "main.js",
    type: "module",
  };
  writeFileSync(resolve(buildDir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  build(resolve(buildDir, "www"));
  return buildDir;
}
