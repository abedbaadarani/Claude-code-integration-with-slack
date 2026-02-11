# Slack Claude PR Bot

Automated PR creation from Linear tickets using Slack and Claude Code.

## 🚀 Setup Guide

### 1. Slack App Setup
1. Create a new App at [api.slack.com/apps](https://api.slack.com/apps).
2. **Socket Mode**: Enable Socket Mode in the "Socket Mode" sidebar.
   - Generate an App-level Token (`xapp-...`) with `connections:write` scope.
   - Save this as `SLACK_APP_TOKEN` in your `.env`.
3. **Event Subscriptions**:
   - Enable Events.
   - Subscribe to Bot Events: `app_mention`.
4. **OAuth & Permissions**:
   - Add the following **Bot Token Scopes**:
     - `app_mentions:read`: To see when users mention the bot.
     - `chat:write`: To post replies.
     - `channels:history`: To read messages in public channels (needed to find the Linear ticket in threads).
     - `groups:history`: To read messages in private channels/groups.
     - `im:history`: To read messages in DMs.
     - `mpim:history`: To read messages in Group DMs.
   - Install the App to your Workspace.
   - Copy the **Bot User OAuth Token** (`xoxb-...`) and save as `SLACK_BOT_TOKEN` in `.env`.

### 2. Linear Setup
1. Go to [Linear API settings](https://linear.app/settings/api).
2. Create a **Personal API Key**.
3. Copy the key and save as `LINEAR_API_KEY` in `.env`.
4. **Important**: Update your Linear Issue Template (Settings -> Team -> Templates) to include the target Repo and Base branch in the description (or manually add it to tickets):
   ```
   Repo: owner/repo-name
   Base: main
   ```
   *Note: `Base:` is optional and defaults to `main`.*

### 3. GitHub Setup
1. Create a **Personal Access Token (PAT)** at [GitHub Settings](https://github.com/settings/tokens).
   - Use **Fine-grained tokens** for better security.
   - Select the repository you want the bot to access.
   - Grant **Repository permissions**:
     - `Contents`: Read and write (to push code).
     - `Pull requests`: Read and write (to create PRs).
2. Copy the token (`github_pat_...`) and save as `GITHUB_TOKEN` in `.env`.

### 4. Anthropic Setup
1. Get an API Key from [console.anthropic.com](https://console.anthropic.com/).
2. Add `ANTHROPIC_API_KEY` to your `.env` file.

---

## 🛠 Usage

1. **Start the Bot**:
   ```bash
   npm install
   cp .env.example .env # Fill in your values
   npm start
   ```

2. **Trigger in Slack**:
   - Go to a Slack channel where the Linear integration posts new issues.
   - In the thread of a Linear issue notification, reply:
     ```
     @claude-pr-bot solve this
     ```
   - The bot will:
     1.  Identify the Linear ticket from the thread.
     2.  Fetch full details from Linear API.
     3.  Clone the repo specified in the ticket description.
     4.  Run Claude Code to implement the changes.
     5.  Push a new branch and open a PR.
     6.  Reply with the PR link and a summary.

---

## ❓ Troubleshooting

| Issue | Solution |
|-------|----------|
| **"❌ I couldn't find the Linear ticket message"** | Ensure you are replying in the **thread** of the message posted by the Linear app. If the bot is not in a private channel, invite it (`/invite @claude-pr-bot`). |
| **"❌ Issue fetched but could not find 'Repo'..."** | The Linear ticket description must contain `Repo: owner/repo`. Update the ticket in Linear and try again. |
| **"❌ Failed: not_in_channel"** | Invite the bot to the channel (`/invite @botname`). |
| **"Claude Code failed"** | Ensure `claude` is installed and you have run `claude login` on the machine running the bot. Check logs for stderr output. |
| **"⚠️ No changes were made"** | Claude Code ran but didn't modify any files. Check the ticket description—it might be too vague or the task was already done. |
| **Git auth / Push failed** | Ensure `GITHUB_TOKEN` has `Contents: Read & Write` permissions for the repo. |
| **Bot doesn't respond** | Check if Socket Mode is enabled in Slack App settings. Restart the bot. |

