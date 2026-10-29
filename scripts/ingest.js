const fs = require("fs");
const path = require("path");
const readline = require("readline");

// Load .env file
require("dotenv").config({ path: path.join(__dirname, "../.env") });

// CONFIG
const WORKER_URL = process.argv[2] || "http://localhost:8787";
const FILE_PATH = path.join(__dirname, "../chunks.jsonl");
const INGEST_TOKEN = process.env.INGEST_TOKEN;

async function ingest() {
    if (!INGEST_TOKEN) {
        console.error("Error: INGEST_TOKEN environment variable is not set.");
        process.exit(1);
    }

    console.log(`Reading chunks from ${FILE_PATH}...`);
    console.log(`Targeting Worker: ${WORKER_URL}`);

    const fileStream = fs.createReadStream(FILE_PATH);
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity,
    });

    let chunks = [];
    let totalProcessed = 0;

    for await (const line of rl) {
        if (!line.trim()) continue;
        try {
            const chunk = JSON.parse(line);
            chunks.push(chunk);
        } catch (e) {
            console.error("Skipping invalid JSON line:", line);
        }
    }

    console.log(`Loaded ${chunks.length} chunks. Sending in batches of 50...`);

    const BATCH_SIZE = 50;
    for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
        const batch = chunks.slice(i, i + BATCH_SIZE);

        try {
            const response = await fetch(`${WORKER_URL}/ingest`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Ingest-Token": INGEST_TOKEN,
                },
                body: JSON.stringify({ chunks: batch }),
            });

            if (!response.ok) {
                const txt = await response.text();
                throw new Error(`Worker returned ${response.status}: ${txt}`);
            }

            const res = await response.json();
            console.log(
                `[${i}/${chunks.length}] Success: ${res.count} chunks indexed.`,
            );
        } catch (e) {
            console.error(`[${i}/${chunks.length}] Failed:`, e.message);
        }
    }

    console.log("Ingestion complete!");
}

ingest().catch(console.error);
