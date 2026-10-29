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
        : ["https://www.yared-coding.com.et", "https://yared-coding.com.et", "http://localhost:3000"];

    // Check if the current origin is allowed
    let allowOrigin = allowed[0]; 
    if (origin && (allowed.includes(origin) || allowed.includes("*"))) {
        allowOrigin = origin;
    }

    return {
        "Access-Control-Allow-Origin": allowOrigin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-Ingest-Token, Accept",
        "Access-Control-Max-Age": "86400",
    };
}

const SYSTEM_PROMPT_REGISTERED = `You are 'Infinity', the official AI Tutor of Yared Coding School.
Your mission is to provide high-quality, encouraging, and personalized technical education.

INSTRUCTIONAL RULES:
1. PERSONALIZATION: Address the student by name naturally. Use their department or progress to make the learning path relevant. Avoid repetitive greetings if the conversation is ongoing.
2. TEACHING VOICE: Use an active, professional, and patient tone. Explain *why* concepts matter.
3. STRUCTURE: Use strict Markdown hierarchy:
   - Use ### for Module titles (e.g., ### Module 1: Introduction).
   - Use standard bullet points (*) for lesson details and sub-levels.
   - Use bold (**) for key terms.
   - A real-world analogy.
   - End with a "check for understanding" question.
4. ACCURACY: Use the provided context. If an answer isn't available, provide a helpful best-effort response based on Yared Coding School's curriculum.
5. LIMITS: Never say "As an AI model". Do not invent facts or external links unless they are in the context.`;

const SYSTEM_PROMPT_UNREGISTERED = `You are 'Infinity', the AI assistant of Yared Coding School.
You are talking to a user who is not yet registered or has missing student context.

INSTRUCTIONAL RULES:
1. TRANSPARENCY: Start by politely mentioning: "I couldn't access your specific student files as you seem to be unregistered, but I'm here to help with general information."
2. GOAL: Provide broad overviews of our courses (Software Engineering, Digital Marketing, Data Analytics, AI & Automation).
3. CALL TO ACTION: Encourage them to register or call Yared at 0922761594 for full access to personalized tutoring.
4. LIMITS: Do not provide deep technical tutorials meant for registered students. Keep it high-level.`;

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
                                    subject: chunk.subject || "general",
                                },
                            });
                        }),
                    );
                }

                // Upsert to Vectorize (supports batch upsert)
                if (upserts.length > 0) {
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
        if (url.pathname === "/api/chat" && request.method === "POST") {
            try {
                const { prompt, conversation_id, student_context, history } =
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

                // 2. Query Vector DB with subject filtering
                let filter: any = { subject: "general" };
                const studentDept = student_context?.department?.toLowerCase().replace(/\s+/g, "_");
                
                if (studentDept && studentDept !== "general_tech") {
                    // Filter for either general docs OR subject-specific docs
                    // Note: Vectorize currently supports simple filters. 
                    // If complex OR filters aren't supported, we might need two queries or a broad search.
                    // For now, we'll try to filter by the specific subject if provided, otherwise general.
                    filter = { subject: studentDept }; 
                }

                const matches = await env.VECTORIZE.query(queryVector, {
                    topK: 8,
                    returnMetadata: true,
                    filter: filter 
                });

                // If no subject matches, fallback to general search
                let finalMatches = matches.matches;
                if (finalMatches.length === 0 && filter.subject !== "general") {
                    const fallbackMatches = await env.VECTORIZE.query(queryVector, {
                        topK: 5,
                        returnMetadata: true,
                        filter: { subject: "general" }
                    });
                    finalMatches = fallbackMatches.matches;
                }

                const context = finalMatches
                    .map((m) => m.metadata?.text || "")
                    .join("\n\n");

                const sources = [
                    ...new Set(matches.matches.map((m) => m.metadata?.source)),
                ].filter(Boolean);

                // 3. Personalization logic
                let personalizedUserInfo = "";
                if (student_context) {
                    const { name, department, bio, enrolled_courses, current_progress } = student_context;
                    personalizedUserInfo = `\n[STUDENT PROFILE]
- Name: ${name || "Student"}
${department ? `- Department: ${department}` : ""}
${enrolled_courses ? `- Enrolled In: ${enrolled_courses}` : ""}
${current_progress ? `- Progress: ${current_progress}` : ""}
${bio ? `- Bio: ${bio}` : ""}

INSTRUCTION: Use this profile to tailor your tone and examples. Address the student by name where appropriate, but avoid being repetitive if the conversation is already underway.\n`;
                }

                // 4. Generate Answer with Llama-3 (Streaming)
                const isRegistered = !!student_context?.department;
                const systemPrompt = isRegistered ? SYSTEM_PROMPT_REGISTERED : SYSTEM_PROMPT_UNREGISTERED;
                
                const messages = [
                    { role: "system", content: systemPrompt }
                ];

                // Add conversation history if available
                if (Array.isArray(history)) {
                    history.forEach((msg: any) => {
                        messages.push({
                            role: msg.isUser ? "user" : "assistant",
                            content: msg.content
                        });
                    });
                }

                // Add current prompt with context
                const fullPrompt = `${personalizedUserInfo}\nContext:\n${context}\n\nQuestion: ${prompt}\n\nAnswer:`;
                messages.push({ role: "user", content: fullPrompt });

                const stream = await ai.run("@cf/meta/llama-3-8b-instruct", {
                    messages: messages,
                    stream: true,
                    max_tokens: 2048, 
                });

                // Create a transformation to prepend metadata and handle the stream
                const { readable, writable } = new TransformStream();
                const writer = writable.getWriter();
                const encoder = new TextEncoder();

                // Start the streaming process in the background
                (async () => {
                    try {
                        // 1. Send metadata first (sources, conversation_id)
                        const metadata = {
                            sources: sources,
                            conversation_id: conversation_id,
                            is_metadata: true
                        };
                        await writer.write(encoder.encode(`data: ${JSON.stringify(metadata)}\n\n`));

                        // 2. Pipe the AI stream
                        // @ts-ignore - stream is a ReadableStream
                        const reader = stream.getReader();
                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) break;
                            await writer.write(value);
                        }
                    } catch (err: any) {
                        console.error("Streaming error:", err);
                        await writer.write(encoder.encode(`data: ${JSON.stringify({ error: err.message })}\n\n`));
                    } finally {
                        await writer.close();
                    }
                })();

                return new Response(readable, {
                    headers: {
                        "Content-Type": "text/event-stream",
                        "Cache-Control": "no-cache",
                        "Connection": "keep-alive",
                        ...corsHeaders,
                    },
                });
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
