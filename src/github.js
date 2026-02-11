import { Octokit } from "@octokit/rest";

/**
 * index.js calls createPR({ owner, repo, base, head, title, body, githubToken })
 */
export async function createPR({ owner, repo, base, head, title, body, githubToken }) {
  if (!githubToken) throw new Error("Missing githubToken");
  if (!owner || !repo) throw new Error("Missing owner/repo for PR creation");
  if (!base) throw new Error("Missing base branch");
  if (!head) throw new Error("Missing head branch");

  const octokit = new Octokit({ auth: githubToken });

  const res = await octokit.pulls.create({
    owner,
    repo,
    title: title || "Automated PR",
    head,
    base,
    body: body || "",
  });

  return res.data.html_url;
}
