# VitaBridge e HeartBridge: un'immagine sola per le due app; APP sceglie quale parte.
#   docker build -t bridge .
# Le istruzioni sono nel README («Pubblicazione con Docker»).

# --- build: le due web app e il server (un file solo con le dipendenze)
FROM node:24-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/synth/package.json packages/synth/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# --- l'immagine finale: Node, il server compilato e le web app; niente node_modules, niente sorgenti
FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /src/packages/server/dist packages/server/dist
COPY --from=build /src/apps/web/dist apps/web/dist
COPY --from=build /src/apps/web/dist-heartbridge apps/web/dist-heartbridge
COPY LICENSE README.md ./
# account (auth/) e copie scaricate dei dati (backup/): i volumi, scritti dall'utente node
RUN mkdir -p auth backup && chown node:node auth backup
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "packages/server/dist/server.js"]
