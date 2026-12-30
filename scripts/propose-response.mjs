import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { normalizeUrl } from "../.respondo/src/normalize-url.js";
import { validateRecord } from "../.respondo/src/validate-record.js";

const execFileAsync = promisify(execFile);
const PROPOSAL_MARKER = "<!-- respondo-response-proposal:v1 -->";

function postMetadataSignature(post) {
  return JSON.stringify([
    post.title,
    post.author.name,
    normalizeUrl(post.author.url),
    post.contentType,
  ]);
}

export function parseProposalBody(body) {
  if (typeof body !== "string" || !body.startsWith(`${PROPOSAL_MARKER}\n`)) {
    throw new Error("The issue does not contain a Respondo response proposal.");
  }
  try {
    return JSON.parse(body.slice(PROPOSAL_MARKER.length).trim());
  } catch {
    throw new Error("The response proposal is not valid JSON.");
  }
}

async function listRecordFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => path.join(directory, entry.name))
    .sort();
}

async function readRecord(file) {
  let record;
  try {
    record = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw new Error(`${file}: could not read valid JSON (${error.message})`);
  }
  if (!record || path.basename(file) !== `${record.id}.json`) {
    throw new Error(`${file}: filename must match its record ID.`);
  }
  return record;
}

export async function validateResponseProposal(record, recordsRoot = process.cwd()) {
  if (record?.type !== "response") {
    throw new Error("Only response records can be submitted by this workflow.");
  }

  const recordIds = new Set();
  const relationships = new Set();
  const originalPosts = new Map();
  for (const directory of ["posts", "responses"]) {
    for (const file of await listRecordFiles(path.join(recordsRoot, "records", directory))) {
      const existing = await readRecord(file);
      const result = validateRecord(existing, { recordIds, relationships });
      if (result.errors.length > 0) {
        throw new Error(`${file}: ${result.errors.join("; ")}`);
      }
      recordIds.add(existing.id);
      if (result.relationshipKey) relationships.add(result.relationshipKey);
      const ownedPost =
        existing.type === "post" ? existing.post : existing.originalPost;
      const key = normalizeUrl(ownedPost.url);
      const previous = originalPosts.get(key);
      if (previous && postMetadataSignature(previous) !== postMetadataSignature(ownedPost)) {
        throw new Error(
          `The repository has conflicting original-post metadata for ${key}.`,
        );
      }
      if (!previous) {
        originalPosts.set(key, ownedPost);
      }
    }
  }

  const result = validateRecord(record, { recordIds, relationships });
  if (result.errors.length > 0) {
    throw new Error(result.errors.join("; "));
  }
  const original = originalPosts.get(normalizeUrl(record.originalPost.url));
  if (!original) {
    throw new Error(
      "The original post is not recorded in this repository. Submit the proposal to the post author's repository.",
    );
  }
  if (
    record.originalPost.title !== original.title ||
    record.originalPost.author.name !== original.author.name ||
    normalizeUrl(record.originalPost.author.url) !==
      normalizeUrl(original.author.url) ||
    record.originalPost.contentType !== original.contentType
  ) {
    throw new Error(
      "The original-post details no longer match this repository. Refresh the Respondo page and submit the proposal again.",
    );
  }
  return path.join("records", "responses", `${record.id}.json`);
}

async function githubRequest(repository, endpoint, { method = "GET", body } = {}) {
  const response = await fetch(`https://api.github.com/repos/${repository}${endpoint}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    if (response.status === 403 && method === "POST" && endpoint === "/pulls") {
      throw new Error(
        `GitHub refused to create the pull request. In Settings > Actions > General > Workflow permissions, enable "Allow GitHub Actions to create and approve pull requests": https://github.com/${repository}/settings/actions`,
      );
    }
    const details = await response.text();
    throw new Error(`GitHub API request failed (${response.status}): ${details}`);
  }
  return response.status === 204 ? null : response.json();
}

async function runGit(args) {
  await execFileAsync("git", args, { maxBuffer: 1024 * 1024 });
}

async function postIssueComment(repository, issueNumber, body) {
  await githubRequest(repository, `/issues/${issueNumber}/comments`, {
    method: "POST",
    body: { body },
  });
}

async function main() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const repository = process.env.GITHUB_REPOSITORY;
  if (!eventPath || !repository || !process.env.GITHUB_TOKEN) {
    throw new Error("Required GitHub Actions environment is not available.");
  }

  const event = JSON.parse(await readFile(eventPath, "utf8"));
  const issueNumber = event.issue?.number;
  if (!Number.isSafeInteger(issueNumber) || issueNumber < 1) {
    throw new Error("The issue number is invalid.");
  }

  try {
    const record = parseProposalBody(event.issue.body);
    const recordPath = await validateResponseProposal(record);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(record))
      .digest("hex")
      .slice(0, 12);
    const branch = `respondo/issue-${issueNumber}-${record.id}-${fingerprint}`;
    const existing = await githubRequest(
      repository,
      `/pulls?state=open&head=${encodeURIComponent(`${repository}:${branch}`)}`,
    );
    if (existing.length > 0) {
      await postIssueComment(
        repository,
        issueNumber,
        `A pull request for this proposal is already open: ${existing[0].html_url}`,
      );
      return;
    }

    const remoteBranch = await execFileAsync(
      "git",
      ["ls-remote", "--heads", "origin", `refs/heads/${branch}`],
      { maxBuffer: 1024 * 1024 },
    );
    if (!remoteBranch.stdout.trim()) {
      await mkdir(path.dirname(recordPath), { recursive: true });
      await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`, {
        flag: "wx",
      });
      await runGit(["config", "user.name", "github-actions[bot]"]);
      await runGit([
        "config",
        "user.email",
        "41898282+github-actions[bot]@users.noreply.github.com",
      ]);
      await runGit(["checkout", "-b", branch]);
      await execFileAsync(
        "node",
        [".respondo/src/index.js", "records/"],
        { maxBuffer: 1024 * 1024 },
      );
      await runGit(["add", "--", recordPath]);
      await runGit(["commit", "-m", `Propose response ${record.id}`]);
      await runGit(["push", "origin", branch]);
    }

    const repo = await githubRequest(repository, "");
    const pullRequest = await githubRequest(repository, "/pulls", {
      method: "POST",
      body: {
        title: `Respondo response: ${record.responsePost.title}`.slice(0, 250),
        head: branch,
        base: repo.default_branch,
        body:
          `Response proposal submitted in issue #${issueNumber}.\n\n` +
          "The post author approves this relationship by merging this pull request.",
      },
    });
    await postIssueComment(
      repository,
      issueNumber,
      `The response proposal is ready for the post author to review: ${pullRequest.html_url}`,
    );
    await githubRequest(repository, `/issues/${issueNumber}`, {
      method: "PATCH",
      body: { state: "closed", state_reason: "completed" },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The proposal could not be processed.";
    try {
      await postIssueComment(
        repository,
        issueNumber,
        `Respondo could not prepare a pull request: ${message}\n\n` +
          "Please correct the proposal or contact the repository owner for help.",
      );
    } catch (commentError) {
      console.error("Could not comment on the proposal issue:", commentError);
    }
    throw error;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
