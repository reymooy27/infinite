FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
COPY patches/ ./patches/
COPY server/prisma/ ./server/prisma/
COPY prisma.config.ts ./prisma.config.ts
ENV DATABASE_URL=file:/data/infinite.db
RUN npm ci && npm cache clean --force
COPY index.html vite.config.ts tsconfig.json postcss.config.mjs ./
COPY public/ ./public/
COPY packages/ ./packages/
COPY src/ ./src/
RUN npx vite build

FROM nginx:alpine AS production
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 9871
CMD ["nginx", "-g", "daemon off;"]
