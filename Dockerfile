FROM node:24-bookworm-slim

# Chromium משמש לכניסה לאתרי חברות האשראי. שינוי התאריך מביא גרסה מעודכנת שלו, במקום השכבה השמורה
ARG CHROMIUM_DATE=2026-12-30
RUN echo "$CHROMIUM_DATE" && apt-get update \
  && apt-get install -y --no-install-recommends chromium ca-certificates tzdata \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin browser

ENV NODE_ENV=production \
    TZ=Asia/Jerusalem \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    CHROMIUM_NO_SANDBOX=1 \
    BROWSER_UID=10001 \
    BROWSER_WRAPPER=/app/docker/browser.sh

WORKDIR /app
COPY package.json package-lock.json ./
# בלי סקריפטים של חבילות: רק הגרסאות המדויקות שב-package-lock.json
RUN npm ci --omit=dev --ignore-scripts
COPY . .

CMD ["node", "server.js"]
