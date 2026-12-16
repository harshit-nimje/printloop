# Self-hosted PrintLoop: src/worker.js on Miniflare, pages/ on the same port. See docker/README.md.
FROM node:22-slim
# workerd needs the system CA list to call Google, the mail senders and push services over https
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY docker/package.json docker/package-lock.json docker/
RUN cd docker && npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY wrangler.toml schema.sql ./
COPY src src
COPY pages pages
COPY docker/server.mjs docker/
ENV DATA_DIR=/data PORT=7420
VOLUME /data
EXPOSE 7420
CMD ["node", "docker/server.mjs"]
