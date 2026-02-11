import dotenv from "dotenv";
import { getIssueByIdentifier } from "./src/linear.js";

dotenv.config();

const identifier = process.argv[2] || "ABE-5";

console.log(`Testing Linear API for identifier: ${identifier}`);

try {
    const issue = await getIssueByIdentifier(identifier);
    console.log("✅ Successfully fetched issue:");
    console.log(JSON.stringify(issue, null, 2));
} catch (error) {
    console.error("❌ Failed to fetch issue:");
    console.error(error.message);
    process.exit(1);
}
