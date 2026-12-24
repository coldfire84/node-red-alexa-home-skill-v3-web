# Node.js 26 (Active LTS) on Debian 13, slim. The digest pins the exact
# image; update the tag and the digest together.
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

ENV NODE_ENV=production

WORKDIR /usr/src/app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY . .

# Run as the image's unprivileged "node" user (uid 1000). The code stays
# owned by root, so the app cannot change it. Files mounted into the
# container (.env, ghomejwt.json) must be readable by uid 1000.
USER node

EXPOSE 3000

# Node.js directly, not npm, so SIGTERM from docker stop reaches the app,
# which drains pending work before it exits (src/loaders/shutdown.js)
CMD ["node", "src/app.js"]
