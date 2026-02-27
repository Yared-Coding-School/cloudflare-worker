<div align="center">
  <img src="https://www.yared-coding.com.et/_next/image?url=https%3A%2F%2Fres.cloudinary.com%2Fdlomcic7f%2Fimage%2Fupload%2Fv1760518779%2Flogo_d2e0fw.png&w=256&q=75" alt="Yared Coding School Logo" width="200"/>

# DM AI Tutor

### Edge-Native RAG Backend for Yared Coding School

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![Llama 3](https://img.shields.io/badge/Model-Llama--3-blue?style=for-the-badge)](https://www.meta.ai/)
[![Status](https://img.shields.io/badge/Status-Production--Ready-brightgreen?style=for-the-badge)]()

</div>

---

## 📖 Overview

This repository contains the serverless RAG (Retrieval-Augmented Generation) backend for the **DM AI Tutor**. Built entirely on the Cloudflare ecosystem, it provides a high-performance, low-latency AI experience at zero hosting cost.

It replaces the legacy Python/Cloud Run architecture with a modern, edge-native solution that orchestrates document retrieval and AI inference directly from Cloudflare's global network.

### 🏗 Architecture

```mermaid
graph LR
    User([User]) -->|API Request| Worker[Cloudflare Worker]
    Worker -->|Query| Vectorize[(Vectorize DB)]
    Vectorize -->|Context| Worker
    Worker -->|Prompt + Context| AI[Workers AI - Llama 3]
    AI -->|Response| Worker
    Worker -->|Answer| User
```

---

## 🚀 Key Features

- ⚡ **Edge-Native Performance**: Zero cold starts and ultra-low latency via Cloudflare Workers.
- 💰 **Cost-Effective**: Operates entirely within Cloudflare's free tier (Vectorize, AI, and Workers).
- 🧠 **Advanced AI Orchestration**: Synchronizes Llama-3-8B for chat and BGE-Base for embeddings.
- 🔒 **Secure & Scalable**: Production-ready CORS configuration and scalable vector storage.

---

## 🛠 Project Structure

- `src/index.ts` - Core RAG orchestration logic.
- `docs/` - Source knowledge base files (`.txt`).
- `preprocess_and_embed.py` - Python utility for chunking and formatting data.
- `scripts/ingest.js` - Ingestion script for uploading vectors to the live index.
- `wrangler.toml` - Infrastructure configuration (Bindings for AI and Vectorize).

---

## ⚙️ Getting Started

### Prerequisites

- Node.js (v18+)
- Python 3.x
- A Cloudflare account with Workers AI and Vectorize access.

### Installation

```bash
# Clone the repository
git clone https://github.com/your-repo/cloudflare-worker.git
cd cloudflare-worker

# Install dependencies
npm install
```

### Infrastructure Setup

1. **Login to Cloudflare**:
    ```bash
    npx wrangler login
    ```
2. **Initialize Vector Index**:
    ```bash
    npx wrangler vectorize create dm-tutor-index --dimensions 768 --metric cosine
    ```

---

## 📥 Knowledge Base Pipeline

1. **Prepare Documents**: Add `.txt` files to the `docs/` directory.
2. **Generate Chunks**:
    ```bash
    python preprocess_and_embed.py
    ```
3. **Ingest to Cloudflare**:
    ```bash
    node scripts/ingest.js https://dm-ai-tutor-worker.yared-coding.workers.dev
    ```

---

## 📝 API Reference

### Chat Interface

`POST /api/chat`

**Request Body:**

```json
{
    "prompt": "What is digital marketing?",
    "conversation_id": "optional-uuid"
}
```

**Response:**

```json
{
    "answer": "...",
    "conversation_id": "..."
}
```

---

## 📦 Deployment

Deploy updates to the live worker with a single command:

```bash
npx wrangler deploy
```

---

## 🐛 Troubleshooting

### CORS Configuration

The worker is pre-configured to allow requests from:

- `https://yared-coding.com.et`
- `https://www.yared-coding.com.et`
- `http://localhost:3000`

To add domains, update `ALLOWED_ORIGINS` in `src/index.ts`.

---

<div align="center">
  Built with ❤️ for <b>Yared Coding School</b>
</div>
