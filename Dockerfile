# Maxmod Panel (Python edition) - Dockerfile for Railway / Docker
# Multi-stage build for smaller image

# ---- Stage 1: Builder ----
FROM python:3.12-slim AS builder
WORKDIR /app

# Install build dependencies for SQLAlchemy/psycopg etc.
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libffi-dev \
    && rm -rf /var/lib/apt/lists/*

# Install Python deps to a target directory (no system pollution)
COPY requirements.txt .
RUN pip install --no-cache-dir --user --target=/app/pylibs -r requirements.txt

# ---- Stage 2: Runner ----
FROM python:3.12-slim AS runner
WORKDIR /app

ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONPATH=/app:/app/pylibs
ENV PORT=8080
ENV HOSTNAME=0.0.0.0

# Create non-root user (Debian slim has groupadd/useradd)
RUN groupadd --system --gid 1001 pythonapp && \
    useradd --system --uid 1001 --gid pythonapp --create-home --shell /bin/false appuser

# Install curl for healthcheck
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && \
    rm -rf /var/lib/apt/lists/*

# Copy Python libs from builder
COPY --from=builder /app/pylibs /app/pylibs

# Copy application code
COPY --chown=appuser:pythonapp app.py db.py i18n.py ./
COPY --chown=appuser:pythonapp templates ./templates
COPY --chown=appuser:pythonapp static ./static

# Create data directory for SQLite (volume mount point on Railway)
RUN mkdir -p /data && chown -R appuser:pythonapp /app /data

USER appuser

EXPOSE 8080

# Healthcheck
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
    CMD curl -f http://localhost:8080/api/health || exit 1

# Run with gunicorn in production
CMD ["python", "-m", "gunicorn", "--bind", "0.0.0.0:8080", "--workers", "2", "--timeout", "120", "app:app"]
