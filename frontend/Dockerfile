# ============================================================
#  CYRAXI — Frontend Dockerfile (React + Vite)
# ============================================================

FROM node:20-alpine AS builder

WORKDIR /app

# Install dependencies
COPY package.json package-lock.json ./
RUN npm ci

# Build production bundle
COPY . .
ARG VITE_API_BASE_URL=http://localhost:8002
ARG VITE_GRAPH_API_URL=http://localhost:8001
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_GRAPH_API_URL=$VITE_GRAPH_API_URL
RUN npm run build

# ── Serve with lightweight static server ──────────────────────
FROM node:20-alpine

WORKDIR /app

RUN npm install -g serve

COPY --from=builder /app/dist ./dist

EXPOSE 3000

CMD ["serve", "-s", "dist", "-l", "3000"]

