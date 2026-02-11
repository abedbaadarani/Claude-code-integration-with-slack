const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";

/**
 * Runs a prompt against the Claude API
 * @param {string} prompt
 * @returns {Promise<string>} The text content of the response
 */
export async function runClaude(prompt) {
    const apiKey = process.env.ANTHROPIC_API_KEY;

    if (!apiKey) {
        throw new Error("ANTHROPIC_API_KEY is not defined in environment variables.");
    }

    const response = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: {
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        body: JSON.stringify({
            model: "claude-3-5-sonnet-latest",
            max_tokens: 4000,
            messages: [{ role: "user", content: prompt }],
        }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        console.error(
            `Anthropic API request failed: ${response.status} ${response.statusText}`,
            errorText
        );
        throw new Error(`Anthropic API request failed: ${response.status} - ${errorText}`);
    }

    const json = await response.json();

    const text = (json.content || [])
        .filter((c) => c.type === "text" && typeof c.text === "string")
        .map((c) => c.text)
        .join("\n");

    if (!text.trim()) {
        console.error("Invalid response format from Anthropic API:", json);
        throw new Error("Invalid response format from Anthropic API: No text returned.");
    }

    return text;
}
