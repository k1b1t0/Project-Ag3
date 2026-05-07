# Use astral-sh/uv image for best performance
FROM ghcr.io/astral-sh/uv:latest AS uv

# Final stage
FROM python:3.13-slim

# Copy uv from its image
COPY --from=uv /uv /uvx /bin/

WORKDIR /app

# Enable bytecode compilation
ENV UV_COMPILE_BYTECODE=1

# Copy only dependency files first to leverage Docker cache
COPY pyproject.toml uv.lock ./

# Install dependencies (without installing the project itself)
RUN uv sync --frozen --no-cache

# Copy the rest of the project
COPY . .

# Entrypoint using uv run
ENTRYPOINT ["uv", "run", "main.py"]
