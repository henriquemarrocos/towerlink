# Build the Python web server that serves the Towerlink browser game.
# Docker reads this file from top to bottom when you run:
#     docker compose up --build -d

# Start from a small official Python image. The version matches the project's
# supported Python version and keeps the final container relatively small.
FROM python:3.12-slim

# Avoid writing .pyc files into the container and send logs directly to Docker
# so they are visible with `docker compose logs`.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATABASE_PATH=/data/towerlink.sqlite3

# Use /app as the working folder inside the container.
WORKDIR /app

# Install Python packages first. Docker can cache this layer until this file
# changes, so editing game files does not require reinstalling dependencies.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy the Python server and browser files into the image.
COPY app ./app

# Docker Compose mounts a persistent volume at /data for the SQLite database.
RUN mkdir -p /data

# The Python server listens on port 8000 inside the container. Compose maps
# your computer's port 8080 to this internal port.
EXPOSE 8000

# Start the FastAPI application. The host 0.0.0.0 makes it reachable through
# Docker's port mapping; --port matches the EXPOSE instruction above.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
