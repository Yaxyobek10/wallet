# syntax=docker/dockerfile:1

# ---- deps: exact versions from package-lock.json ----
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Install scripts are skipped; the only one we need (prisma generate) runs below.
RUN npm ci --ignore-scripts

# ---- build: generate the Prisma client and compile TypeScript ----
FROM deps AS build
COPY tsconfig.json tsconfig.build.json nest-cli.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

# ---- migrate: one-off job that applies migrations, then exits ----
FROM build AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

# ---- prod-deps: runtime dependencies only ----
# The Prisma CLI and TypeScript are optional peers of @prisma/client ("devOptional");
# omitting dev + optional + peer keeps them out: the runtime needs neither.
FROM node:24-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --omit=peer --ignore-scripts && npm cache clean --force

# ---- runtime: compiled app + production node_modules, non-root ----
FROM node:24-alpine AS runtime
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
