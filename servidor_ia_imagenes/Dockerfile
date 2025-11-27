# python/Dockerfile
FROM tensorflow/tensorflow:latest

# Set working dir
WORKDIR /usr/src/app

# Copy requirements and install
COPY requirements.txt ./
RUN pip --no-cache-dir install -r requirements.txt

# Copy app code
COPY . .

# Ensure models folder exists (puede ser montado desde host)
RUN mkdir -p models

# Run the worker script
CMD ["python", "main.py"]
