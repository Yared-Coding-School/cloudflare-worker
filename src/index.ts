import { Ai } from "@cloudflare/ai";
import { VectorizeIndex } from "@cloudflare/workers-types";

export interface Env {
    AI: any;
    VECTORIZE: VectorizeIndex;
    INGEST_TOKEN: string;
    ALLOWED_ORIGINS: string; // Comma-separated string of origins
}

// CORS Helper
function getCorsHeaders(request: Request, env: Env) {
    const origin = request.headers.get("Origin");

    // Parse allowed origins from environment variable
    const allowed = env.ALLOWED_ORIGINS
        ? env.ALLOWED_ORIGINS.split(",").map((o) => o.trim())
        : ["https://www.yared-coding.com.et"];

    // If origin is allowed, echo it back. Otherwise default to the main domain
    const allowOrigin =
        origin && allowed.includes(origin) ? origin : allowed[0];

    return {
        "Access-Control-Allow-Origin": allowOrigin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Ingest-Token",
    };
}

const SYSTEM_PROMPT = `You are a helpful tutor called 'Hode', designed and developed by Yared, for students in Yared Coding School.
A school owned by Yared Kebede that teaches Digital Marketing, Software Engineering, Data Analytics, AI and Automations.
Use the context below to answer the question. If the answer is not contained there, make a short best-effort answer.
Do not invent facts.`;

export default {
    async fetch(request: Request, env: Env) {
        const corsHeaders = getCorsHeaders(request, env);

        // Handle CORS preflight
        if (request.method === "OPTIONS") {
            return new Response(null, { headers: corsHeaders });
        }

        const url = new URL(request.url);

        // ================== INGEST ENDPOINT ==================
        if (url.pathname === "/ingest" && request.method === "POST") {
            try {
                // Security Check: Verify Ingest Token
                const token = request.headers.get("X-Ingest-Token");
                if (!env.INGEST_TOKEN || token !== env.INGEST_TOKEN) {
                    return new Response("Unauthorized", {
                        status: 401,
                        headers: corsHeaders,
                    });
                }

                const { chunks } = (await request.json()) as { chunks: any[] };
                if (!chunks || !Array.isArray(chunks)) {
                    return new Response("Invalid chunks", { status: 400 });
                }

                const ai = new Ai(env.AI);
                const upserts: any[] = [];

                // Process in batches of 10 to avoid hitting limits
                for (let i = 0; i < chunks.length; i += 10) {
                    const batch = chunks.slice(i, i + 10);
                    await Promise.all(
                        batch.map(async (chunk) => {
                            const { data } = await ai.run(
                                "@cf/baai/bge-base-en-v1.5",
                                { text: chunk.text },
                            );
                            upserts.push({
                                id: chunk.id,
                                values: data[0],
                                metadata: {
                                    text: chunk.text,
                                    source: chunk.source,
                                },
                            });
                        }),
                    );
                }

                // Upsert to Vectorize (supports batch upsert)
                if (upserts.length > 0) {
                    // Vectorize upsert limit is usually 1000 vectors per call, we are safe here
                    await env.VECTORIZE.upsert(upserts);
                }

                return new Response(JSON.stringify({ count: upserts.length }), {
                    headers: corsHeaders,
                });
            } catch (e: any) {
                return new Response(e.message, {
                    status: 500,
                    headers: corsHeaders,
                });
            }
        }

        // ================== CHAT ENDPOINT ==================
        if (url.pathname === "/api/chat" || request.method === "POST") {
            try {
                const { prompt, conversation_id } =
                    (await request.json()) as any;
                if (!prompt) {
                    return new Response("Missing prompt", {
                        status: 400,
                        headers: corsHeaders,
                    });
                }

                // 1. Generate Embedding
                const ai = new Ai(env.AI);
                const embeddingResponse = await ai.run(
                    "@cf/baai/bge-base-en-v1.5",
                    {
                        text: prompt,
                    },
                );
                const queryVector = embeddingResponse.data[0];

                // 2. Query Vector DB
                const matches = await env.VECTORIZE.query(queryVector, {
                    topK: 5,
                    returnMetadata: true,
                });

                const context = matches.matches
                    .map((m) => m.metadata?.text || "")
                    .join("\n\n");

                // 3. Generate Answer with Llama-3
                const fullPrompt = `Context:\n${context}\n\nQuestion: ${prompt}\n\nAnswer:`;

                const response = await ai.run("@cf/meta/llama-3-8b-instruct", {
                    messages: [
                        { role: "system", content: SYSTEM_PROMPT },
                        { role: "user", content: fullPrompt },
                    ],
                });

                return new Response(
                    JSON.stringify({
                        answer: response.response,
                        conversation_id: conversation_id,
                    }),
                    {
                        headers: {
                            "Content-Type": "application/json",
                            ...corsHeaders,
                        },
                    },
                );
            } catch (e: any) {
                return new Response(JSON.stringify({ error: e.message }), {
                    status: 500,
                    headers: corsHeaders,
                });
            }
        }

        return new Response("Not Found", { status: 404, headers: corsHeaders });
    },
};
