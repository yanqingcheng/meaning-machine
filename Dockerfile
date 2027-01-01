FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npx --yes npm@11 ci --no-audit --no-fund
COPY . .
RUN npx tsc --noEmit && npx vitest run && npm run build:standalone
# Bundle the worker with the same dependencies as the web server.
RUN node_modules/.bin/esbuild scripts/worker/process-queue.mjs --bundle --platform=node --format=cjs --external:firebase-admin --external:sharp --external:@aws-sdk/client-s3 --outfile=worker.cjs

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=8080
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/worker.cjs ./
COPY scripts/r2-*.mjs scripts/
USER node
CMD ["node", "server.js"]
