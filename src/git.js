import { execSync } from "child_process";
import fs from "fs";
import path from "path";

function run(cmd, cwd) {
  return execSync(cmd, { cwd, stdio: "inherit" });
}

function safeSlug(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

export function repoDir(workspacesRoot, repoFull) {
  const repoName = repoFull.split("/")[1];
  if (!repoName) throw new Error(`Invalid repo: ${repoFull}`);
  return path.join(workspacesRoot, repoName);
}

export function cloneOrFetchRepo(repoFull, dir) {
  if (!fs.existsSync(dir)) {
    run(`git clone https://github.com/${repoFull}.git "${dir}"`, process.cwd());
  } else {
    run(`git fetch --all`, dir);
  }
}

export function checkoutBaseAndPull(dir, base) {
  run(`git checkout ${base}`, dir);
  run(`git pull`, dir);
}

export function createBranch(dir, branch) {
  run(`git checkout -b ${branch}`, dir);
}

import { runClaude } from "./anthropic.js";

/**
 * Parses the response from Claude and applies changes
 */
function processClaudeResponse(dir, responseText) {
  // Extract SUMMARY
  const summaryMatch = responseText.match(/SUMMARY:\s*([\s\S]*?)(?=(HOW_TESTED:|FILE_CHANGES:|$))/i);
  const summary = summaryMatch ? summaryMatch[1].trim() : "No summary provided.";

  // Extract HOW_TESTED
  const testedMatch = responseText.match(/HOW_TESTED:\s*([\s\S]*?)(?=(FILE_CHANGES:|SUMMARY:|$))/i);
  const howTested = testedMatch ? testedMatch[1].trim() : "No testing verification provided.";

  // Extract FILE_CHANGES
  // We look for FILE_CHANGES: section, then parse individual files
  // Format expectation:
  // FILE_CHANGES:
  // FILE: path/to/file.js
  // <content>
  // END_FILE

  const fileChangesSectionMatch = responseText.match(/FILE_CHANGES:\s*([\s\S]*)$/i);
  if (fileChangesSectionMatch) {
    const fileChangesContent = fileChangesSectionMatch[1];

    // Regex to find blocks of FILE: ... END_FILE
    // Note: [\s\S]*? is non-greedy, so it stops at the first END_FILE
    const fileRegex = /FILE:\s*(.+?)\s*\n([\s\S]*?)\nEND_FILE/gi;

    let match;
    while ((match = fileRegex.exec(fileChangesContent)) !== null) {
      const filePathRelative = match[1].trim();
      const fileContent = match[2];

      const absolutePath = path.join(dir, filePathRelative);

      // Ensure directory exists
      ensureDir(path.dirname(absolutePath));

      console.log(`Writing file: ${filePathRelative}`);
      fs.writeFileSync(absolutePath, fileContent);
    }
  } else {
    console.log("No FILE_CHANGES section found in Claude response.");
  }

  return { summary, howTested };
}

export function hasStagedChanges(dir) {
  try {
    execSync(`git diff --cached --quiet`, { cwd: dir });
    return false;
  } catch {
    return true;
  }
}

export function commitAndPush(dir, message, branch) {
  try {
    // Add all changes including untracked, but excluding ignores
    run(`git add -A`, dir);

    if (!hasStagedChanges(dir)) return false;

    run(`git commit -m "${String(message).replace(/"/g, '\\"')}"`, dir);
    run(`git push -u origin ${branch}`, dir);
    return true;
  } catch (err) {
    console.error("Commit/Push failed:", err);
    throw err;
  }
}

/**
 * This is what index.js expects.
 * It prepares the repo, creates a branch, runs Claude API, commits & pushes.
 * Returns info needed to open a PR.
 */
export async function prepareTicketBranch(ticket) {
  console.log(`Preparing ticket branch for: ${ticket.title}`);

  // ticket.repo = "owner/repo"
  const [owner, repo] = ticket.repo.split("/");
  if (!owner || !repo) throw new Error(`Invalid repo: ${ticket.repo}`);

  const workspacesRoot = path.join(process.cwd(), "workspaces");
  ensureDir(workspacesRoot);

  const dir = repoDir(workspacesRoot, ticket.repo);

  if (!fs.existsSync(dir)) {
    console.log(`Cloning ${ticket.repo}...`);
    cloneOrFetchRepo(ticket.repo, dir);
  } else {
    console.log(`Fetching latest for ${ticket.repo}...`);
    cloneOrFetchRepo(ticket.repo, dir); // this does fetch if exists
  }

  console.log(`Checking out base branch: ${ticket.base}...`);
  checkoutBaseAndPull(dir, ticket.base);

  const branchName = `ticket/${Date.now()}-${safeSlug(ticket.title)}`;
  console.log(`Creating branch: ${branchName}...`);
  createBranch(dir, branchName);

  // Construct Prompt
  console.log("Constructing prompt...");
  const prompt = [
    `Ticket Title: ${ticket.title}`,
    ticket.identifier ? `Identifier: ${ticket.identifier}` : "",
    ticket.url ? `URL: ${ticket.url}` : "",
    "",
    "Description:",
    ticket.rawText || ticket.description || "No description provided.",
    "",
    "Instructions:",
    "1. Implement the feature described above.",
    "2. Keep changes minimal and focused.",
    "3. Add tests if possible.",
    "4. Return the FULL CONTENT of any modified or new files.",
    "",
    "Output Format:",
    "You MUST output the following sections:",
    "",
    "SUMMARY:",
    "<short summary of what changed>",
    "",
    "HOW_TESTED:",
    "<how you tested the changes (or how they should be tested)>",
    "",
    "FILE_CHANGES:",
    "For each file you modify or create, use this exact format:",
    "FILE: <path/to/file>",
    "<full file content>",
    "END_FILE",
    "",
    "Example:",
    "FILE: src/utils.js",
    "console.log('hello');",
    "END_FILE"
  ].join("\n");

  // Run Claude API
  let summary = "", howTested = "";
  try {
    console.log("Calling Anthropic API...");
    const responseText = await runClaude(prompt);

    console.log("Processing Claude response...");
    const parsed = processClaudeResponse(dir, responseText);
    summary = parsed.summary;
    howTested = parsed.howTested;


  } catch (err) {
    console.error("Failed to run Claude API or process response:", err);
    throw err;
  }

  // Commit & Push
  console.log("Committing and pushing changes...");
  const hasChanges = commitAndPush(dir, `Ticket: ${ticket.title}`, branchName);

  return {
    owner,
    repo,
    baseBranch: ticket.base,
    branchName,
    hasChanges,
    summary,
    howTested
  };
}
