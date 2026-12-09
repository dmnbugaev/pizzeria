FROM node:24.21.0-alpine AS dependencies
WORKDIR /workspace
RUN npm install --global pnpm@10.34.9
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile --filter @anime-pizza/api... --filter @anime-pizza/contracts... --filter @anime-pizza/shared...

FROM dependencies AS build
COPY tsconfig.base.json ./
COPY packages/contracts packages/contracts
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @anime-pizza/contracts build \
    && pnpm --filter @anime-pizza/shared build \
    && pnpm --filter @anime-pizza/api prisma:generate \
    && pnpm --filter @anime-pizza/api build

FROM node:24.21.0-alpine AS runtime
WORKDIR /workspace
ENV NODE_ENV=production
RUN npm install --global pnpm@10.34.9
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/package.json /workspace/pnpm-workspace.yaml ./
COPY --from=build /workspace/apps/api ./apps/api
COPY --from=build /workspace/packages/contracts ./packages/contracts
COPY --from=build /workspace/packages/shared ./packages/shared
COPY docs/diagrams docs/diagrams
USER node
EXPOSE 3001
CMD ["sh", "-c", "pnpm --filter @anime-pizza/api prisma:deploy && node apps/api/dist/main.js"]
