import dotenv from "dotenv";

dotenv.config();

const LINEAR_API_URL = "https://api.linear.app/graphql";

/**
 * Fetch a Linear issue by its identifier (e.g. "ABE-5").
 * @param {string} identifier
 * @returns {Promise<{id: string, identifier: string, title: string, description: string, url: string}>}
 */
export async function getIssueByIdentifier(identifier) {
    const apiKey = process.env.LINEAR_API_KEY;

    if (!apiKey) {
        throw new Error("LINEAR_API_KEY is not defined in environment variables.");
    }

    const query = `
    query getIssue($identifier: String!) {
      issue(id: $identifier) {
        id
        identifier
        title
        description
        url
      }
    }
  `;

    // Provide a clear user-agent or similar if needed, but standard fetch works.
    const response = await fetch(LINEAR_API_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: apiKey,
        },
        body: JSON.stringify({
            query,
            variables: { identifier },
        }),
    });

    if (!response.ok) {
        const text = await response.text();
        console.error(`Linear API request failed: ${response.status} ${response.statusText}`, text);
        throw new Error(`Linear API request failed: ${response.status}`);
    }

    const json = await response.json();

    if (json.errors) {
        // If issue is not found, Linear might return null for data.issue or an error.
        // Usually invalid ID returns null data.issue.
        // Errors array implies malformed query or auth issues.
        const errorMsg = json.errors.map((e) => e.message).join(", ");
        console.error("Linear GraphQL errors:", errorMsg);
        throw new Error(`Linear API error: ${errorMsg}`);
    }

    const issue = json.data?.issue;

    if (!issue) {
        console.warn(`Linear issue not found for identifier: ${identifier}`);
        throw new Error(`Linear issue not found: ${identifier}`);
    }

    return {
        id: issue.id,
        identifier: issue.identifier,
        title: issue.title,
        description: issue.description,
        url: issue.url,
    };
}
