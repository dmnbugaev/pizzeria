FROM node:24.21.0-alpine AS dependencies
WORKDIR /workspace
RUN npm install --global pnpm@10.34.9
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile --filter @anime-pizza/web... --filter @anime-pizza/contracts... --filter @anime-pizza/shared...

FROM dependencies AS build
COPY tsconfig.base.json ./
COPY packages/contracts packages/contracts
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @anime-pizza/contracts build \
    && pnpm --filter @anime-pizza/shared build \
    && pnpm --filter @anime-pizza/web build

FROM node:24.21.0-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /workspace/apps/web/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
