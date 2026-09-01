FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium && rm -rf /var/lib/apt/lists/*
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
RUN cd dashboard && npm install && npm run build
EXPOSE 3002
ENV PORT=3002
CMD ["node", "src/index.js"]
