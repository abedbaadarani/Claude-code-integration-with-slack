import dotenv from "dotenv";
import { App, LogLevel } from "@slack/bolt";
import { prepareTicketBranch } from "./src/git.js";
import { createPR } from "./src/github.js";
import { getIssueByIdentifier } from "./src/linear.js";

// Load environment variables from .env
dotenv.config();

const { SLACK_BOT_TOKEN, SLACK_APP_TOKEN } = process.env;

if (!SLACK_BOT_TOKEN || !SLACK_APP_TOKEN) {
  console.error("Missing SLACK_BOT_TOKEN or SLACK_APP_TOKEN in environment.");
  process.exit(1);
}

// -------------------- Helpers --------------------

function parseTicket(text) {
  const lines = String(text || "").split(/\r?\n/);

  let title;
  let repo;
  let base;

  for (const line of lines) {
    const trimmed = line.trim();

    if (/^TICKET:/i.test(trimmed)) {
      title = trimmed.replace(/^TICKET:\s*/i, "").trim();
    } else if (/^Repo:/i.test(trimmed)) {
      repo = trimmed.replace(/^Repo:\s*/i, "").trim();
    } else if (/^Base:/i.test(trimmed)) {
      base = trimmed.replace(/^Base:\s*/i, "").trim();
    }
  }

  return {
    title,
    repo,
    base: base || "main",
    rawText: text,
  };
}

function isValidRepoFull(repoFull) {
  if (!repoFull || typeof repoFull !== "string") return false;
  if (repoFull.includes(" ")) return false;
  const parts = repoFull.split("/");
  return parts.length === 2 && parts[0].length > 0 && parts[1].length > 0;
}

// Normalize weird hyphen/dash characters to a standard "-"
function normalizeDashes(str) {
  return String(str || "").replace(/[‐-‒–—−]/g, "-");
}

// Extract text content from a Slack message object (text, attachments, blocks)
function extractTextFromMessage(message) {
  if (!message) return "";

  const extracted = [];

  function visit(node) {
    if (!node) return;

    if (typeof node === "string") {
      extracted.push(node);
      return;
    }

    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }

    if (typeof node === "object") {
      if (node.text) visit(node.text);

      if (node.title) visit(node.title);
      if (node.pretext) visit(node.pretext);
      if (node.fallback) visit(node.fallback);
      if (node.label) visit(node.label);
      if (node.value) visit(node.value);
      if (node.description) visit(node.description);

      if (node.elements) visit(node.elements);
      if (node.fields) visit(node.fields);
      if (node.attachments) visit(node.attachments);
      if (node.blocks) visit(node.blocks);
    }
  }

  if (message.text) visit(message.text);
  if (message.attachments) visit(message.attachments);
  if (message.blocks) visit(message.blocks);

  return extracted.join("\n").trim();
}

/**
 * Fetch the parent message of a thread reliably.
 */
async function getParentMessage(client, channel, threadTs) {
  try {
    const result = await client.conversations.replies({
      channel,
      ts: threadTs,
      inclusive: true,
      limit: 50,
    });

    const msgs = result?.messages || [];
    if (!msgs.length) return null;

    const exact = msgs.find((m) => m.ts === threadTs);
    if (exact) return exact;

    msgs.sort((a, b) => Number(a.ts) - Number(b.ts));
    return msgs[0] || null;
  } catch (error) {
    console.error("Error fetching parent message:", error);
    return null;
  }
}

async function processTicket(ticket, githubToken, onProgress) {
  if (onProgress) await onProgress("🧠 Running Claude…");

  const { owner, repo, baseBranch, branchName, hasChanges, summary, howTested } =
    await prepareTicketBranch(ticket);

  if (!hasChanges) {
    return { noChanges: true };
  }

  if (onProgress) await onProgress("🚀 Creating PR…");

  const prUrl = await createPR({
    owner,
    repo,
    base: baseBranch,
    head: branchName,
    title: ticket.title,
    body: ticket.rawText,
    githubToken,
  });

  return {
    noChanges: false,
    url: prUrl,
    summary,
    howTested,
  };
}

// -------------------- Slack App --------------------

const app = new App({
  token: SLACK_BOT_TOKEN,
  appToken: SLACK_APP_TOKEN,
  socketMode: true,
  logLevel: LogLevel.INFO,
});

