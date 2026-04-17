FROM python:3.11-slim

WORKDIR /app

# Copy the requirements file into the container
COPY requirements.txt .

# Install dependencies (this ensures host machine stays clean)
RUN pip install --no-cache-dir -r requirements.txt

# Copy the rest of the project
COPY . .

# Entrypoint allowing us to pass args like --limit and --runs
ENTRYPOINT ["python", "main.py"]
