FROM node:24-bookworm-slim

# Chromium משמש לכניסה לאתרי חברות האשראי
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    TZ=Asia/Jerusalem \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    CHROMIUM_NO_SANDBOX=1

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .

CMD ["node", "server.js"]
