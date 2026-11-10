FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json tsconfig*.json vite.config.ts tailwind.config.js postcss.config.js index.html auth-redirect.html ./
RUN npm ci

COPY src ./src
ARG VITE_MS_CLIENT_ID
ARG VITE_MS_REDIRECT_URI=http://localhost:3000/auth-redirect.html
ARG VITE_DEMO_MODE=false
ENV VITE_MS_CLIENT_ID=${VITE_MS_CLIENT_ID}
ENV VITE_MS_REDIRECT_URI=${VITE_MS_REDIRECT_URI}
ENV VITE_DEMO_MODE=${VITE_DEMO_MODE}
RUN npm run build

FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
