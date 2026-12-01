# Build context: repo root (docker-compose.yml sets it), so shared types in src/ are reachable.
FROM node:22-slim AS build
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY src/api-types.ts /app/src/api-types.ts
COPY src/extractor/schemas.ts /app/src/extractor/schemas.ts
COPY src/recipes/schemas.ts /app/src/recipes/schemas.ts
COPY web/ ./
RUN npm run build

FROM nginx:1.27-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
EXPOSE 80
