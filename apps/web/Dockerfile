FROM node:24-bookworm-slim

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG NEXT_PUBLIC_API_URL=same-origin
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV API_INTERNAL_URL=http://api:3001
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build
ENV NODE_ENV=production

EXPOSE 3000

CMD ["node", "server/front-proxy.mjs"]
