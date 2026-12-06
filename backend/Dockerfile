# The API server (FastAPI). Used by `docker compose --profile app up`.
FROM python:3.12-slim

# git: the Git tab runs git on the project folders (kept in the /workspace volume)
RUN apt-get update && apt-get install -y --no-install-recommends git \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app

# Run as a normal user, not root
RUN useradd --create-home --uid 1000 canvas && mkdir -p /workspace && chown canvas /workspace
USER canvas
ENV WORKSPACE_DIR=/workspace \
    SHELL=/bin/bash \
    PYTHONUNBUFFERED=1

EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
