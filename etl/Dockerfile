# Dockerfile optimizado para el Pipeline ETL de FarmaciaPedidos con Playwright
FROM mcr.microsoft.com/playwright/python:v1.48.0-jammy

# Evitar prompts interactivos
ENV DEBIAN_FRONTEND=noninteractive
ENV PYTHONUNBUFFERED=1

WORKDIR /app

# Copiar requerimientos e instalar dependencias Python
COPY etl/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copiar el código fuente del ETL
COPY etl/ /app/etl/

# Punto de entrada por defecto: ejecutar orquestador
WORKDIR /app/etl
CMD ["python", "main.py", "--provider", "all"]
