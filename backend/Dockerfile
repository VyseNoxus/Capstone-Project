FROM node:20-alpine AS builder

WORKDIR /app

COPY backend/package*.json backend/tsconfig*.json ./
RUN npm ci

COPY backend/src ./src
COPY database ./database
RUN npm run build

FROM node:20-alpine

WORKDIR /app

COPY backend/package*.json ./
RUN npm ci --only=production

COPY --from=builder /app/dist ./dist
COPY database ./database

ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

CMD ["node", "dist/server.js"]
