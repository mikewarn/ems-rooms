// Run a tools/ script in Blender, headless, on the Mac or on Windows (npm run level / assets).
//   node tools/blender.mjs tools/make_level.py [-- ARGS]
// Blender: $BLENDER if set, else its usual install on this system (the newest version on Windows), else `blender`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  if (process.platform === "darwin") {
    const mac = "/Applications/Blender.app/Contents/MacOS/Blender";
    if (existsSync(mac)) return mac;
  }
  if (process.platform === "win32") {
    const root = join(process.env.ProgramFiles || "C:\\Program Files", "Blender Foundation");
    if (existsSync(root)) {
      const versions = readdirSync(root)
        .filter((d) => existsSync(join(root, d, "blender.exe")))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      if (versions.length) return join(root, versions[versions.length - 1], "blender.exe");
    }
  }
  return "blender";
}

const [script, ...rest] = process.argv.slice(2);
if (!script) {
  console.error("usage: node tools/blender.mjs SCRIPT.py [-- ARGS]");
  process.exit(2);
}
const blender = findBlender();
const run = spawnSync(blender, ["-b", "--factory-startup", "--python-exit-code", "1", "-P", script, ...rest],
  { stdio: "inherit" });
if (run.error) {
  console.error(`Couldn't run Blender (${blender}): ${run.error.message}. Set BLENDER to its path.`);
  process.exit(1);
}
process.exit(run.status ?? 1);
