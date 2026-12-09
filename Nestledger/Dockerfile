# Hugging Face Spaces Docker image for Nestledger (NivasLedger)
FROM node:22-slim

# Create Hugging Face standard non-root user (UID 1000)
RUN useradd -m -u 1000 user

WORKDIR /app

# Install dependencies first for optimal Docker layer caching
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy application source and build production client bundle
COPY . .
RUN npm run build && npm prune --omit=dev

# Ensure writable local encrypted vault directory for non-root user
RUN mkdir -p /app/data && chown -R user:user /app

USER user

ENV NODE_ENV=production
ENV PORT=7860

EXPOSE 7860

CMD ["npm", "run", "start"]
