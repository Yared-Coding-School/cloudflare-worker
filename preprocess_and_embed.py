

# preprocess_and_embed.py (adjusted; no PII redaction, fixed CHUNK_SIZE/CHUNK_OVERLAP)
import re
import json
from pathlib import Path
from typing import List, Tuple

DOCS_DIR = Path("docs")
OUT = Path("chunks.jsonl")

# fixed settings
CHUNK_SIZE = 800
CHUNK_OVERLAP = 150
MIN_CHUNK_SIZE = 120

FRONT_MATTER_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.DOTALL)

def parse_front_matter(text: str) -> Tuple[dict, str]:
    m = FRONT_MATTER_RE.match(text)
    if not m:
        return {}, text
    body = text[m.end():]
    meta_lines = m.group(1).strip().splitlines()
    meta = {}
    for line in meta_lines:
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    return meta, body

def split_logical_blocks(text: str) -> List[str]:
    text = text.replace("\r\n", "\n")
    lines = text.split("\n")
    buffer = []
    parts = []
    for line in lines:
        if re.match(r"^\s*#{1,6}\s+", line):
            if buffer:
                parts.append("\n".join(buffer).strip())
                buffer = []
            buffer.append(line)
        elif line.strip() == "":
            if buffer:
                parts.append("\n".join(buffer).strip())
                buffer = []
        else:
            buffer.append(line)
    if buffer:
        parts.append("\n".join(buffer).strip())
    merged = []
    for p in parts:
        if merged and len(merged[-1]) < MIN_CHUNK_SIZE:
            merged[-1] = merged[-1] + "\n\n" + p
        else:
            merged.append(p)
    return merged

def chunk_text_from_blocks(blocks: List[str], chunk_size=CHUNK_SIZE, overlap=CHUNK_OVERLAP) -> List[Tuple[int, str]]:
    chunks = []
    offset_est = 0
    for block in blocks:
        blk = block.strip()
        if not blk:
            continue
        if len(blk) <= chunk_size:
            chunks.append((offset_est, blk))
            offset_est += len(blk)
            continue
        start = 0
        L = len(blk)
        while start < L:
            end = min(start + chunk_size, L)
            window = blk[start:end]
            sep_positions = [m.start() for m in re.finditer(r"[\n\.!?]\s", window)]
            sep_match = max(sep_positions) if sep_positions else -1
            if sep_match > int(chunk_size * 0.4):
                cut = start + sep_match + 1
            else:
                nl = window.rfind("\n")
                if nl > int(chunk_size * 0.4):
                    cut = start + nl
                else:
                    cut = end
            chunk = blk[start:cut].strip()
            if len(chunk) >= MIN_CHUNK_SIZE:
                chunks.append((offset_est + start, chunk))
            start = max(cut - overlap, cut)
    return chunks

def process_file(p: Path):
    raw = p.read_text(encoding="utf-8", errors="ignore")
    meta, body = parse_front_matter(raw)
    blocks = split_logical_blocks(body)
    chunk_tuples = chunk_text_from_blocks(blocks, chunk_size=CHUNK_SIZE, overlap=CHUNK_OVERLAP)
    rows = []
    for offset, chunk in chunk_tuples:
        row = {
            "id": f"{p.stem}_{offset}",
            "source": p.name,
            "text": chunk,
            "chunk_len": len(chunk),
            "meta": meta
        }
        rows.append(row)
    return rows

def main():
    all_rows = []
    # Support recursive glob for subdirectories
    for p in sorted(DOCS_DIR.rglob("*.txt")):
        rows = process_file(p)
        # Add subject from front-matter if present, else default to 'general'
        for row in rows:
            subject = row.get("meta", {}).get("subject", "general")
            row["subject"] = subject
        all_rows.extend(rows)
    with OUT.open("w", encoding="utf-8") as f:
        for r in all_rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"Wrote {OUT} with {len(all_rows)} chunks")

if __name__ == "__main__":
    main()





