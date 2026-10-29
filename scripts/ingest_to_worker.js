const fs = require('fs');
const readline = require('readline');

const API_URL = "https://dm-ai-tutor-worker.yared-coding.workers.dev/ingest";
const TOKEN = "yared_tutor_secret_2024";

async function ingest() {
    const fileStream = fs.createReadStream('chunks.jsonl');
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    let chunks = [];
    for await (const line of rl) {
        if (line.trim()) {
            chunks.push(JSON.parse(line));
        }
    }

    console.log(`Read ${chunks.length} chunks. Sending in batches...`);

    // The worker processes in batches of 10 internally, but we should also batch our requests
    // to avoid payload size limits.
    const BATCH_SIZE = 50; 
    for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
        const batch = chunks.slice(i, i + BATCH_SIZE);
        console.log(`Sending batch ${i / BATCH_SIZE + 1}...`);
        
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Ingest-Token': TOKEN
            },
            body: JSON.stringify({ chunks: batch })
        });

        if (!response.ok) {
            const err = await response.text();
            console.error(`Batch failed: ${response.status} ${err}`);
        } else {
            const res = await response.json();
            console.log(`Successfully ingested batch. Count: ${res.count}`);
        }
    }
}

ingest().catch(console.error);
