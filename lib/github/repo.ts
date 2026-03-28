import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import simpleGit from "simple-git";

import { getServerEnv } from "@/lib/env";
import type { RepoDigest } from "@/lib/qa/types";
import { dedupeArray } from "@/lib/qa/utils";

async function readMaybe(path: string) {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function listChildDirs(root: string, candidates: string[]) {
  const names: string[] = [];

  for (const candidate of candidates) {
    try {
      const entries = await readdir(join(root, candidate), { withFileTypes: true });
      names.push(
        ...entries
          .filter((entry) => entry.isDirectory())
          .map((entry) => `${candidate}/${entry.name}`)
      );
    } catch {
      continue;
    }
  }

  return dedupeArray(names).slice(0, 24);
}

function detectPackageManager(lockFiles: Record<string, boolean>) {
  if (lockFiles["pnpm-lock.yaml"]) {
    return "pnpm";
  }

  if (lockFiles["yarn.lock"]) {
    return "yarn";
  }

  if (lockFiles["package-lock.json"]) {
    return "npm";
  }

  return null;
}

export async function cloneAndDigestRepo(githubUrl: string) {
  const env = getServerEnv();
  const worktree = await mkdtemp(join(tmpdir(), "qfish-"));
  const repoPath = join(worktree, "repo");
  const git = simpleGit();

  const cloneUrl = env.GITHUB_TOKEN
    ? githubUrl.replace("https://", `https://${env.GITHUB_TOKEN}@`)
    : githubUrl;

  await git.clone(cloneUrl, repoPath, ["--depth", "1"]);

  const packageJsonRaw = await readMaybe(join(repoPath, "package.json"));
  const packageJson = packageJsonRaw ? (JSON.parse(packageJsonRaw) as Record<string, unknown>) : null;
  const readme =
    (await readMaybe(join(repoPath, "README.md"))) ??
    (await readMaybe(join(repoPath, "readme.md")));

  const routeHints = await listChildDirs(repoPath, ["app", "pages", "src/app", "src/pages"]);
  const componentHints = await listChildDirs(repoPath, [
    "components",
    "src/components",
    "ui",
    "src/ui"
  ]);

  const lockFileEntries = await readdir(repoPath).catch(() => []);
  const lockFiles = Object.fromEntries(lockFileEntries.map((name) => [name, true]));

  const digest: RepoDigest = {
    clonedPath: repoPath,
    componentHints,
    packageManager: detectPackageManager(lockFiles),
    packageName:
      packageJson && typeof packageJson.name === "string" ? packageJson.name : null,
    readmeExcerpt: readme?.slice(0, 2000) ?? null,
    routeHints,
    scripts:
      packageJson && typeof packageJson.scripts === "object" && packageJson.scripts
        ? Object.keys(packageJson.scripts as Record<string, unknown>).slice(0, 20)
        : []
  };

  return digest;
}

export async function cleanupRepoDigest(digest: RepoDigest | null) {
  if (!digest?.clonedPath) {
    return;
  }

  const worktreeRoot = digest.clonedPath.split("/repo")[0];
  await rm(worktreeRoot, { force: true, recursive: true });
}
