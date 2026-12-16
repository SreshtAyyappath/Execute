import { packager } from "@electron/packager";
import { copyFile, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const [platform = process.platform, arch = process.arch] =
  process.argv.slice(2);
const manifest = JSON.parse(await readFile("package.json", "utf8"));
const dir = await mkdtemp(join(tmpdir(), "execute-package-"));
try {
  for (const file of ["icon.png", "main.cjs", "origin.cjs"])
    await copyFile(file, join(dir, file));
  const { name, productName, version, main } = manifest;
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name, productName, version, main }),
  );
  const output = await packager({
    dir,
    platform,
    arch,
    name: productName,
    appBundleId: "app.execute.desktop",
    executableName: platform === "linux" ? "execute" : "Execute",
    icon: join(process.cwd(), "icon"),
    electronVersion: manifest.devDependencies.electron,
    out: "dist",
    overwrite: true,
    asar: true,
    prune: false,
  });
  console.log(output);
} finally {
  await rm(dir, { recursive: true, force: true });
}
