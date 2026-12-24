FROM node:24-slim
WORKDIR /app
COPY . .
ENV NODE_ENV=production
CMD ["node","servidor/servidor.js"]
