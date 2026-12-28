FROM node:22-alpine AS runtime
WORKDIR /app

COPY packages/protocol ./packages/protocol
COPY services/control-plane ./services/control-plane

ENV NODE_ENV=production
ENV PORT=8787
EXPOSE 8787

CMD ["node", "--experimental-strip-types", "services/control-plane/src/index.ts"]
