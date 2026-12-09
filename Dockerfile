# =================================================================
#  CYRAXI — Backend Dockerfile
#  Builds the Python backend (Investigation API + Graph API)
# =================================================================

FROM python:3.11-slim

# --- System dependencies (Tesseract for OCR, build tools) ---
RUN apt-get update && apt-get install -y --no-install-recommends \
        tesseract-ocr \
        tesseract-ocr-eng \
        libgl1 \
        libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# ---- Working directory ----
WORKDIR /app

# --- Install Python dependencies ---
# Copy requirements first for layer caching
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY requirements-rustfs.txt ./
RUN pip install --no-cache-dir -r requirements-rustfs.txt

# --- Copy project source ---
COPY . .

# --- Create data directory (pipeline writes logs/outputs here) ---
RUN mkdir -p data outputs

# --- Default environment (overridden by docker-compose) ---
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    CYRAXI_ENV=production \
    NEO4J_URI=bolt://neo4j:7687 \
    NEO4J_USER=neo4j \
    NEO4J_PASSWORD=cyraxi_dev \
    S3_ENDPOINT_URL=http://rustfs:9000 \
    S3_BUCKET=cyraxi-artifacts \
    S3_ACCESS_KEY_ID=cyraxiadmin \
    S3_SECRET_ACCESS_KEY=cyraxi-secret \
    GDRIVE_DATASET_FILE_ID=1ZrpEFKKjqUmbu5IQAZwQOzEjKfxRpS4p

# --- Expose API ports ---
EXPOSE 8001 8002

# --- Start both APIs via backend_main.py ---
CMD ["python", "backend_main.py"]