app.event("app_mention", async ({ event, client, say }) => {
  try {
    const channel = event.channel;
    const threadTs = event.thread_ts;

    if (!threadTs) {
      await say({
        text: "⚠️ Use me inside the Linear ticket thread (reply to the Linear message).",
      });
      console.log("DEBUG: No thread_ts.");
      console.log("------ DEBUG END ------");
      return;
    }

    const githubToken = process.env.GITHUB_TOKEN;
    if (!githubToken) {
      await say({
        text: "❌ GITHUB_TOKEN is not configured. Add it to your .env and restart the bot.",
        thread_ts: threadTs,
      });
      console.log("DEBUG: Missing GITHUB_TOKEN.");
      console.log("------ DEBUG END ------");
      return;
    }

    // 1) Get parent message
    const parentMsg = await getParentMessage(client, channel, threadTs);
    if (!parentMsg) {
      await say({
        text: "❌ I couldn't fetch the parent message of this thread.",
        thread_ts: threadTs,
      });
      return;
    }

    // 2) Extract text
    const parentTextRaw = extractTextFromMessage(parentMsg);
    // Normalize weird dashes
    const parentText = normalizeDashes(parentTextRaw);

    // Regex for Linear ID (e.g. ABE-123)
    const issueIdRegex = /\b([A-Za-z]+-\d+)\b/;
    const idMatch = parentText.match(issueIdRegex);

    if (!idMatch) {
      // If we still can't find it, user might need to add it manually or check formatting
      await say({
        text:
          "❌ Could not find a Linear issue identifier (e.g. ABE-6) in the parent message.\n" +
          "Make sure you are replying in the Linear ticket notification thread.",
        thread_ts: threadTs,
      });
      return;
    }

    const identifier = idMatch[1];

    await say({
      text: `✅ Found ticket *${identifier}*. Fetching full Linear details…`,
      thread_ts: threadTs,
    });

    // 3) Fetch from Linear API
    let issue;
    try {
      issue = await getIssueByIdentifier(identifier);
    } catch (err) {
      console.error("Linear API error:", err);
      await say({
        text: `❌ Failed to fetch issue ${identifier} from Linear API: ${err?.message || err}`,
        thread_ts: threadTs,
      });
      return;
    }

    // 4) Parse repo/base from Linear issue description
    const combinedText = `TICKET: ${issue.title}\n${issue.description || ""}`;
    const ticket = parseTicket(combinedText);
    ticket.identifier = identifier;
    ticket.url = issue.url;

    if (!ticket.title || !ticket.repo) {
      await say({
        text:
          `❌ Issue fetched (${identifier}) but could not find 'Repo: owner/repo' in the description.\n\n` +
          `Please add:\nRepo: abedbaadarani/testrepo\nBase: main`,
        thread_ts: threadTs,
      });
      return;
    }

    if (!isValidRepoFull(ticket.repo)) {
      await say({
        text: `❌ Invalid repo format: "${ticket.repo}". It must be "owner/repo".`,
        thread_ts: threadTs,
      });
      return;
    }

    // 5) Run Claude + PR
    const result = await processTicket(ticket, githubToken, async (msg) => {
      await say({ text: msg, thread_ts: threadTs });
    });

    if (result.noChanges) {
      await say({
        text: "⚠️ No changes were made; PR was not created.",
        thread_ts: threadTs,
      });
      return;
    }

    const summaryBullets = result.summary
      ? result.summary
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => `• ${l.replace(/^[-*]\s*/, "")}`)
        .join("\n")
      : "• No summary provided.";

    await say({
      text:
        `✅ PR created: ${result.url}\n\n` +
        `*Summary:*\n${summaryBullets}\n\n` +
        `*How Tested:*\n${result.howTested || "No information provided."}`,
      thread_ts: threadTs,
    });
  } catch (error) {
    console.error("Mention flow failed:", error);
    await say({
      text: `❌ Failed: ${error?.message || "Unknown error"}`,
      thread_ts: event.thread_ts || event.ts,
    });
  }
});

// Start the app
(async () => {
  try {
    await app.start();
    console.log("⚡️ Slack app is running in socket mode!");
  } catch (error) {
    console.error("Failed to start Slack app:", error);
    process.exit(1);
  }
})();
