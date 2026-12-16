
FROM node:24-alpine

WORKDIR /app

RUN npm install --no-save acorn@8.15.0

COPY tracer.js /app/tracer.js

USER node

ENTRYPOINT ["node", "/app/tracer.js"]
